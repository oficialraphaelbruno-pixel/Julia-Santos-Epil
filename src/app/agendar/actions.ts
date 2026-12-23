"use server";

import { z } from "zod";
import { normalizeBrazilPhone } from "@/lib/phone";
import { after } from "next/server";
import { afterAppointmentChange } from "@/lib/appointment-events";
import { checkSlotAgainstGoogle, filterSlotsByGoogle } from "@/lib/availability";
import { createServiceClient } from "@/lib/supabase/admin";
import { getPublicBusiness } from "@/lib/public-data";
import { checkRateLimit } from "@/lib/rate-limit";
import { newManageToken } from "@/lib/tokens";
import { notifyAppointmentEvent } from "@/lib/admin-notify";
import { friendlyDbError } from "@/lib/constants";
import { clientBookingSchema, dateKeySchema, slugSchema } from "@/lib/schemas";
import type { ActionResult } from "@/lib/action";
import { zodFieldErrors } from "@/lib/action";
import { buildDepositInfo, type DepositInfo } from "@/lib/pix-server";
import { getDepositCheckout } from "@/lib/infinitepay";
import { clientReferralLink, getPublicBookingData, getPublicCouponsToday, getReferralProgram, resolveOffers } from "@/lib/public-data";
import { cleanReferralCode, discountText, normalizeCouponCode } from "@/lib/coupon-code";
import { SITE_URL } from "@/lib/env";
import { runDepositExpiry } from "@/lib/deposit-expiry";
import { anamneseSubmissionSchema, blockingAnswers } from "@/lib/anamnese";
import { addDaysKey, todayKey } from "@/lib/format";
import { looksMaleName, womenOnlyParagraph } from "@/lib/women-only";
import { findClientByPhoneAndEmail, getLoyaltyRules, loyaltyCardFor } from "@/lib/loyalty";
import { markWaitlistBooked } from "@/lib/waitlist";
import { previewGiftCard } from "@/lib/gift-cards";
import { needsNightConfirmation } from "@/lib/night-booking";
import { notifyAdmins } from "@/lib/admin-notify";

export interface Slot {
  start: string;
  end: string;
}

const uuid = z.uuid();

const offerIdsSchema = z.array(z.uuid()).max(5);
/** Um ou mais procedimentos (o 1º é o principal). */
const serviceIdsSchema = z.array(z.uuid()).min(1).max(5).refine((a) => new Set(a).size === a.length);
const toIds = (v: string | string[]) => (Array.isArray(v) ? v : [v]);

/** Ofertas só valem quando há um único procedimento. */
async function resolveSelection(businessId: string, ids: string[], offerIds: string[]) {
  if (ids.length > 1 && offerIds.length) return null;
  return resolveOffers(businessId, ids[0], offerIds);
}

export async function getAvailableDaysAction(slug: string, serviceIds: string | string[], from: string, to: string, offerIds: string[] = []): Promise<string[]> {
  const ids = serviceIdsSchema.safeParse(toIds(serviceIds));
  if (!slugSchema.safeParse(slug).success || !ids.success) return [];
  if (!dateKeySchema.safeParse(from).success || !dateKeySchema.safeParse(to).success) return [];
  if (!offerIdsSchema.safeParse(offerIds).success) return [];
  if (!(await checkRateLimit("dias", 90, 60))) return [];
  await runDepositExpiry(); // libera horários de sinais vencidos antes de mostrar a agenda
  const business = await getPublicBusiness(slug);
  if (!business) return [];
  const offers = await resolveSelection(business.id, ids.data, offerIds);
  if (!offers) return [];
  const db = createServiceClient();
  const { data, error } = await db.rpc("get_available_days_v3", {
    p_business_id: business.id,
    p_service_ids: ids.data,
    p_from: from,
    p_to: to,
    p_extra_minutes: offers.minutes,
  });
  if (error) return [];
  return (data as string[]) ?? [];
}

export async function getAvailableSlotsAction(slug: string, serviceIds: string | string[], day: string, offerIds: string[] = []): Promise<Slot[]> {
  const ids = serviceIdsSchema.safeParse(toIds(serviceIds));
  if (!slugSchema.safeParse(slug).success || !ids.success || !dateKeySchema.safeParse(day).success) return [];
  if (!offerIdsSchema.safeParse(offerIds).success) return [];
  if (!(await checkRateLimit("horarios", 120, 60))) return [];
  await runDepositExpiry();
  const business = await getPublicBusiness(slug);
  if (!business) return [];
  const offers = await resolveSelection(business.id, ids.data, offerIds);
  if (!offers) return [];
  const db = createServiceClient();
  const { data, error } = await db.rpc("get_available_slots_v3", {
    p_business_id: business.id,
    p_service_ids: ids.data,
    p_day: day,
    p_extra_minutes: offers.minutes,
    p_exclude_appointment_id: null,
    p_online: true,
  });
  if (error) return [];
  const slots = ((data as { slot_start: string; slot_end: string }[]) ?? []).map((s) => ({
    start: new Date(s.slot_start).toISOString(),
    end: new Date(s.slot_end).toISOString(),
  }));
  return (await filterSlotsByGoogle(business.id, ids.data[0], slots)).slots;
}

export interface BookingCreated {
  reference: string;
  token: string;
  status: "pending" | "confirmed";
  deposit: DepositInfo | null;
  /** Link pessoal de indicação da cliente (programa ativo) e o que ela ganha por indicação. */
  referral: { link: string; rewardLabel: string } | null;
  /** Desconto de indicação aplicado neste agendamento. */
  referralDiscountCents: number;
  /** Presente de fidelidade usado neste agendamento (valor descontado). */
  loyaltyDiscountCents: number;
  loyaltyRewardName: string | null;
  /** Valor descontado de vale-presente. */
  giftDiscountCents: number;
  /** Feito fora do horário para a manhã seguinte: aguarda a confirmação do studio. */
  needsStudioConfirmation: boolean;
}

export interface ReferralPreview {
  kind: "reward" | "friend";
  discountCents: number;
}

/** Prévia do desconto de indicação na revisão (não consome nada). */
export async function previewReferralAction(slug: string, serviceIds: string | string[], phone: string, email: string, code?: string | null): Promise<ReferralPreview | null> {
  const ids = serviceIdsSchema.safeParse(toIds(serviceIds));
  if (!slugSchema.safeParse(slug).success || !ids.success) return null;
  if (!(await checkRateLimit("indicacao", 20, 600))) return null;
  const business = await getPublicBusiness(slug);
  if (!business) return null;
  const p = normalizeBrazilPhone(phone);
  if (!p) return null;
  const { data } = await createServiceClient().rpc("referral_preview_multi", {
    p_business_id: business.id,
    p_service_ids: ids.data,
    p_phone: p,
    p_email: (email ?? "").trim().toLowerCase().slice(0, 160),
    p_code: cleanReferralCode(code ?? null),
  });
  const row = (data as { kind: "reward" | "friend"; discount_cents: number }[] | null)?.[0];
  return row && row.discount_cents > 0 ? { kind: row.kind, discountCents: row.discount_cents } : null;
}

export interface CouponPreview {
  code: string;
  discountCents: number;
  originalCents: number;
  finalCents: number;
}

/** "Só para o primeiro agendamento" + o cupom do dia, quando houver. */
async function firstBookingMessage(businessId: string, timezone: string) {
  const today = (await getPublicCouponsToday(businessId, timezone)).filter((c) => !c.firstBookingOnly);
  const base = friendlyDbError("CUPOM_SO_PRIMEIRO");
  return today.length ? `${base} Hoje você pode usar o cupom ${today[0].code}: ${today[0].label}.` : base;
}

/** Prévia do cupom (não consome o uso; o uso é confirmado ao concluir o agendamento). */
export async function previewCouponAction(slug: string, serviceIds: string | string[], code: string, phone: string, startsAt?: string, email?: string): Promise<ActionResult<CouponPreview>> {
  const ids = serviceIdsSchema.safeParse(toIds(serviceIds));
  if (!slugSchema.safeParse(slug).success || !ids.success) return { ok: false, error: "Dados inválidos." };
  const clean = normalizeCouponCode(code);
  if (!/^[A-Z0-9_-]{3,30}$/.test(clean)) return { ok: false, error: friendlyDbError("CUPOM_INVALIDO") };
  if (!(await checkRateLimit("cupom", 20, 600))) return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos." };
  const business = await getPublicBusiness(slug);
  if (!business) return { ok: false, error: "Empresa não encontrada." };
  const { data, error } = await createServiceClient().rpc("coupon_check_multi", {
    p_business_id: business.id,
    p_code: clean,
    p_service_ids: ids.data,
    p_phone: normalizeBrazilPhone(phone) ?? null,
    p_lock: false,
  });
  const row = (data as { code: string; discount_cents: number; original_cents: number; final_cents: number; error: string | null }[] | null)?.[0];
  if (error || !row) return { ok: false, error: "Não foi possível validar o cupom." };
  if (row.error) return { ok: false, error: friendlyDbError(row.error) };
  const { data: rule } = await createServiceClient().from("coupons").select("first_booking_only").eq("business_id", business.id).eq("code", clean).maybeSingle();
  if (rule?.first_booking_only) {
    const { data: had } = await createServiceClient().rpc("has_previous_booking", {
      p_business_id: business.id,
      p_phone: normalizeBrazilPhone(phone) ?? "",
      p_email: String(email ?? "").slice(0, 160),
    });
    if (had) return { ok: false, error: await firstBookingMessage(business.id, business.timezone) };
  }
  // Cupom de aniversário: cliente já cadastrada é avisada se a data escolhida for fora da semana.
  const normalized = normalizeBrazilPhone(phone);
  if (normalized && startsAt && z.iso.datetime({ offset: true }).safeParse(startsAt).success) {
    const { data: bErr } = await createServiceClient().rpc("coupon_birthday_error", {
      p_business_id: business.id,
      p_code: clean,
      p_phone: normalized,
      p_starts_at: startsAt,
    });
    if (bErr) return { ok: false, error: friendlyDbError(bErr as string) };
  }
  return { ok: true, data: { code: row.code, discountCents: row.discount_cents, originalCents: row.original_cents, finalCents: row.final_cents } };
}

export async function createBookingAction(input: {
  slug: string;
  serviceId: string;
  /** Procedimentos adicionais escolhidos (além do principal). */
  moreServiceIds?: string[];
  startsAt: string;
  client: unknown;
  couponCode?: string;
  offerIds?: string[];
  referralCode?: string | null;
  /** A cliente escolheu pagar o valor completo (quando liberado no painel). */
  payFull?: boolean;
  /** Ficha de anamnese (quando exigida no painel). */
  anamnese?: unknown;
  /** Código do vale-presente (VP-XXXX-XXXX). */
  giftCode?: string | null;
}): Promise<ActionResult<BookingCreated>> {
  const base = z
    .object({ slug: slugSchema, serviceId: uuid, startsAt: z.iso.datetime({ offset: true }) })
    .safeParse(input);
  if (!base.success) return { ok: false, error: "Dados do agendamento inválidos." };

  const parsed = clientBookingSchema.safeParse(input.client);
  if (!parsed.success) {
    return { ok: false, error: "Confira os dados informados.", fieldErrors: zodFieldErrors(parsed.error.issues) };
  }
  if (parsed.data.website) return { ok: false, error: "Não foi possível concluir o agendamento." };

  await runDepositExpiry();
  if (!(await checkRateLimit("reserva", 6, 600))) {
    return { ok: false, error: "Muitas tentativas em pouco tempo. Aguarde alguns minutos ou fale conosco pelo WhatsApp." };
  }

  const business = await getPublicBusiness(base.data.slug);
  if (!business) return { ok: false, error: "Empresa não encontrada." };
  const { settings } = await getPublicBookingData(business.id);
  // Atendimento exclusivo para mulheres (regra dos Termos de Uso).
  if (womenOnlyParagraph(business.terms_of_use) && looksMaleName(parsed.data.fullName)) {
    return { ok: false, error: "O atendimento do studio é exclusivo para mulheres. Em caso de dúvida, fale com o studio pelo WhatsApp.", fieldErrors: { _code: "SO_MULHERES" } };
  }
  // Ficha de anamnese obrigatória (configurada no painel).
  let anamnese: { answers: Record<string, unknown>; signedName: string } | null = null;
  if (settings?.require_anamnese) {
    const an = anamneseSubmissionSchema.safeParse(input.anamnese);
    if (!an.success) {
      return { ok: false, error: "Preencha a ficha de anamnese e aceite o termo de responsabilidade.", fieldErrors: { _code: "ANAMNESE" } };
    }
    if (blockingAnswers(an.data.answers as Record<string, string>).length) {
      return {
        ok: false,
        error: "Pelas respostas da ficha, não é possível concluir o agendamento pelo site. Fale com o studio pelo WhatsApp.",
        fieldErrors: { _code: "ANAMNESE_BLOQUEIO" },
      };
    }
    anamnese = { answers: an.data.answers, signedName: an.data.signedName };
  }
  if (!parsed.data.terms) {
    return { ok: false, error: "É necessário aceitar os Termos de Uso e a política de cancelamento.", fieldErrors: { terms: "Aceite os termos para continuar" } };
  }

  const ids = serviceIdsSchema.safeParse([base.data.serviceId, ...(input.moreServiceIds ?? [])]);
  if (!ids.success) return { ok: false, error: friendlyDbError("SERVICO_INDISPONIVEL") };
  // Vale-presente é conferido antes de reservar, para não criar um horário sem o vale aplicado.
  const giftCode = String(input.giftCode ?? "").trim();
  if (giftCode) {
    if (input.couponCode) return { ok: false, error: friendlyDbError("VALE_COM_CUPOM"), fieldErrors: { _code: "CUPOM" } };
    const gift = await previewGiftCard(business.id, giftCode.slice(0, 20), ids.data, base.data.startsAt);
    if (!gift.ok) return { ok: false, error: gift.error, fieldErrors: { _code: "VALE" } };
  }
  const offerIds = offerIdsSchema.safeParse(input.offerIds ?? []);
  const offers = offerIds.success ? await resolveSelection(business.id, ids.data, offerIds.data) : null;
  if (!offers) return { ok: false, error: friendlyDbError("OFERTA_INDISPONIVEL") };
  const { services: publicServices } = await getPublicBookingData(business.id);
  const moreMinutes = ids.data
    .slice(1)
    .reduce((t, id) => t + (publicServices.find((s) => s.id === id)?.duration_minutes ?? 0), 0);

  // Agenda externa (Google): recusa conflito; se a consulta falhar, o pedido fica pendente.
  const external = await checkSlotAgainstGoogle(business.id, base.data.serviceId, base.data.startsAt, offers.minutes + moreMinutes);
  if (external.busy) {
    return { ok: false, error: friendlyDbError("HORARIO_INDISPONIVEL"), fieldErrors: { _code: "HORARIO_INDISPONIVEL" } };
  }

  const { token, hash } = newManageToken();
  const db = createServiceClient();
  const { data, error } = await db.rpc("create_online_booking_v6", {
    p_business_id: business.id,
    p_service_ids: ids.data,
    p_starts_at: base.data.startsAt,
    p_full_name: parsed.data.fullName,
    p_phone: parsed.data.phone,
    p_email: parsed.data.email ?? "",
    p_marketing_consent: parsed.data.marketing ?? false,
    p_client_message: parsed.data.message ?? "",
    p_manage_token_hash: hash,
    p_coupon_code: input.couponCode ? String(input.couponCode).slice(0, 30) : null,
    p_offer_ids: offers.ids.length ? offers.ids : null,
    p_referral_code: cleanReferralCode(input.referralCode ?? null),
    // Cliente nova: a data de nascimento da ficha vale para o cupom de aniversário.
    p_birthday: /^\d{4}-\d{2}-\d{2}$/.test(String(anamnese?.answers.nascimento ?? "")) ? String(anamnese?.answers.nascimento) : null,
  });

  if (error) {
    if (error.message.includes("CUPOM_SO_PRIMEIRO")) return { ok: false, error: await firstBookingMessage(business.id, business.timezone), fieldErrors: { _code: "CUPOM" } };
    if (error.message.includes("CUPOM_")) return { ok: false, error: friendlyDbError(error.message), fieldErrors: { _code: "CUPOM" } };
    const code = error.message.includes("HORARIO_INDISPONIVEL") ? "HORARIO_INDISPONIVEL" : undefined;
    return { ok: false, error: friendlyDbError(error.message), ...(code ? { fieldErrors: { _code: code } } : {}) };
  }
  const row = (data as { appointment_id: string; reference_code: string; status: "pending" | "confirmed" }[])[0];
  // Fidelidade: presente disponível + procedimento do presente no agendamento (sem cupom) → desconta.
  let loyaltyDiscountCents = 0;
  const loyaltyRules = await getLoyaltyRules(business.id);
  if (loyaltyRules && !input.couponCode) {
    const { data: disc, error: lErr } = await db.rpc("loyalty_apply", { p_appointment_id: row.appointment_id });
    if (lErr && !lErr.message.includes("FIDELIDADE_")) console.error("[fidelidade] presente não aplicado:", lErr.message);
    loyaltyDiscountCents = typeof disc === "number" ? disc : 0;
  }
  // Vale-presente: desconta o saldo do vale (junta com cupom, indicação e fidelidade).
  let giftDiscountCents = 0;
  if (input.giftCode && /^VP-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(String(input.giftCode).trim())) {
    const { data: gd, error: gErr } = await db.rpc("gift_card_apply", { p_appointment_id: row.appointment_id, p_code: String(input.giftCode).trim() });
    if (gErr) console.error("[vale-presente] não aplicado:", gErr.message);
    giftDiscountCents = typeof gd === "number" ? gd : 0;
  }
  // Agendamento fora do horário (à noite para a manhã seguinte): fica aguardando a confirmação do studio.
  const nightConfirm = needsNightConfirmation(new Date(), base.data.startsAt, business.timezone, settings
    ? { enabled: Boolean(settings.night_confirm_enabled), start: settings.night_start ?? "21:00", end: settings.night_end ?? "07:00", until: settings.night_until ?? "12:00" }
    : null);
  if (nightConfirm) {
    await db.from("appointments").update({ needs_studio_confirmation: true, status: "pending", confirmed_at: null }).eq("id", row.appointment_id);
    after(() =>
      notifyAdmins(business.id, {
        kind: "booking",
        title: "Agendamento fora do horário: confirme",
        body: `Agendamento ${row.reference_code} feito fora do horário para a manhã seguinte. Ele só fica confirmado depois que você confirmar.`,
        url: `/admin/agenda/${row.appointment_id}`,
      }).catch(() => undefined),
    );
  }
  // Controle de faltas: a partir de N faltas, o agendamento online exige o pagamento completo.
  let noShowFull = false;
  if (settings?.deposit_enabled && (settings.no_show_limit ?? 0) > 0) {
    const { data: ap } = await db.from("appointments").select("client_id").eq("id", row.appointment_id).single();
    const { data: n } = ap ? await db.rpc("client_no_show_count", { p_client_id: ap.client_id }) : { data: 0 };
    noShowFull = typeof n === "number" && n >= (settings.no_show_limit ?? 0);
  }
  // Pagamento completo: o valor cobrado passa a ser o total (mesmo fluxo do sinal).
  if ((input.payFull === true && settings?.allow_full_payment) || noShowFull) {
    const { data: a } = await db.from("appointments").select("price_cents, deposit_status").eq("id", row.appointment_id).single();
    if (a && a.deposit_status === "aguardando" && a.price_cents > 0) {
      await db.from("appointments").update({ deposit_cents: a.price_cents, deposit_full: true }).eq("id", row.appointment_id);
    }
  }
  const { data: saved } = await db
    .from("appointments")
    .select("status, deposit_cents, deposit_full, deposit_status, deposit_due_at, client_id, referral_discount_cents")
    .eq("id", row.appointment_id)
    .single();
  let status = (saved?.status ?? row.status) as "pending" | "confirmed";
  if (!external.externalVerified && status === "confirmed") {
    await db
      .from("appointments")
      .update({ status: "pending", confirmed_at: null, notes: "Confirmação manual: não foi possível verificar o Google Agenda no momento da reserva." })
      .eq("id", row.appointment_id);
    status = "pending";
  }
  // Guarda a ficha de anamnese (dados de saúde: só a equipe lê no painel).
  if (anamnese && saved?.client_id) {
    const { error: anErr } = await db.from("anamneses").insert({
      business_id: business.id,
      client_id: saved.client_id,
      appointment_id: row.appointment_id,
      answers: anamnese.answers,
      signed_name: anamnese.signedName,
    });
    if (anErr) console.error("[anamnese] não salvou:", anErr.message);
    const nasc = String(anamnese.answers.nascimento ?? "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(nasc)) {
      await db.from("clients").update({ birthday: nasc }).eq("id", saved.client_id).is("birthday", null);
    }
  }
  after(() => markWaitlistBooked(business.id, parsed.data.phone, base.data.startsAt, business.timezone).catch(() => undefined));
  after(() => afterAppointmentChange(row.appointment_id, "booking", { manageToken: token }));
  after(() => notifyAppointmentEvent(row.appointment_id, "booking").catch(() => undefined));
  const deposit =
    saved && saved.deposit_status === "aguardando" && settings
      ? await buildDepositInfo({
          amountCents: saved.deposit_cents,
          status: saved.deposit_status,
          dueAt: saved.deposit_due_at,
          reference: row.reference_code,
          settings,
          fallbackCity: business.address_city,
          full: Boolean(saved.deposit_full),
        })
      : null;
  if (deposit) Object.assign(deposit, await getDepositCheckout(row.appointment_id));
  // Link de indicação da própria cliente (para indicar amigas)
  let referral: BookingCreated["referral"] = null;
  if (saved?.client_id) {
    const [link, program] = await Promise.all([clientReferralLink(business.id, saved.client_id, SITE_URL), getReferralProgram(business.id)]);
    if (link && program) referral = { link, rewardLabel: discountText(program.reward_type, program.reward_value) };
  }
  return {
    ok: true,
    data: {
      reference: row.reference_code,
      token,
      status,
      deposit,
      referral,
      referralDiscountCents: saved?.referral_discount_cents ?? 0,
      loyaltyDiscountCents,
      loyaltyRewardName: loyaltyDiscountCents > 0 ? (loyaltyRules?.rewardName ?? null) : null,
      giftDiscountCents,
      needsStudioConfirmation: nightConfirm,
    },
  };
}

export interface LastAnamnese {
  answers: Record<string, unknown>;
  date: string;
}

/**
 * Cliente que volta: devolve as respostas da última ficha para ela conferir/atualizar.
 * Só quando WhatsApp E e-mail batem com o cadastro (dados de saúde não aparecem para quem
 * sabe apenas um dos dois). Limitado para evitar tentativas.
 */
export async function lastAnamneseAction(slug: string, phone: string, email: string): Promise<LastAnamnese | null> {
  if (!slugSchema.safeParse(slug).success) return null;
  const p = normalizeBrazilPhone(phone);
  const e = (email ?? "").trim().toLowerCase();
  if (!p || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  if (!(await checkRateLimit("anamnese-anterior", 8, 600))) return null;
  const business = await getPublicBusiness(slug);
  if (!business) return null;
  const db = createServiceClient();
  const { data: client } = await db.from("clients").select("id, email").eq("business_id", business.id).eq("phone", p).maybeSingle();
  if (!client?.email || client.email.trim().toLowerCase() !== e) return null;
  const { data: last } = await db
    .from("anamneses")
    .select("answers, created_at")
    .eq("client_id", client.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!last) return null;
  const date = new Intl.DateTimeFormat("pt-BR", { timeZone: business.timezone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(last.created_at));
  return { answers: last.answers as Record<string, unknown>, date };
}

export interface LoyaltyPreview {
  firstName: string;
  required: number;
  cardStamps: number;
  rewardAvailable: boolean;
  rewardExpiresAt: string | null;
  rewardServiceId: string;
  rewardName: string;
  rewardValueCents: number;
  rewardBookableOnline: boolean;
  qualifyingServiceIds: string[];
}

/**
 * Cartão fidelidade na hora de agendar: só com WhatsApp E e-mail batendo com o cadastro.
 * Mostra quantos carimbos a cliente tem e se o presente está disponível.
 */
export async function loyaltyPreviewAction(slug: string, phone: string, email: string): Promise<LoyaltyPreview | null> {
  if (!slugSchema.safeParse(slug).success) return null;
  if (!(await checkRateLimit("fidelidade-previa", 10, 600))) return null;
  const business = await getPublicBusiness(slug);
  if (!business) return null;
  const rules = await getLoyaltyRules(business.id);
  if (!rules) return null;
  const client = await findClientByPhoneAndEmail(business.id, phone, email);
  if (!client) return null;
  const card = await loyaltyCardFor(client.id, client.firstName);
  if (!card) return null;
  return {
    firstName: client.firstName,
    required: card.required,
    cardStamps: card.cardStamps,
    rewardAvailable: card.rewardsAvailable > 0,
    rewardExpiresAt: card.rewardExpiresAt,
    rewardServiceId: rules.rewardServiceId,
    rewardName: rules.rewardName,
    rewardValueCents: rules.rewardValueCents,
    rewardBookableOnline: rules.rewardBookableOnline,
    qualifyingServiceIds: rules.qualifyingServiceIds,
  };
}

/**
 * Controle de faltas na hora de agendar: com WhatsApp E e-mail batendo com o cadastro,
 * avisa que o agendamento online desta cliente exige o pagamento completo antecipado.
 */
export async function noShowCheckAction(slug: string, phone: string, email: string): Promise<boolean> {
  if (!slugSchema.safeParse(slug).success) return false;
  if (!(await checkRateLimit("faltas-previa", 10, 600))) return false;
  const business = await getPublicBusiness(slug);
  if (!business) return false;
  const { settings } = await getPublicBookingData(business.id);
  if (!settings?.deposit_enabled || !(settings.no_show_limit ?? 0)) return false;
  const client = await findClientByPhoneAndEmail(business.id, phone, email);
  if (!client) return false;
  const { data: n } = await createServiceClient().rpc("client_no_show_count", { p_client_id: client.id });
  return typeof n === "number" && n >= (settings.no_show_limit ?? 0);
}

const waitlistSchema = z.object({
  slug: slugSchema,
  day: dateKeySchema,
  fullName: z.string().trim().min(2, "Informe seu nome").max(120),
  phone: z.string().trim().min(8, "Informe seu WhatsApp").max(30),
  email: z.string().trim().toLowerCase().pipe(z.email("Confira o e-mail")),
});

/**
 * Lista de espera: a cliente pede para ser avisada (por e-mail) se abrir horário no dia escolhido
 * para os procedimentos selecionados. A equipe vê a lista no painel.
 */
export async function joinWaitlistAction(input: z.input<typeof waitlistSchema> & { serviceIds: string[] }): Promise<ActionResult> {
  const p = waitlistSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os dados.", fieldErrors: zodFieldErrors(p.error.issues) };
  const ids = serviceIdsSchema.safeParse(input.serviceIds);
  if (!ids.success) return { ok: false, error: "Escolha o procedimento." };
  const phone = normalizeBrazilPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Confira o WhatsApp (com DDD).", fieldErrors: { phone: "WhatsApp inválido" } };
  if (!(await checkRateLimit("lista-espera", 5, 600))) return { ok: false, error: "Muitas tentativas. Tente de novo em alguns minutos." };
  const business = await getPublicBusiness(p.data.slug);
  if (!business) return { ok: false, error: "Empresa não encontrada." };
  const { services, settings } = await getPublicBookingData(business.id);
  if (!settings?.online_enabled) return { ok: false, error: "O agendamento online está pausado no momento." };
  const today = todayKey(business.timezone);
  if (p.data.day < today || p.data.day > addDaysKey(today, settings.max_advance_days ?? 60)) {
    return { ok: false, error: "Escolha um dia dentro do período de agendamento.", fieldErrors: { day: "Dia fora do período" } };
  }
  const chosen = ids.data.map((id) => services.find((s) => s.id === id)).filter(Boolean) as { id: string; name: string }[];
  if (chosen.length !== ids.data.length) return { ok: false, error: "Procedimento indisponível." };
  const db = createServiceClient();
  const { error } = await db.from("waitlist_entries").insert({
    business_id: business.id,
    full_name: p.data.fullName,
    phone,
    email: p.data.email,
    service_ids: ids.data,
    service_names: chosen.map((s) => s.name).join(" + ").slice(0, 300),
    day: p.data.day,
  });
  const dayLabel = formatDateKeyPt(p.data.day);
  if (error) {
    if (error.code === "23505") return { ok: true, message: `Você já está na lista de espera de ${dayLabel}. Se abrir horário, avisamos por e-mail. 💛` };
    return { ok: false, error: "Não foi possível entrar na lista agora. Tente de novo ou fale pelo WhatsApp." };
  }
  after(() =>
    notifyAdmins(business.id, {
      kind: "lead",
      title: "Nova cliente na lista de espera",
      body: `${p.data.fullName.split(" ")[0]} quer ${chosen.map((s) => s.name).join(" + ")} em ${dayLabel}`,
      url: "/admin/lista-de-espera",
    }).catch(() => undefined),
  );
  return { ok: true, message: `Prontinho! Você está na lista de espera de ${dayLabel}. Se abrir horário, avisamos por e-mail na hora. 💛` };
}

function formatDateKeyPt(day: string) {
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

/** Prévia do vale-presente na revisão do agendamento. */
export async function giftCardPreviewAction(slug: string, code: string, serviceIds: string[], startsAt?: string) {
  if (!slugSchema.safeParse(slug).success) return { ok: false as const, error: "Indisponível." };
  if (!(await checkRateLimit("vale-previa", 15, 600))) return { ok: false as const, error: "Muitas tentativas. Aguarde alguns minutos." };
  const ids = serviceIdsSchema.safeParse(serviceIds);
  if (!ids.success) return { ok: false as const, error: "Escolha o procedimento." };
  const business = await getPublicBusiness(slug);
  if (!business) return { ok: false as const, error: "Indisponível." };
  return previewGiftCard(business.id, String(code ?? "").slice(0, 20), ids.data, z.iso.datetime({ offset: true }).safeParse(startsAt).success ? startsAt : undefined);
}

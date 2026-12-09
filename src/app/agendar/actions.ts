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
import { getDepositCheckoutUrl } from "@/lib/infinitepay";
import { clientReferralLink, getPublicBookingData, getReferralProgram, resolveOffers } from "@/lib/public-data";
import { cleanReferralCode, discountText } from "@/lib/coupon-code";
import { SITE_URL } from "@/lib/env";

export interface Slot {
  start: string;
  end: string;
}

const uuid = z.uuid();

const offerIdsSchema = z.array(z.uuid()).max(5);

export async function getAvailableDaysAction(slug: string, serviceId: string, from: string, to: string, offerIds: string[] = []): Promise<string[]> {
  if (!slugSchema.safeParse(slug).success || !uuid.safeParse(serviceId).success) return [];
  if (!dateKeySchema.safeParse(from).success || !dateKeySchema.safeParse(to).success) return [];
  if (!offerIdsSchema.safeParse(offerIds).success) return [];
  if (!(await checkRateLimit("dias", 90, 60))) return [];
  const business = await getPublicBusiness(slug);
  if (!business) return [];
  const offers = await resolveOffers(business.id, serviceId, offerIds);
  if (!offers) return [];
  const db = createServiceClient();
  const { data, error } = await db.rpc("get_available_days_v2", {
    p_business_id: business.id,
    p_service_id: serviceId,
    p_from: from,
    p_to: to,
    p_extra_minutes: offers.minutes,
  });
  if (error) return [];
  return (data as string[]) ?? [];
}

export async function getAvailableSlotsAction(slug: string, serviceId: string, day: string, offerIds: string[] = []): Promise<Slot[]> {
  if (!slugSchema.safeParse(slug).success || !uuid.safeParse(serviceId).success || !dateKeySchema.safeParse(day).success) return [];
  if (!offerIdsSchema.safeParse(offerIds).success) return [];
  if (!(await checkRateLimit("horarios", 120, 60))) return [];
  const business = await getPublicBusiness(slug);
  if (!business) return [];
  const offers = await resolveOffers(business.id, serviceId, offerIds);
  if (!offers) return [];
  const db = createServiceClient();
  const { data, error } = await db.rpc("get_available_slots_v2", {
    p_business_id: business.id,
    p_service_id: serviceId,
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
  return (await filterSlotsByGoogle(business.id, serviceId, slots)).slots;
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
}

export interface ReferralPreview {
  kind: "reward" | "friend";
  discountCents: number;
}

/** Prévia do desconto de indicação na revisão (não consome nada). */
export async function previewReferralAction(slug: string, serviceId: string, phone: string, email: string, code?: string | null): Promise<ReferralPreview | null> {
  if (!slugSchema.safeParse(slug).success || !uuid.safeParse(serviceId).success) return null;
  if (!(await checkRateLimit("indicacao", 20, 600))) return null;
  const business = await getPublicBusiness(slug);
  if (!business) return null;
  const p = normalizeBrazilPhone(phone);
  if (!p) return null;
  const { data } = await createServiceClient().rpc("referral_preview", {
    p_business_id: business.id,
    p_service_id: serviceId,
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

/** Prévia do cupom (não consome o uso; o uso é confirmado ao concluir o agendamento). */
export async function previewCouponAction(slug: string, serviceId: string, code: string, phone: string): Promise<ActionResult<CouponPreview>> {
  if (!slugSchema.safeParse(slug).success || !uuid.safeParse(serviceId).success) return { ok: false, error: "Dados inválidos." };
  const clean = code.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9_-]{3,30}$/.test(clean)) return { ok: false, error: friendlyDbError("CUPOM_INVALIDO") };
  if (!(await checkRateLimit("cupom", 20, 600))) return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos." };
  const business = await getPublicBusiness(slug);
  if (!business) return { ok: false, error: "Empresa não encontrada." };
  const { data, error } = await createServiceClient().rpc("coupon_check", {
    p_business_id: business.id,
    p_code: clean,
    p_service_id: serviceId,
    p_phone: normalizeBrazilPhone(phone) ?? null,
    p_lock: false,
  });
  const row = (data as { code: string; discount_cents: number; original_cents: number; final_cents: number; error: string | null }[] | null)?.[0];
  if (error || !row) return { ok: false, error: "Não foi possível validar o cupom." };
  if (row.error) return { ok: false, error: friendlyDbError(row.error) };
  return { ok: true, data: { code: row.code, discountCents: row.discount_cents, originalCents: row.original_cents, finalCents: row.final_cents } };
}

export async function createBookingAction(input: {
  slug: string;
  serviceId: string;
  startsAt: string;
  client: unknown;
  couponCode?: string;
  offerIds?: string[];
  referralCode?: string | null;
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

  if (!(await checkRateLimit("reserva", 6, 600))) {
    return { ok: false, error: "Muitas tentativas em pouco tempo. Aguarde alguns minutos ou fale conosco pelo WhatsApp." };
  }

  const business = await getPublicBusiness(base.data.slug);
  if (!business) return { ok: false, error: "Empresa não encontrada." };
  const { settings } = await getPublicBookingData(business.id);
  if (!parsed.data.terms) {
    return { ok: false, error: "É necessário aceitar os Termos de Uso e a política de cancelamento.", fieldErrors: { terms: "Aceite os termos para continuar" } };
  }

  const offerIds = offerIdsSchema.safeParse(input.offerIds ?? []);
  const offers = offerIds.success ? await resolveOffers(business.id, base.data.serviceId, offerIds.data) : null;
  if (!offers) return { ok: false, error: friendlyDbError("OFERTA_INDISPONIVEL") };

  // Agenda externa (Google): recusa conflito; se a consulta falhar, o pedido fica pendente.
  const external = await checkSlotAgainstGoogle(business.id, base.data.serviceId, base.data.startsAt, offers.minutes);
  if (external.busy) {
    return { ok: false, error: friendlyDbError("HORARIO_INDISPONIVEL"), fieldErrors: { _code: "HORARIO_INDISPONIVEL" } };
  }

  const { token, hash } = newManageToken();
  const db = createServiceClient();
  const { data, error } = await db.rpc("create_online_booking_v4", {
    p_business_id: business.id,
    p_service_id: base.data.serviceId,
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
  });

  if (error) {
    if (error.message.includes("CUPOM_")) return { ok: false, error: friendlyDbError(error.message), fieldErrors: { _code: "CUPOM" } };
    const code = error.message.includes("HORARIO_INDISPONIVEL") ? "HORARIO_INDISPONIVEL" : undefined;
    return { ok: false, error: friendlyDbError(error.message), ...(code ? { fieldErrors: { _code: code } } : {}) };
  }
  const row = (data as { appointment_id: string; reference_code: string; status: "pending" | "confirmed" }[])[0];
  const { data: saved } = await db
    .from("appointments")
    .select("status, deposit_cents, deposit_status, deposit_due_at, client_id, referral_discount_cents")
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
        })
      : null;
  if (deposit) deposit.checkoutUrl = await getDepositCheckoutUrl(row.appointment_id);
  // Link de indicação da própria cliente (para indicar amigas)
  let referral: BookingCreated["referral"] = null;
  if (saved?.client_id) {
    const [link, program] = await Promise.all([clientReferralLink(business.id, saved.client_id, SITE_URL), getReferralProgram(business.id)]);
    if (link && program) referral = { link, rewardLabel: discountText(program.reward_type, program.reward_value) };
  }
  return {
    ok: true,
    data: { reference: row.reference_code, token, status, deposit, referral, referralDiscountCents: saved?.referral_discount_cents ?? 0 },
  };
}

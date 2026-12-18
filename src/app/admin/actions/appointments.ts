"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { afterAppointmentChange, type AppointmentEvent } from "@/lib/appointment-events";
import { filterSlotsByGoogle } from "@/lib/availability";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { localToUtcIso, parseMoneyToCents } from "@/lib/format";
import { dateKeySchema, timeSchema } from "@/lib/schemas";
import { zodFieldErrors, type ActionResult } from "@/lib/action";
import { feeCents, findRate, type CardFeeRate } from "@/lib/card-fees";

const statusEnum = z.enum(["pending", "confirmed", "in_progress", "completed", "cancelled", "no_show"]);

const appointmentSchema = z.object({
  id: z.uuid().optional().nullable(),
  serviceId: z.uuid({ message: "Escolha o serviço" }),
  clientId: z.uuid({ message: "Escolha a cliente" }),
  professionalId: z.string().optional().nullable(),
  date: dateKeySchema,
  time: timeSchema,
  status: statusEnum,
  price: z.string().optional().default(""),
  notes: z.string().trim().max(1000).optional().default(""),
  allowOutsideHours: z.boolean().optional().default(false),
  couponCode: z.string().trim().max(30).optional().default(""),
  /** Procedimentos adicionais (além do principal), na ordem. */
  extraServiceIds: z.array(z.uuid()).max(9).optional().default([]),
});
export type AppointmentInput = z.input<typeof appointmentSchema>;

function refresh(id?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/agenda");
  if (id) revalidatePath(`/admin/agenda/${id}`);
}

export async function saveAppointmentAction(input: AppointmentInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await assertAdmin();
    const parsed = appointmentSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Confira os campos.", fieldErrors: zodFieldErrors(parsed.error.issues) };
    const v = parsed.data;
    const priceCents = v.price ? parseMoneyToCents(v.price) : null;
    if (v.price && priceCents === null) return { ok: false, error: "Valor inválido.", fieldErrors: { price: "Valor inválido" } };

    let previous: { starts_at: string; status: string } | null = null;
    if (v.id) {
      const { data: prev } = await ctx.supabase.from("appointments").select("starts_at, status").eq("id", v.id).maybeSingle();
      previous = prev;
    }
    const { data, error } = await ctx.supabase.rpc("admin_save_appointment_v3", {
      p_business_id: ctx.business.id,
      p_appointment_id: v.id ?? null,
      p_service_id: v.serviceId,
      p_client_id: v.clientId,
      p_professional_id: v.professionalId && z.uuid().safeParse(v.professionalId).success ? v.professionalId : null,
      p_starts_at: localToUtcIso(v.date, v.time, ctx.business.timezone),
      p_status: v.status,
      p_price_cents: priceCents,
      p_notes: v.notes,
      p_allow_outside_hours: v.allowOutsideHours,
      p_coupon_code: v.couponCode,
      p_extra_service_ids: v.extraServiceIds.filter((x) => x !== v.serviceId),
    });
    if (error) {
      // No painel, quem já usou o cupom é a cliente (não a Julia).
      if (error.message.includes("CUPOM_JA_UTILIZADO")) {
        return { ok: false, error: "Esta cliente já usou este cupom.", fieldErrors: { couponCode: "Já usado por esta cliente" } };
      }
      const msg = friendlyDbError(error.message);
      return { ok: false, error: msg, fieldErrors: error.message.includes("CUPOM_") ? { couponCode: msg } : undefined };
    }
    const id = data as string;
    const newStart = localToUtcIso(v.date, v.time, ctx.business.timezone);
    let event: AppointmentEvent = "update";
    if (!previous) event = v.status === "confirmed" ? "confirm" : "update";
    else if (v.status === "cancelled" && previous.status !== "cancelled") event = "cancel";
    else if (Date.parse(previous.starts_at) !== Date.parse(newStart)) event = "reschedule";
    else if (v.status === "confirmed" && previous.status !== "confirmed") event = "confirm";
    after(() => afterAppointmentChange(id, event));
    refresh(id);
    return { ok: true, data: { id }, message: v.id ? "Agendamento atualizado." : "Agendamento criado." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro ao salvar." };
  }
}

export async function setAppointmentStatusAction(id: string, status: z.infer<typeof statusEnum>, reason?: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(id).success || !statusEnum.safeParse(status).success) return { ok: false, error: "Dados inválidos." };
    const { error } = await ctx.supabase.rpc("admin_set_appointment_status", {
      p_appointment_id: id,
      p_status: status,
      p_reason: (reason ?? "").slice(0, 300),
    });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    const event: AppointmentEvent =
      status === "confirmed" ? "confirm" : status === "cancelled" ? "cancel" : status === "completed" ? "complete" : "update";
    after(() => afterAppointmentChange(id, event));
    refresh(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function adminSlotsAction(serviceId: string, date: string, excludeId?: string | null, extraServiceIds: string[] = []): Promise<string[]> {
  const ctx = await assertAdmin();
  if (!z.uuid().safeParse(serviceId).success || !dateKeySchema.safeParse(date).success) return [];
  const extras = z.array(z.uuid()).max(9).safeParse(extraServiceIds);
  if (!extras.success) return [];
  const exclude = excludeId && z.uuid().safeParse(excludeId).success ? excludeId : null;
  // Os horários consideram todos os procedimentos do agendamento (principal + adicionais).
  const ids = [serviceId, ...extras.data.filter((x, i, a) => x !== serviceId && a.indexOf(x) === i)].slice(0, 5);
  const { data } = await ctx.supabase.rpc("get_available_slots_v3", {
    p_business_id: ctx.business.id,
    p_service_ids: ids,
    p_day: date,
    p_extra_minutes: 0,
    p_exclude_appointment_id: exclude,
    p_online: false,
  });
  const slots = ((data as { slot_start: string; slot_end: string }[]) ?? []).map((s) => ({
    start: new Date(s.slot_start).toISOString(),
    end: new Date(s.slot_end).toISOString(),
  }));
  return (await filterSlotsByGoogle(ctx.business.id, serviceId, slots)).slots.map((s) => s.start);
}

const paymentSchema = z.object({
  appointmentId: z.uuid(),
  amount: z.string().optional().default(""),
  discount: z.string().optional().default(""),
  method: z.enum(["pix", "dinheiro", "cartao_credito", "cartao_debito", "outros"]),
  notes: z.string().trim().max(300).optional().default(""),
  cardChannel: z.enum(["link", "tap"]).optional().default("tap"),
  cardBrand: z.enum(["visa", "mastercard", "elo", "amex", "hipercard"]).optional().default("visa"),
  installments: z.coerce.number().int().min(1).max(12).optional().default(1),
});

/** Taxa do cartão conforme a tabela cadastrada em Financeiro → Taxas de cartão. */
async function cardFeeFor(
  ctx: Awaited<ReturnType<typeof assertAdmin>>,
  amountCents: number,
  v: { method: string; cardChannel: "link" | "tap"; cardBrand: string; installments: number },
) {
  if (v.method !== "cartao_credito" && v.method !== "cartao_debito") return {};
  const method = v.method === "cartao_debito" ? "debito" : "credito";
  const channel = method === "debito" ? "tap" : v.cardChannel;
  const installments = method === "debito" ? 1 : v.installments;
  const { data } = await ctx.supabase.from("card_fee_rates").select("channel, brand, method, installments, rate").eq("business_id", ctx.business.id);
  const rate = findRate(((data ?? []) as CardFeeRate[]).map((r) => ({ ...r, rate: Number(r.rate) })), channel, method, installments, channel === "tap" ? (v.cardBrand as CardFeeRate["brand"]) : "todas");
  return {
    card_channel: channel,
    card_brand: channel === "tap" ? v.cardBrand : null,
    installments,
    fee_rate: rate,
    fee_cents: rate === null ? 0 : feeCents(amountCents, rate),
  };
}

export async function registerPaymentAction(input: z.input<typeof paymentSchema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    const parsed = paymentSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
    const v = parsed.data;
    const { data: appt } = await ctx.supabase.from("appointments").select("id, client_id, price_cents").eq("id", v.appointmentId).maybeSingle();
    if (!appt) return { ok: false, error: "Agendamento não encontrado." };
    const amountCents = parseMoneyToCents(v.amount || "0") ?? 0;
    const discountCents = parseMoneyToCents(v.discount || "0") ?? 0;
    if (amountCents <= 0 && discountCents <= 0) return { ok: false, error: "Informe o valor recebido (ou o desconto, se a cliente não pagou)." };
    // Recebido + desconto não pode passar do que falta (ex.: R$ 42 recebidos + R$ 42 de desconto num restante de R$ 42).
    const remaining = await remainingFor(ctx, appt.id, appt.price_cents);
    if (amountCents + discountCents > remaining) {
      return {
        ok: false,
        error: `O valor recebido + o desconto (${((amountCents + discountCents) / 100).toFixed(2).replace(".", ",")}) passam do que falta receber (${(remaining / 100).toFixed(2).replace(".", ",")}). Se a cliente não pagou o restante, deixe o valor recebido em 0 e coloque o restante no desconto.`,
      };
    }
    const { error } = await ctx.supabase.from("payments").insert({
      business_id: ctx.business.id,
      appointment_id: appt.id,
      client_id: appt.client_id,
      kind: "pagamento",
      amount_cents: amountCents,
      discount_cents: discountCents,
      method: amountCents > 0 ? v.method : "outros",
      notes: v.notes || (amountCents === 0 ? "Restante dispensado (não entra no caixa)" : null),
      created_by: ctx.userId,
      ...(amountCents > 0 ? await cardFeeFor(ctx, amountCents, v) : {}),
    });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh(appt.id);
    return { ok: true, message: "Pagamento registrado." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function deletePaymentAction(id: string, appointmentId: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true });
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Pagamento inválido." };
    const { error } = await ctx.supabase.from("payments").delete().eq("id", id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh(appointmentId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Sinal recebido: registra o pagamento (Pix) e, opcionalmente, confirma o agendamento. */
export async function confirmDepositAction(appointmentId: string, alsoConfirm: boolean): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(appointmentId).success) return { ok: false, error: "Agendamento inválido." };
    const { data: a } = await ctx.supabase
      .from("appointments")
      .select("id, client_id, status, deposit_cents, deposit_full, deposit_status")
      .eq("id", appointmentId)
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    if (!a) return { ok: false, error: "Agendamento não encontrado." };
    if (a.deposit_status !== "aguardando") return { ok: false, error: "Não há sinal pendente neste agendamento." };
    const { data: paidLink } = await ctx.supabase.from("payment_links").select("id").eq("appointment_id", a.id).eq("status", "pago").limit(1);
    if (paidLink?.length) return { ok: false, error: "Este sinal já foi pago pela InfinitePay e está registrado. Não precisa marcar de novo." };
    const { error: payError } = await ctx.supabase.from("payments").insert({
      business_id: ctx.business.id,
      appointment_id: a.id,
      client_id: a.client_id,
      kind: "pagamento",
      method: "pix",
      amount_cents: a.deposit_cents,
      notes: a.deposit_full ? "Pagamento completo do agendamento" : "Sinal do agendamento",
      created_by: ctx.userId,
    });
    if (payError) return { ok: false, error: friendlyDbError(payError.message) };
    const { error } = await ctx.supabase
      .from("appointments")
      .update({ deposit_status: "pago", deposit_paid_at: new Date().toISOString() })
      .eq("id", a.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    if (alsoConfirm && a.status === "pending") {
      const { error: stError } = await ctx.supabase.rpc("admin_set_appointment_status", { p_appointment_id: a.id, p_status: "confirmed", p_reason: "" });
      if (stError) return { ok: false, error: friendlyDbError(stError.message) };
      after(() => afterAppointmentChange(a.id, "confirm"));
    }
    refresh(a.id);
    return { ok: true, message: alsoConfirm ? "Sinal registrado e agendamento confirmado." : "Sinal registrado." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Dispensa o sinal (ex.: cliente de confiança) ou marca como devolvido. */
export async function setDepositStatusAction(appointmentId: string, status: "dispensado" | "devolvido"): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(appointmentId).success || !["dispensado", "devolvido"].includes(status)) return { ok: false, error: "Dados inválidos." };
    const { data: a } = await ctx.supabase
      .from("appointments")
      .select("id, client_id, deposit_cents, deposit_status")
      .eq("id", appointmentId)
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    if (!a) return { ok: false, error: "Agendamento não encontrado." };
    if (status === "dispensado" && a.deposit_status !== "aguardando") return { ok: false, error: "O sinal não está pendente." };
    if (status === "devolvido") {
      if (a.deposit_status !== "pago") return { ok: false, error: "Só é possível devolver um sinal recebido." };
      const { error: refundError } = await ctx.supabase.from("payments").insert({
        business_id: ctx.business.id,
        appointment_id: a.id,
        client_id: a.client_id,
        kind: "estorno",
        method: "pix",
        amount_cents: a.deposit_cents,
        notes: "Devolução do sinal",
        created_by: ctx.userId,
      });
      if (refundError) return { ok: false, error: friendlyDbError(refundError.message) };
    }
    const { error } = await ctx.supabase.from("appointments").update({ deposit_status: status }).eq("id", a.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh(a.id);
    return { ok: true, message: status === "dispensado" ? "Sinal dispensado." : "Devolução do sinal registrada." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Quanto ainda falta receber de um atendimento (valor − recebido − descontos + estornos). */
async function remainingFor(ctx: Awaited<ReturnType<typeof assertAdmin>>, appointmentId: string, priceCents: number) {
  const { data } = await ctx.supabase.from("payments").select("kind, amount_cents, discount_cents").eq("appointment_id", appointmentId);
  const settled = ((data ?? []) as { kind: string; amount_cents: number; discount_cents: number }[]).reduce(
    (t, p) => t + (p.kind === "pagamento" ? p.amount_cents + p.discount_cents : -p.amount_cents),
    0,
  );
  return Math.max(0, priceCents - settled);
}

const settleSchema = z.object({
  appointmentId: z.uuid(),
  settlement: z.enum(["recebido", "dispensado", "depois"]),
  method: z.enum(["pix", "dinheiro", "cartao_credito", "cartao_debito", "outros"]).optional().default("pix"),
});

/**
 * Concluir o atendimento dizendo o que aconteceu com o restante:
 * recebido (entra no caixa), dispensado (desconto, não entra no caixa) ou vai pagar depois (fica a receber).
 */
export async function completeWithSettlementAction(input: z.input<typeof settleSchema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    const p = settleSchema.safeParse(input);
    if (!p.success) return { ok: false, error: "Dados inválidos." };
    const v = p.data;
    const { data: appt } = await ctx.supabase.from("appointments").select("id, client_id, price_cents, status").eq("id", v.appointmentId).maybeSingle();
    if (!appt) return { ok: false, error: "Agendamento não encontrado." };
    const remaining = await remainingFor(ctx, appt.id, appt.price_cents);
    if (remaining > 0 && v.settlement !== "depois") {
      const received = v.settlement === "recebido";
      const { error } = await ctx.supabase.from("payments").insert({
        business_id: ctx.business.id,
        appointment_id: appt.id,
        client_id: appt.client_id,
        kind: "pagamento",
        method: received ? v.method : "outros",
        amount_cents: received ? remaining : 0,
        discount_cents: received ? 0 : remaining,
        notes: received ? "Restante recebido no atendimento" : "Restante dispensado (cortesia/acerto) — não entra no caixa",
        created_by: ctx.userId,
        ...(received ? await cardFeeFor(ctx, remaining, { method: v.method, cardChannel: "tap", cardBrand: "visa", installments: 1 }) : {}),
      });
      if (error) return { ok: false, error: friendlyDbError(error.message) };
    }
    if (appt.status !== "completed") {
      const { error } = await ctx.supabase.rpc("admin_set_appointment_status", { p_appointment_id: appt.id, p_status: "completed", p_reason: "" });
      if (error) return { ok: false, error: friendlyDbError(error.message) };
      after(() => afterAppointmentChange(appt.id, "complete"));
    }
    refresh(appt.id);
    return {
      ok: true,
      message:
        remaining === 0 || v.settlement === "depois"
          ? v.settlement === "depois" && remaining > 0
            ? "Atendimento concluído. O restante ficou em “a receber” no Financeiro."
            : "Atendimento concluído."
          : v.settlement === "recebido"
            ? "Atendimento concluído. Restante registrado."
            : "Atendimento concluído. Restante dispensado (não entra no caixa).",
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

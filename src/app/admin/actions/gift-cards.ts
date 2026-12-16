"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { createServiceClient } from "@/lib/supabase/admin";
import { parseMoneyToCents } from "@/lib/format";
import { sendGiftCardEmails } from "@/lib/gift-cards";
import { GIFT_THEME_KEYS } from "@/lib/gift-themes";
import { zodFieldErrors, type ActionResult } from "@/lib/action";

function refresh(id?: string) {
  revalidatePath("/admin/vale-presente");
  revalidatePath("/vale-presente");
  if (id) revalidatePath(`/admin/vale-presente/${id}`);
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  amounts: z.array(z.string()).max(8),
  serviceIds: z.array(z.uuid()).max(30),
  validDays: z.coerce.number().int().min(30, "Mínimo 30 dias").max(730, "Máximo 730 dias"),
});

/** Configuração do vale-presente (só o administrador geral). */
export async function saveGiftSettingsAction(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ platformAdmin: true });
    const p = settingsSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os campos.", fieldErrors: zodFieldErrors(p.error.issues) };
    const amounts = [...new Set(p.data.amounts.map((a) => parseMoneyToCents(a)).filter((a): a is number => a !== null))].sort((a, b) => a - b);
    if (amounts.some((a) => a < 1000 || a > 500000)) return { ok: false, error: "Use valores entre R$ 10,00 e R$ 5.000,00.", fieldErrors: { amounts: "Valor fora do limite" } };
    if (p.data.enabled && !amounts.length && !p.data.serviceIds.length) return { ok: false, error: "Cadastre pelo menos um valor ou um procedimento." };
    const db = createServiceClient();
    const { data: svcs } = p.data.serviceIds.length
      ? await db.from("services").select("id").eq("business_id", ctx.business.id).in("id", p.data.serviceIds)
      : { data: [] };
    const { error } = await db
      .from("gift_card_settings")
      .upsert({
        business_id: ctx.business.id,
        enabled: p.data.enabled,
        amounts,
        service_ids: ((svcs ?? []) as { id: string }[]).map((s) => s.id),
        valid_days: p.data.validDays,
        updated_at: new Date().toISOString(),
      });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh();
    return { ok: true, message: p.data.enabled ? "Vale-presente salvo e ativo no site." : "Vale-presente salvo (desligado)." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

const campaignSchema = z.object({
  id: z.uuid().optional().nullable(),
  name: z.string().trim().min(2, "Dê um nome à campanha").max(60),
  theme: z.enum(GIFT_THEME_KEYS as [string, ...string[]]),
  headline: z.string().trim().max(120).optional().default(""),
  defaultMessage: z.string().trim().max(400).optional().default(""),
  startsOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(""),
  endsOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(""),
  active: z.boolean(),
});

export async function saveGiftCampaignAction(input: z.input<typeof campaignSchema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ platformAdmin: true });
    const p = campaignSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os campos.", fieldErrors: zodFieldErrors(p.error.issues) };
    const v = p.data;
    if (v.startsOn && v.endsOn && v.endsOn < v.startsOn) return { ok: false, error: "A data final precisa ser depois da inicial." };
    const row = {
      business_id: ctx.business.id,
      name: v.name,
      theme: v.theme,
      headline: v.headline,
      default_message: v.defaultMessage,
      starts_on: v.startsOn || null,
      ends_on: v.endsOn || null,
      active: v.active,
    };
    const db = createServiceClient();
    const { error } = v.id
      ? await db.from("gift_card_campaigns").update(row).eq("id", v.id).eq("business_id", ctx.business.id)
      : await db.from("gift_card_campaigns").insert(row);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh();
    return { ok: true, message: "Campanha salva." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function deleteGiftCampaignAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ platformAdmin: true });
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Campanha inválida." };
    const { error } = await createServiceClient().from("gift_card_campaigns").delete().eq("id", id).eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh();
    return { ok: true, message: "Campanha removida." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Pix do vale recebido na conta do studio: libera o vale e envia por e-mail (equipe). */
export async function confirmGiftPixAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true });
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Vale inválido." };
    const { data, error } = await ctx.supabase.rpc("gift_card_mark_paid", { p_gift_card_id: id, p_method: "pix" });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    if (!data) return { ok: false, error: "Este vale já estava pago ou cancelado." };
    after(() => sendGiftCardEmails(id).catch(() => undefined));
    refresh(id);
    return { ok: true, message: "Pagamento confirmado. O vale foi liberado e enviado por e-mail. 🎁" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function resendGiftEmailAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Vale inválido." };
    const { data: g } = await ctx.supabase.from("gift_cards").select("id").eq("id", id).maybeSingle();
    if (!g) return { ok: false, error: "Vale não encontrado." };
    const n = await sendGiftCardEmails(id, true);
    return n ? { ok: true, message: `Vale reenviado (${n} e-mail${n === 1 ? "" : "s"}).` } : { ok: false, error: "Não foi possível enviar agora." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Cancela um pedido ainda não pago. */
export async function cancelGiftOrderAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true });
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Vale inválido." };
    const { data: g } = await ctx.supabase.from("gift_cards").select("id, status").eq("id", id).maybeSingle();
    if (!g) return { ok: false, error: "Vale não encontrado." };
    if (g.status !== "aguardando") return { ok: false, error: "Só dá para cancelar pedidos ainda não pagos." };
    const { error } = await createServiceClient().from("gift_cards").update({ status: "cancelado" }).eq("id", id).eq("status", "aguardando");
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh(id);
    return { ok: true, message: "Pedido cancelado." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

const GIFT_ERRORS: Record<string, string> = {
  VALE_INVALIDO: "Código de vale-presente não encontrado.",
  VALE_NAO_PAGO: "Esse vale ainda não foi pago.",
  VALE_USADO: "Esse vale-presente já foi usado.",
  VALE_VENCIDO: "Esse vale-presente venceu.",
  VALE_JA_APLICADO: "Esse vale já está aplicado neste agendamento.",
  VALE_SEM_PROCEDIMENTO: "Esse vale é de um procedimento que não está neste agendamento.",
  VALE_SEM_VALOR: "Este agendamento já está sem valor a pagar.",
  VALE_STATUS: "Só dá para usar o vale em agendamentos pendentes ou confirmados.",
};
function giftError(m: string) {
  const k = Object.keys(GIFT_ERRORS).find((x) => m.includes(x));
  return k ? GIFT_ERRORS[k] : friendlyDbError(m);
}

/** Painel: usa um vale-presente num agendamento (ex.: cliente mostrou o código no studio). */
export async function applyGiftToAppointmentAction(appointmentId: string, code: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(appointmentId).success) return { ok: false, error: "Agendamento inválido." };
    const { data, error } = await ctx.supabase.rpc("gift_card_apply", { p_appointment_id: appointmentId, p_code: String(code ?? "").slice(0, 20) });
    if (error) return { ok: false, error: giftError(error.message) };
    revalidatePath(`/admin/agenda/${appointmentId}`);
    return { ok: true, message: `Vale aplicado: ${((data as number) / 100).toFixed(2).replace(".", ",")} descontados. 🎁` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function removeGiftFromAppointmentAction(appointmentId: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(appointmentId).success) return { ok: false, error: "Agendamento inválido." };
    const { error } = await ctx.supabase.rpc("gift_card_reverse", { p_appointment_id: appointmentId, p_restore_price: true });
    if (error) return { ok: false, error: giftError(error.message) };
    revalidatePath(`/admin/agenda/${appointmentId}`);
    return { ok: true, message: "Vale removido. O saldo voltou para o vale." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

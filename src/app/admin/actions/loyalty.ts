"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { dateKeySchema } from "@/lib/schemas";
import { zodFieldErrors, type ActionResult } from "@/lib/action";

const programSchema = z.object({
  enabled: z.boolean(),
  startDate: dateKeySchema,
  visitsRequired: z.coerce.number().int().min(2, "Mínimo 2").max(20, "Máximo 20"),
  rewardServiceId: z.uuid({ message: "Escolha o procedimento do presente" }),
  validDays: z.union([z.literal(""), z.coerce.number().int().min(7, "Mínimo 7 dias").max(730, "Máximo 730 dias")]),
  autoComplete: z.boolean(),
});
export type LoyaltyProgramInput = z.input<typeof programSchema>;

function refresh() {
  revalidatePath("/admin/fidelidade");
  revalidatePath("/fidelidade");
  revalidatePath("/agendar", "layout");
}

const LOYALTY_ERRORS: Record<string, string> = {
  FIDELIDADE_SEM_SERVICO: "Para usar o presente, o agendamento precisa ter o procedimento do presente (avulso, como adicional ou dentro de um combo).",
  FIDELIDADE_COM_CUPOM: "O presente de fidelidade não junta com cupom. Remova o cupom do agendamento para usar o presente.",
  FIDELIDADE_SEM_PRESENTE: "Esta cliente não tem presente de fidelidade disponível.",
  FIDELIDADE_STATUS: "Só dá para usar o presente em agendamentos pendentes ou confirmados.",
};
function loyaltyError(message: string) {
  const key = Object.keys(LOYALTY_ERRORS).find((k) => message.includes(k));
  return key ? LOYALTY_ERRORS[key] : friendlyDbError(message);
}

export async function saveLoyaltyProgramAction(input: LoyaltyProgramInput): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "fidelidade" });
    const p = programSchema.safeParse(input);
    if (!p.success) return { ok: false, error: "Confira os campos.", fieldErrors: zodFieldErrors(p.error.issues) };
    const v = p.data;
    const { data: svc } = await ctx.supabase.from("services").select("id").eq("id", v.rewardServiceId).eq("business_id", ctx.business.id).maybeSingle();
    if (!svc) return { ok: false, error: "Procedimento do presente inválido.", fieldErrors: { rewardServiceId: "Escolha um procedimento" } };
    const { error } = await ctx.supabase
      .from("loyalty_programs")
      .update({
        enabled: v.enabled,
        start_date: v.startDate,
        visits_required: v.visitsRequired,
        reward_service_id: v.rewardServiceId,
        reward_valid_days: typeof v.validDays === "number" ? v.validDays : null,
        auto_complete: v.autoComplete,
      })
      .eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh();
    return { ok: true, message: v.enabled ? "Programa de fidelidade salvo e ativo." : "Programa salvo (desativado)." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

const adjustSchema = z.object({
  clientId: z.uuid(),
  delta: z.coerce.number().int().min(-20).max(20).refine((n) => n !== 0, "Informe quantos carimbos"),
  reason: z.string().trim().min(3, "Escreva o motivo").max(200),
});

export async function adjustLoyaltyAction(input: z.input<typeof adjustSchema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "fidelidade" });
    const p = adjustSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os campos.", fieldErrors: zodFieldErrors(p.error.issues) };
    const { error } = await ctx.supabase.rpc("loyalty_adjust", { p_client_id: p.data.clientId, p_delta: p.data.delta, p_reason: p.data.reason });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    refresh();
    revalidatePath(`/admin/clientes/${p.data.clientId}`);
    return { ok: true, message: p.data.delta > 0 ? `${p.data.delta} carimbo(s) adicionado(s).` : `${-p.data.delta} carimbo(s) retirado(s).` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Agendamento manual (ou ajuste): usa o presente de fidelidade da cliente neste agendamento. */
export async function applyLoyaltyAction(appointmentId: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(appointmentId).success) return { ok: false, error: "Agendamento inválido." };
    const { data, error } = await ctx.supabase.rpc("loyalty_apply", { p_appointment_id: appointmentId });
    if (error) return { ok: false, error: loyaltyError(error.message) };
    if (!data) return { ok: false, error: "O Programa de Fidelidade está desligado ou sem procedimento de presente." };
    refresh();
    revalidatePath(`/admin/agenda/${appointmentId}`);
    revalidatePath("/admin/agenda");
    return { ok: true, message: "Presente de fidelidade aplicado neste agendamento. 🎁" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function unapplyLoyaltyAction(appointmentId: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(appointmentId).success) return { ok: false, error: "Agendamento inválido." };
    const { error } = await ctx.supabase.rpc("loyalty_unapply", { p_appointment_id: appointmentId });
    if (error) return { ok: false, error: loyaltyError(error.message) };
    refresh();
    revalidatePath(`/admin/agenda/${appointmentId}`);
    return { ok: true, message: "Presente removido deste agendamento. Ele voltou para a cliente." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

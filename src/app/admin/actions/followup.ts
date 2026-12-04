"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import type { ActionResult } from "@/lib/action";

const STATUS = ["novo", "contatado", "agendou", "sem_interesse"] as const;

/** Atualiza a situação de um pedido de contato feito pela assistente. */
export async function setLeadStatusAction(id: string, status: (typeof STATUS)[number]): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true });
    if (!z.uuid().safeParse(id).success || !STATUS.includes(status)) return { ok: false, error: "Pedido inválido." };
    const row: Record<string, unknown> = { status };
    if (status === "contatado") row.contacted_at = new Date().toISOString();
    const { error } = await ctx.supabase.from("assistant_leads").update(row).eq("id", id).eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/follow-up");
    const label = { novo: "Voltou para novos.", contatado: "Marcado como contatado.", agendou: "Marcado como agendou.", sem_interesse: "Marcado como sem interesse." }[status];
    return { ok: true, message: label };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

export async function deleteLeadAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true });
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Pedido inválido." };
    const { error } = await ctx.supabase.from("assistant_leads").delete().eq("id", id).eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/follow-up");
    return { ok: true, message: "Pedido excluído." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Lembrete de retorno por e-mail (N dias depois do último atendimento). null = desligado. */
export async function saveFollowupSettingsAction(days: number | null): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "assistente" });
    if (days !== null && (!Number.isInteger(days) || days < 7 || days > 365)) {
      return { ok: false, error: "Escolha entre 7 e 365 dias.", fieldErrors: { days: "Entre 7 e 365" } };
    }
    const { error } = await ctx.supabase.from("assistant_settings").update({ followup_return_days: days }).eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/follow-up");
    return { ok: true, message: days ? `Lembrete de retorno ligado: ${days} dias depois do atendimento.` : "Lembrete de retorno desligado." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

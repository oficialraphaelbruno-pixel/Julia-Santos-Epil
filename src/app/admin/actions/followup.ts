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

/**
 * Sequência de retorno por e-mail. days = e-mail 1 (null = desligado); quiz liga os e-mails 2 (quiz) e 3.
 */
export async function saveFollowupSettingsAction(
  days: number | null,
  seq: { quiz: boolean; secondDays: number; thirdHours: number } = { quiz: false, secondDays: 7, thirdHours: 72 },
): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "assistente" });
    if (days !== null && (!Number.isInteger(days) || days < 7 || days > 365)) {
      return { ok: false, error: "Escolha entre 7 e 365 dias.", fieldErrors: { days: "Entre 7 e 365" } };
    }
    if (!Number.isInteger(seq.secondDays) || seq.secondDays < 1 || seq.secondDays > 60) return { ok: false, error: "O e-mail 2 vai de 1 a 60 dias depois do e-mail 1." };
    if (!Number.isInteger(seq.thirdHours) || seq.thirdHours < 24 || seq.thirdHours > 720) return { ok: false, error: "O e-mail 3 vai de 24 a 720 horas depois do e-mail 2." };
    const { error } = await ctx.supabase
      .from("assistant_settings")
      .update({
        followup_return_days: days,
        followup_quiz_enabled: days !== null && seq.quiz,
        followup_second_days: seq.secondDays,
        followup_third_hours: seq.thirdHours,
      })
      .eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/follow-up");
    return {
      ok: true,
      message: days
        ? seq.quiz
          ? `Sequência ligada: e-mail ${days} dias depois, quiz ${seq.secondDays} dias depois e o último ${seq.thirdHours}h depois.`
          : `Lembrete de retorno ligado: ${days} dias depois do atendimento.`
        : "Lembrete de retorno desligado.",
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { sendMonthlyReport } from "@/lib/monthly-report";
import type { ActionResult } from "@/lib/action";

const emailsSchema = z.array(z.string().trim().toLowerCase().pipe(z.email("E-mail inválido"))).max(5, "No máximo 5 e-mails");

export async function saveReportEmailsAction(emails: string[]): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "financeiro" });
    const p = emailsSchema.safeParse(emails.filter((e) => e.trim()));
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os e-mails." };
    const { error } = await ctx.supabase.from("businesses").update({ monthly_report_emails: [...new Set(p.data)] }).eq("id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/resumo");
    return { ok: true, message: "E-mails do resumo salvos." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

/** Envia agora o resumo do mês escolhido (para todos os e-mails cadastrados). */
export async function sendReportNowAction(month: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "financeiro" });
    if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: "Mês inválido." };
    const r = await sendMonthlyReport(ctx.business.id, month, { force: true });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `Resumo enviado para ${r.sent} e-mail(s).` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

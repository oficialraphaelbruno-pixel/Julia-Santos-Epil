"use server";

import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { askAnalyst } from "@/lib/mel-analyst";
import { checkRateLimit } from "@/lib/rate-limit";
import type { ActionResult } from "@/lib/action";

const historySchema = z
  .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }))
  .min(1)
  .max(30);

/** Mel Analista: só o ADM Supremo (administrador geral) pode usar. */
export async function askAnalystAction(history: unknown): Promise<ActionResult<{ text: string }>> {
  try {
    const ctx = await assertAdmin({ platformAdmin: true });
    const parsed = historySchema.safeParse(history);
    if (!parsed.success || parsed.data.at(-1)?.role !== "user") return { ok: false, error: "Escreva a sua pergunta." };
    if (!(await checkRateLimit("mel-analista", 30, 600))) return { ok: false, error: "Muitas perguntas seguidas. Aguarde alguns minutos." };
    const { data: profile } = await ctx.supabase.from("profiles").select("full_name").eq("id", ctx.userId).maybeSingle();
    const userName = (profile?.full_name as string | null)?.trim().split(/\s+/)[0] || ctx.email.split("@")[0];
    const r = await askAnalyst({
      businessId: ctx.business.id,
      businessName: ctx.business.name,
      tz: ctx.business.timezone,
      userName,
      history: parsed.data,
    });
    return r.ok ? { ok: true, data: { text: r.text } } : { ok: false, error: r.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro ao consultar a Mel." };
  }
}

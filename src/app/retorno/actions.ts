"use server";

import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseReturnAnswers, returnResult, RETURN_QUIZ, type ReturnResult } from "@/lib/return-quiz";
import { discountText } from "@/lib/coupon-code";
import { findJourney } from "./data";

const schema = z.object({ token: z.string().max(64), answers: z.array(z.string().max(20)).max(10) });

/** Guarda as respostas do quiz de retorno (usadas no e-mail 3) e devolve o resultado. */
export async function saveReturnQuizAction(input: z.input<typeof schema>): Promise<{ ok: true; result: ReturnResult } | { ok: false; error: string }> {
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false, error: "Respostas inválidas." };
  if (!(await checkRateLimit("retorno-quiz", 20, 600))) return { ok: false, error: "Muitas tentativas. Tente de novo daqui a pouco." };
  const answers = parseReturnAnswers(p.data.answers);
  if (!answers) return { ok: false, error: "Responda todas as perguntas." };
  const j = await findJourney(p.data.token);
  if (!j) return { ok: false, error: "Link inválido ou expirado." };
  const db = createServiceClient();
  await db
    .from("return_followups")
    .update({ quiz: { respostas: RETURN_QUIZ.map((q) => answers[q.key]), ...answers }, quiz_at: new Date().toISOString() })
    .eq("id", j.id);
  const { data: ref } = await db.from("referral_programs").select("enabled, reward_type, reward_value").eq("business_id", j.business_id).maybeSingle();
  const referralLabel = ref?.enabled ? discountText(ref.reward_type as string, ref.reward_value as number) : null;
  return { ok: true, result: returnResult(answers, { referralLabel }) };
}

/** Sair da lista: desliga a autorização de novidades da cliente e encerra a sequência. */
export async function unsubscribeReturnAction(token: string): Promise<{ ok: boolean }> {
  if (!(await checkRateLimit("retorno-sair", 10, 600))) return { ok: false };
  const j = await findJourney(token);
  if (!j) return { ok: false };
  const db = createServiceClient();
  await db.from("clients").update({ marketing_consent: false }).eq("id", j.client_id).eq("business_id", j.business_id);
  await db.from("return_followups").update({ stopped_reason: "descadastrou" }).eq("client_id", j.client_id).is("stopped_reason", null);
  return { ok: true };
}

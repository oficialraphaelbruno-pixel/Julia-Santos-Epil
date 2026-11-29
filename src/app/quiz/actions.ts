"use server";

import { z } from "zod";
import { getPublicBusiness } from "@/lib/public-data";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/admin";
import { cleanSource, scoreQuiz, type QuizResult } from "@/lib/skin-quiz";

const schema = z.object({
  slug: z.string().trim().min(1).max(60),
  answers: z.array(z.number().int()).max(20),
  source: z.string().max(60).optional().nullable(),
});

/** Calcula o resultado no servidor e guarda só a faixa e a pontuação (sem dados pessoais). */
export async function saveQuizResultAction(input: z.input<typeof schema>): Promise<{ ok: true; result: QuizResult; percent: number } | { ok: false }> {
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false };
  const scored = scoreQuiz(p.data.answers);
  if (!scored) return { ok: false };
  if (await checkRateLimit("quiz", 10, 600)) {
    const business = await getPublicBusiness(p.data.slug);
    if (business) {
      await createServiceClient()
        .from("quiz_responses")
        .insert({ business_id: business.id, result: scored.result, score_percent: scored.percent, source: cleanSource(p.data.source) });
    }
  }
  return { ok: true, ...scored };
}

import "server-only";

export { parseSuggestion, type FaqSuggestion } from "@/lib/faq-suggest-core";
import { createServiceClient } from "@/lib/supabase/admin";
import { getPublicBusiness } from "@/lib/public-data";
import { getFaqData } from "@/lib/faq-data";
import { assistantKnowledge } from "@/lib/faq-content";
import { parseSuggestion, SUGGESTIONS_PER_DAY, suggestionSystemPrompt, type FaqSuggestion } from "@/lib/faq-suggest-core";
import { generateJson, openAIConfigured } from "@/lib/openai-text";
import { SITE_URL } from "@/lib/env";
import { localToUtcIso, todayKey } from "@/lib/format";

/** Gera (e grava) a sugestão de FAQ para uma pergunta registrada pela assistente. */
export async function suggestForLog(businessSlug: string, logId: number): Promise<FaqSuggestion | null> {
  if (!openAIConfigured()) return null;
  const db = createServiceClient();
  const business = await getPublicBusiness(businessSlug);
  if (!business) return null;
  const { data: log } = await db.from("assistant_logs").select("id, question").eq("id", logId).eq("business_id", business.id).maybeSingle();
  if (!log) return null;

  const tz = business.timezone;
  const { count } = await db
    .from("assistant_logs")
    .select("id", { count: "exact", head: true })
    .eq("business_id", business.id)
    .gte("suggested_at", localToUtcIso(todayKey(tz), "00:00", tz));
  if ((count ?? 0) >= SUGGESTIONS_PER_DAY) return null;

  const data = await getFaqData(business.id);
  const knowledge = assistantKnowledge({
    business,
    settings: data.settings,
    services: data.services,
    faq: data.faq,
    extraInfo: data.assistant?.extra_info ?? null,
    siteUrl: SITE_URL,
    bookingPath: `/agendar/${business.slug}`,
    referral: data.referral,
  });
  const raw = await generateJson<unknown>({
    businessId: business.id,
    tz,
    system: suggestionSystemPrompt(knowledge, business.name),
    user: `Pergunta da cliente: "${String(log.question).slice(0, 600)}"`,
    maxTokens: 700,
  });
  const s = parseSuggestion(raw);
  if (!s) return null;
  await db
    .from("assistant_logs")
    .update({ suggestion: s, suggested_at: new Date().toISOString() })
    .eq("id", logId)
    .eq("business_id", business.id);
  return s;
}

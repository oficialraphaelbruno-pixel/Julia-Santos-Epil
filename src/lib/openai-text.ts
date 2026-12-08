import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { todayKey } from "@/lib/format";

export function openAIConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

/**
 * Gera texto com a OpenAI (resposta em JSON) e registra o consumo na conta da assistente,
 * para aparecer no controle de crédito do painel.
 */
export async function generateJson<T>(opts: {
  businessId: string;
  tz: string;
  system: string;
  user: string;
  maxTokens?: number;
}): Promise<T | null> {
  if (!openAIConfigured()) return null;
  const db = createServiceClient();
  const { data: settings } = await db.from("assistant_settings").select("model").eq("business_id", opts.businessId).maybeSingle();
  const model = (settings?.model as string | undefined) ?? "gpt-4o-mini";
  const base = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
        response_format: { type: "json_object" },
        max_completion_tokens: opts.maxTokens ?? 1800,
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`[ia-texto] OpenAI respondeu ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return null;
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const prompt = Math.max(0, Math.round(data.usage?.prompt_tokens ?? 0));
    const completion = Math.max(0, Math.round(data.usage?.completion_tokens ?? 0));
    if (prompt || completion) {
      await db.rpc("record_assistant_usage", { p_business_id: opts.businessId, p_day: todayKey(opts.tz), p_prompt: prompt, p_completion: completion });
    }
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;
    return JSON.parse(content) as T;
  } catch (e) {
    console.error("[ia-texto] falha:", e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

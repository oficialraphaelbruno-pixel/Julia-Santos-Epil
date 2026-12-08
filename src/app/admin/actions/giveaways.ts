"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { formatDate, formatDateTime, localToUtcIso } from "@/lib/format";
import { formatPhone, isAnonymizedPhone } from "@/lib/phone";
import { maskedContact, maskedName, parseParticipantList, participantKey } from "@/lib/giveaway";
import { generateJson, openAIConfigured } from "@/lib/openai-text";
import type { ActionResult } from "@/lib/action";

const uuid = z.uuid();
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : "Erro." });
const ctxFor = () => assertAdmin({ owner: true, area: "sorteios" });
const path = (id: string) => `/admin/sorteios/${id}`;

const DRAW_ERRORS: Record<string, string> = {
  SEM_PARTICIPANTES: "Adicione participantes antes de sortear.",
  PARTICIPANTES_INSUFICIENTES: "Não há participantes suficientes para sortear essa quantidade.",
  SEM_PERMISSAO: "Você não tem permissão para sortear.",
  SORTEIO_NAO_ENCONTRADO: "Sorteio não encontrado.",
};

export async function createGiveawayAction(title: string): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await ctxFor();
    const t = title.trim();
    if (t.length < 3 || t.length > 120) return { ok: false, error: "Dê um nome ao sorteio (3 a 120 letras)." };
    const { data, error } = await ctx.supabase.from("giveaways").insert({ business_id: ctx.business.id, title: t }).select("id").single();
    if (error || !data) return { ok: false, error: friendlyDbError(error?.message ?? "") };
    revalidatePath("/admin/sorteios");
    return { ok: true, data: { id: data.id as string } };
  } catch (e) {
    return fail(e);
  }
}

const saveSchema = z.object({
  title: z.string().trim().min(3, "Nome muito curto.").max(120),
  prize: z.string().trim().max(300),
  how_to_join: z.string().trim().max(1500),
  rules: z.string().trim().max(8000),
  art_url: z.string().trim().max(500).regex(/^https?:\/\//).nullable(),
  draw_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  draw_time: z.string().regex(/^\d{2}:\d{2}$/).or(z.literal("")),
  winners_count: z.coerce.number().int().min(1).max(20),
  promo_text: z.string().max(3000),
  result_text: z.string().max(3000),
});
export type GiveawayInput = z.input<typeof saveSchema>;

export async function saveGiveawayAction(id: string, input: GiveawayInput): Promise<ActionResult> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success) return { ok: false, error: "Sorteio inválido." };
    const p = saveSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Dados inválidos." };
    const { draw_date, draw_time, ...rest } = p.data;
    const tz = ctx.business.timezone ?? "America/Sao_Paulo";
    const draw_at = draw_date ? localToUtcIso(draw_date, draw_time || "12:00", tz) : null;
    const { error } = await ctx.supabase
      .from("giveaways")
      .update({ ...rest, draw_at })
      .eq("id", id)
      .eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath(path(id));
    revalidatePath("/admin/sorteios");
    return { ok: true, message: "Sorteio salvo." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteGiveawayAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success) return { ok: false, error: "Sorteio inválido." };
    const { error } = await ctx.supabase.from("giveaways").delete().eq("id", id).eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/sorteios");
    return { ok: true, message: "Sorteio excluído." };
  } catch (e) {
    return fail(e);
  }
}

async function insertParticipants(
  ctx: Awaited<ReturnType<typeof ctxFor>>,
  giveawayId: string,
  rows: { name: string; contact: string; key: string; client_id?: string | null }[],
) {
  if (!rows.length) return { added: 0, skipped: 0, error: null as string | null };
  const { data: existing } = await ctx.supabase.from("giveaway_participants").select("dedupe_key").eq("giveaway_id", giveawayId);
  const known = new Set((existing ?? []).map((r) => r.dedupe_key as string));
  const fresh = rows.filter((r) => !known.has(r.key));
  if (known.size + fresh.length > 5000) return { added: 0, skipped: 0, error: "Limite de 5.000 participantes por sorteio." };
  for (let i = 0; i < fresh.length; i += 500) {
    const { error } = await ctx.supabase.from("giveaway_participants").insert(
      fresh.slice(i, i + 500).map((r) => ({
        business_id: ctx.business.id,
        giveaway_id: giveawayId,
        name: r.name,
        contact: r.contact,
        client_id: r.client_id ?? null,
        dedupe_key: r.key,
      })),
    );
    if (error) {
      return { added: i, skipped: 0, error: error.code === "42501" ? "O sorteio já foi realizado: a lista de participantes está travada." : friendlyDbError(error.message) };
    }
  }
  return { added: fresh.length, error: null, skipped: rows.length - fresh.length };
}

/** Adiciona participantes a partir de uma lista colada (uma por linha). */
export async function addParticipantsFromTextAction(id: string, text: string): Promise<ActionResult<{ added: number }>> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success) return { ok: false, error: "Sorteio inválido." };
    if (text.length > 400_000) return { ok: false, error: "Lista grande demais." };
    const parsed = parseParticipantList(text);
    if (!parsed.items.length) return { ok: false, error: "Nenhum nome encontrado. Cole uma pessoa por linha." };
    const r = await insertParticipants(ctx, id, parsed.items);
    if (r.error) return { ok: false, error: r.error };
    revalidatePath(path(id));
    const dup = parsed.duplicates + r.skipped;
    return { ok: true, data: { added: r.added }, message: `${r.added} participante(s) adicionada(s)${dup ? ` · ${dup} repetida(s) ignorada(s)` : ""}.` };
  } catch (e) {
    return fail(e);
  }
}

const importSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  onlyMarketing: z.boolean().default(false),
});

/** Importa as clientes com atendimento concluído no período. */
export async function importClientsAction(id: string, input: z.input<typeof importSchema>): Promise<ActionResult<{ added: number }>> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success) return { ok: false, error: "Sorteio inválido." };
    const p = importSchema.safeParse(input);
    if (!p.success || p.data.from > p.data.to) return { ok: false, error: "Período inválido." };
    const tz = ctx.business.timezone ?? "America/Sao_Paulo";
    const start = localToUtcIso(p.data.from, "00:00", tz);
    const end = new Date(Date.parse(localToUtcIso(p.data.to, "00:00", tz)) + 86_400_000).toISOString();
    const { data, error } = await ctx.supabase
      .from("appointments")
      .select("client:clients(id, full_name, phone, marketing_consent)")
      .eq("business_id", ctx.business.id)
      .eq("status", "completed")
      .gte("starts_at", start)
      .lt("starts_at", end)
      .limit(10000);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    const map = new Map<string, { name: string; contact: string; key: string; client_id: string }>();
    for (const row of data ?? []) {
      const c = row.client as unknown as { id: string; full_name: string; phone: string; marketing_consent: boolean } | null;
      if (!c || isAnonymizedPhone(c.phone)) continue;
      if (p.data.onlyMarketing && !c.marketing_consent) continue;
      const contact = formatPhone(c.phone);
      map.set(c.id, { name: c.full_name.slice(0, 120), contact, key: participantKey(c.full_name, c.phone), client_id: c.id });
    }
    if (!map.size) return { ok: false, error: "Nenhuma cliente com atendimento concluído nesse período." };
    const r = await insertParticipants(ctx, id, [...map.values()]);
    if (r.error) return { ok: false, error: r.error };
    revalidatePath(path(id));
    return { ok: true, data: { added: r.added }, message: `${r.added} cliente(s) adicionada(s)${r.skipped ? ` · ${r.skipped} já estava(m) na lista` : ""}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function removeParticipantAction(id: string, participantId: string): Promise<ActionResult> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success || !uuid.safeParse(participantId).success) return { ok: false, error: "Inválido." };
    const { data, error } = await ctx.supabase.from("giveaway_participants").delete().eq("id", participantId).eq("giveaway_id", id).select("id");
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    if (!data?.length) return { ok: false, error: "Depois do sorteio a lista não pode mais ser alterada." };
    revalidatePath(path(id));
    return { ok: true, message: "Participante removida." };
  } catch (e) {
    return fail(e);
  }
}

export async function clearParticipantsAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success) return { ok: false, error: "Inválido." };
    const { error } = await ctx.supabase.from("giveaway_participants").delete().eq("giveaway_id", id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath(path(id));
    return { ok: true, message: "Lista limpa." };
  } catch (e) {
    return fail(e);
  }
}

export interface DrawnWinner {
  resultId: string;
  position: number;
  name: string;
  contact: string;
  displayName: string;
  displayContact: string;
}

/** Sorteia no banco (gerador criptográfico). A animação na tela só revela o resultado já registrado. */
export async function drawAction(id: string, count: number): Promise<ActionResult<{ winners: DrawnWinner[] }>> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success) return { ok: false, error: "Sorteio inválido." };
    const n = Math.trunc(Number(count));
    if (!(n >= 1 && n <= 20)) return { ok: false, error: "Quantidade inválida." };
    const { data, error } = await ctx.supabase.rpc("draw_giveaway", { p_giveaway_id: id, p_count: n });
    if (error) {
      const key = Object.keys(DRAW_ERRORS).find((k) => error.message.includes(k));
      return { ok: false, error: key ? DRAW_ERRORS[key] : friendlyDbError(error.message) };
    }
    const winners = ((data ?? []) as { result_id: string; position: number; name: string; contact: string }[]).map((w) => ({
      resultId: w.result_id,
      position: w.position,
      name: w.name,
      contact: w.contact,
      displayName: maskedName(w.name),
      displayContact: maskedContact(w.contact),
    }));
    revalidatePath(path(id));
    revalidatePath("/admin/sorteios");
    return { ok: true, data: { winners } };
  } catch (e) {
    return fail(e);
  }
}

export async function disqualifyAction(id: string, resultId: string, reason: string): Promise<ActionResult> {
  try {
    const ctx = await ctxFor();
    if (!uuid.safeParse(id).success || !uuid.safeParse(resultId).success) return { ok: false, error: "Inválido." };
    const { error } = await ctx.supabase.rpc("disqualify_giveaway_result", { p_result_id: resultId, p_reason: reason.slice(0, 200) });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath(path(id));
    return { ok: true, message: "Ganhadora desclassificada. Agora você pode sortear uma suplente." };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------------
// Textos com a OpenAI (regulamento, divulgação, anúncio do resultado)
// ---------------------------------------------------------------------

const NO_INVENT =
  "Use SOMENTE as informações fornecidas. Nunca invente endereço, telefone, preço, datas, CNPJ, nomes ou regras que não foram dadas. " +
  "Quando faltar uma informação necessária, escreva um marcador entre colchetes para a dona preencher, por exemplo [data do sorteio] ou [prazo para retirar o prêmio]. " +
  "Escreva em português do Brasil, tom acolhedor e profissional, sem apelidos carinhosos.";

async function loadForAI(ctx: Awaited<ReturnType<typeof ctxFor>>, id: string) {
  const { data: g } = await ctx.supabase.from("giveaways").select("*").eq("id", id).eq("business_id", ctx.business.id).maybeSingle();
  if (!g) return null;
  const b = ctx.business;
  const tz = b.timezone ?? "America/Sao_Paulo";
  const { count } = await ctx.supabase.from("giveaway_participants").select("id", { count: "exact", head: true }).eq("giveaway_id", id);
  const city = [b.address_city, b.address_state].filter(Boolean).join("/");
  const facts = [
    `Studio: ${b.name}`,
    city ? `Cidade: ${city}` : null,
    b.instagram_url ? `Instagram do studio: ${b.instagram_url}` : null,
    `Nome do sorteio: ${g.title}`,
    g.prize ? `Prêmio: ${g.prize}` : "Prêmio: (não informado)",
    `Quantidade de ganhadoras: ${g.winners_count}`,
    g.draw_at ? `Data e hora do sorteio: ${formatDateTime(g.draw_at as string, tz)}` : "Data do sorteio: (não informada)",
    g.how_to_join ? `Como participar (informado pela dona): ${g.how_to_join}` : "Como participar: (não informado)",
    `Participantes cadastradas até agora: ${count ?? 0}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { g, tz, facts };
}

function needAI() {
  return openAIConfigured() ? null : ({ ok: false, error: "A chave da OpenAI não está configurada na Vercel (OPENAI_API_KEY)." } as const);
}

export async function generateRulesAction(id: string): Promise<ActionResult<{ rules: string }>> {
  try {
    const ctx = await ctxFor();
    const missing = needAI();
    if (missing) return missing;
    const info = await loadForAI(ctx, id);
    if (!info) return { ok: false, error: "Sorteio não encontrado." };
    const out = await generateJson<{ regulamento?: string }>({
      businessId: ctx.business.id,
      tz: info.tz,
      system:
        `Você redige regulamentos curtos e claros de sorteios para pequenos negócios de estética. ${NO_INVENT} ` +
        "Estruture em itens numerados: 1. Quem organiza; 2. Como participar; 3. Período de participação; 4. Prêmio; 5. Como será o sorteio " +
        "(sorteio eletrônico com gerador aleatório, ao vivo ou gravado, com registro do número de participantes e código de conferência); " +
        "6. Divulgação e contato com a ganhadora (prazo para responder, senão sorteia-se suplente); 7. Uso do prêmio (agendamento conforme disponibilidade, " +
        "intransferível e não conversível em dinheiro, salvo se a dona disser o contrário); 8. Dados pessoais (usados só para o sorteio, conforme a Política de Privacidade); " +
        "9. Disposições gerais. Responda em JSON: {\"regulamento\": \"texto\"}. Máximo de 600 palavras.",
      user: info.facts,
      maxTokens: 1600,
    });
    const rules = out?.regulamento?.trim();
    if (!rules) return { ok: false, error: "A IA não conseguiu gerar agora. Tente de novo em instantes." };
    return { ok: true, data: { rules: rules.slice(0, 8000) } };
  } catch (e) {
    return fail(e);
  }
}

export async function generatePromoAction(id: string): Promise<ActionResult<{ text: string }>> {
  try {
    const ctx = await ctxFor();
    const missing = needAI();
    if (missing) return missing;
    const info = await loadForAI(ctx, id);
    if (!info) return { ok: false, error: "Sorteio não encontrado." };
    const out = await generateJson<{ instagram?: string; whatsapp?: string }>({
      businessId: ctx.business.id,
      tz: info.tz,
      system:
        `Você escreve textos de divulgação de sorteios para Instagram e WhatsApp de um studio de depilação feminino. ${NO_INVENT} ` +
        "Instagram: legenda com gancho, prêmio, passo a passo de como participar, data do sorteio, 'regulamento completo no link/destaque' e até 6 hashtags relevantes. " +
        "WhatsApp: mensagem curta para lista de transmissão, com emojis moderados. Responda em JSON: {\"instagram\": \"...\", \"whatsapp\": \"...\"}.",
      user: info.facts,
      maxTokens: 900,
    });
    if (!out?.instagram && !out?.whatsapp) return { ok: false, error: "A IA não conseguiu gerar agora. Tente de novo em instantes." };
    const text = [out.instagram ? `📸 INSTAGRAM\n${out.instagram.trim()}` : "", out.whatsapp ? `💬 WHATSAPP\n${out.whatsapp.trim()}` : ""].filter(Boolean).join("\n\n");
    return { ok: true, data: { text: text.slice(0, 3000) } };
  } catch (e) {
    return fail(e);
  }
}

export async function generateResultTextAction(id: string): Promise<ActionResult<{ text: string }>> {
  try {
    const ctx = await ctxFor();
    const missing = needAI();
    if (missing) return missing;
    const info = await loadForAI(ctx, id);
    if (!info) return { ok: false, error: "Sorteio não encontrado." };
    const { data: results } = await ctx.supabase
      .from("giveaway_results")
      .select("position, status, participants_count, list_hash, drawn_at, participant:giveaway_participants(name, contact)")
      .eq("giveaway_id", id)
      .order("position");
    const valid = (results ?? []).filter((r) => r.status === "valida");
    if (!valid.length) return { ok: false, error: "Faça o sorteio primeiro." };
    const first = results![0];
    const winners = valid
      .map((r, i) => {
        const p = r.participant as unknown as { name: string; contact: string };
        const handle = p.contact.startsWith("@") ? ` (${p.contact})` : "";
        return `${i + 1}. ${maskedName(p.name)}${handle}`;
      })
      .join("\n");
    const out = await generateJson<{ texto?: string }>({
      businessId: ctx.business.id,
      tz: info.tz,
      system:
        `Você escreve o anúncio do resultado de um sorteio para Instagram/WhatsApp. ${NO_INVENT} ` +
        "Parabenize a(s) ganhadora(s) pelo nome exatamente como fornecido, agradeça a participação de todas, diga que a ganhadora será contatada " +
        "e informe o número de participantes e o código de conferência (apenas os 12 primeiros caracteres). Responda em JSON: {\"texto\": \"...\"}.",
      user: `${info.facts}\nData do sorteio realizado: ${formatDate(first.drawn_at as string, info.tz)}\nTotal de participantes: ${first.participants_count}\nCódigo de conferência: ${(first.list_hash as string).slice(0, 12)}\nGanhadoras:\n${winners}`,
      maxTokens: 700,
    });
    const text = out?.texto?.trim();
    if (!text) return { ok: false, error: "A IA não conseguiu gerar agora. Tente de novo em instantes." };
    return { ok: true, data: { text: text.slice(0, 3000) } };
  } catch (e) {
    return fail(e);
  }
}

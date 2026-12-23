"use server";

import { z } from "zod";
import { getPublicBusiness } from "@/lib/public-data";
import { getFaqData, openaiConfigured } from "@/lib/faq-data";
import { assistantKnowledge } from "@/lib/faq-content";
import { getPublicCouponsToday } from "@/lib/public-data";
import { getGiftSettings } from "@/lib/gift-cards";
import { buildSystemPrompt, cleanVisitorName, MEL_MAX_MESSAGE, parseMelReply, sanitizeHistory, type MelReply } from "@/lib/mel-prompt";
import { clientReferralLink } from "@/lib/public-data";
import { isAnonymizedPhone, normalizeBrazilPhone } from "@/lib/phone";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/admin";
import { formatLongDate, localToUtcIso, todayKey } from "@/lib/format";
import { SITE_URL } from "@/lib/env";
import { addDaysKey, formatDateKey, formatTime } from "@/lib/format";
import { getAvailableDaysAction, getAvailableSlotsAction } from "@/app/agendar/actions";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { formatPhone } from "@/lib/phone";
import { after } from "next/server";
import { notifyAdmins } from "@/lib/admin-notify";
import { suggestForLog } from "@/lib/faq-suggest";

const inputSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  message: z.string().trim().min(1, "Escreva sua dúvida").max(MEL_MAX_MESSAGE, "Mensagem muito longa"),
  history: z.unknown(),
  visitorName: z.string().max(60).optional().nullable(),
  newsletterOffered: z.boolean().optional().default(false),
  subscribed: z.boolean().optional().default(false),
});

export type MelResult = { ok: true; reply: MelReply } | { ok: false; error: string; reply?: MelReply };

const OOPS: MelReply = {
  answer: "Desculpe, tive uma instabilidade para responder agora. Pode tentar de novo em instantes ou, se preferir, falar com a gente pelo WhatsApp 💛",
  answered: false,
  actions: ["whatsapp"],
};

/** Remove números longos e e-mails antes de guardar a pergunta (não precisamos de dados pessoais no registro). */
function maskPersonal(text: string) {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[e-mail]")
    .replace(/(?:\d[\s.\-()]*){8,}/g, "[número]")
    .slice(0, 600);
}

async function callOpenAI(model: string, system: string, history: { role: string; content: string }[], message: string) {
  const base = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: system }, ...history, { role: "user", content: message }],
        response_format: { type: "json_object" },
        max_completion_tokens: 450,
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[mel] OpenAI respondeu ${res.status}: ${body.slice(0, 300)}`);
      return null;
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string | null } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      content: data.choices?.[0]?.message?.content ?? null,
      promptTokens: Math.max(0, Math.round(data.usage?.prompt_tokens ?? 0)),
      completionTokens: Math.max(0, Math.round(data.usage?.completion_tokens ?? 0)),
    };
  } catch (e) {
    console.error("[mel] falha ao chamar a OpenAI:", e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function askMelAction(input: z.input<typeof inputSchema>): Promise<MelResult> {
  const p = inputSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Mensagem inválida." };
  const { slug, message } = p.data;
  const history = sanitizeHistory(p.data.history);

  if (!(await checkRateLimit("mel-minuto", 8, 60)) || !(await checkRateLimit("mel", 40, 3600))) {
    return { ok: false, error: "Você mandou muitas mensagens seguidas. Respira um pouquinho e tenta de novo daqui a alguns minutos 💛" };
  }
  const business = await getPublicBusiness(slug);
  if (!business) return { ok: false, error: "Assistente indisponível no momento." };
  const data = await getFaqData(business.id);
  const assistant = data.assistant;
  if (!assistant?.enabled || !openaiConfigured()) return { ok: false, error: "Assistente indisponível no momento." };

  const db = createServiceClient();
  const tz = business.timezone;
  const dayStart = localToUtcIso(todayKey(tz), "00:00", tz);
  const { count } = await db
    .from("assistant_logs")
    .select("id", { count: "exact", head: true })
    .eq("business_id", business.id)
    .gte("created_at", dayStart);
  if ((count ?? 0) >= assistant.daily_limit) {
    return {
      ok: true,
      reply: {
        answer: `No momento não consigo continuar a conversa por aqui. Fale com a gente pelo WhatsApp que a ${business.name.split(" ")[0]} te atende com todo o cuidado 💛`,
        answered: false,
        actions: ["whatsapp"],
      },
    };
  }

  const knowledge = assistantKnowledge({
    business,
    settings: data.settings,
    services: data.services,
    faq: data.faq,
    extraInfo: assistant.extra_info,
    siteUrl: SITE_URL,
    bookingPath: `/agendar/${business.slug}`,
    referral: data.referral,
    loyalty: data.loyalty,
    couponsToday: await getPublicCouponsToday(business.id, tz),
    gift: await getGiftSettings(business.id, tz).then((g) => (g?.services.length ? { validDays: g.validDays } : null)),
  });
  const system = buildSystemPrompt({
    name: assistant.name,
    businessName: business.name,
    ownerFirstName: business.name.split(" ")[0],
    personality: assistant.personality,
    avoidTopics: assistant.avoid_topics,
    knowledge,
    today: formatLongDate(new Date(), tz),
    visitorName: cleanVisitorName(p.data.visitorName),
    referralEnabled: Boolean(data.referral),
    loyaltyEnabled: Boolean(data.loyalty),
    newsletterOffered: p.data.newsletterOffered,
    subscribed: p.data.subscribed,
  });
  const result = await callOpenAI(assistant.model, system, history, message);
  // consumo registrado mesmo se a resposta vier em formato inesperado (a OpenAI cobra igual)
  if (result && (result.promptTokens || result.completionTokens)) {
    await db.rpc("record_assistant_usage", {
      p_business_id: business.id,
      p_day: todayKey(tz),
      p_prompt: result.promptTokens,
      p_completion: result.completionTokens,
    });
  }
  const reply = parseMelReply(result?.content);
  if (!reply) return { ok: false, error: "Falha temporária.", reply: OOPS };

  const { data: logRow } = await db
    .from("assistant_logs")
    .insert({ business_id: business.id, question: maskPersonal(message), answered: reply.answered })
    .select("id")
    .single();
  // Pergunta sem resposta: a IA já prepara a sugestão de FAQ para a dona publicar com um clique.
  if (!reply.answered && logRow?.id) {
    const logId = logRow.id as number;
    after(() => suggestForLog(business.slug, logId).catch((e) => console.error("[faq-sugestao]", e instanceof Error ? e.message : e)));
  }
  return { ok: true, reply };
}

const referralSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  phone: z.string().trim().min(8, "Informe seu WhatsApp").max(30),
  email: z.string().trim().toLowerCase().pipe(z.email("Confira o e-mail")),
});

export type MelReferralResult = { ok: true; link: string; firstName: string } | { ok: false; error: string; notFound?: boolean };

/**
 * Programa de indicação pela assistente: a cliente informa o WhatsApp E o e-mail do cadastro
 * (os mesmos usados para aplicar o desconto automaticamente) e recebe o link pessoal dela.
 * A mensagem de erro é a mesma para qualquer dado que não confira (não revela quem é cliente).
 */
export async function melReferralLinkAction(input: z.input<typeof referralSchema>): Promise<MelReferralResult> {
  const p = referralSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os dados." };
  if (!(await checkRateLimit("mel-indicacao", 6, 600))) return { ok: false, error: "Muitas tentativas. Tente de novo em alguns minutos." };
  const phone = normalizeBrazilPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Confira o número de WhatsApp (com DDD)." };
  const business = await getPublicBusiness(p.data.slug);
  if (!business) return { ok: false, error: "Indisponível no momento." };
  const { data: client } = await createServiceClient()
    .from("clients")
    .select("id, full_name, email, phone, blocked_at")
    .eq("business_id", business.id)
    .eq("phone", phone)
    .maybeSingle();
  const notFound: MelReferralResult = {
    ok: false,
    notFound: true,
    error: "Não encontrei um cadastro com esse WhatsApp e esse e-mail juntos. Use os mesmos dados do seu agendamento.",
  };
  if (!client || client.blocked_at || isAnonymizedPhone(client.phone) || (client.email ?? "").trim().toLowerCase() !== p.data.email) return notFound;
  const link = await clientReferralLink(business.id, client.id, SITE_URL);
  if (!link) return { ok: false, error: "O programa de indicação não está ativo no momento." };
  return { ok: true, link, firstName: (client.full_name as string).split(" ")[0] };
}

// ---------------------------------------------------------------------
// Ajuda no agendamento: próximos horários livres de verdade
// ---------------------------------------------------------------------
export interface MelAvailability {
  serviceId: string;
  serviceName: string;
  days: { date: string; label: string; times: string[] }[];
}

export async function melAvailabilityAction(slug: string, serviceId: string): Promise<{ ok: true; data: MelAvailability } | { ok: false; error: string }> {
  if (!z.uuid().safeParse(serviceId).success || !z.string().min(1).max(60).safeParse(slug).success) return { ok: false, error: "Procedimento inválido." };
  if (!(await checkRateLimit("mel-horarios", 20, 600))) return { ok: false, error: "Muitas consultas seguidas. Tente de novo em alguns minutos." };
  const business = await getPublicBusiness(slug);
  if (!business) return { ok: false, error: "Indisponível no momento." };
  const { data: service } = await createServiceClient()
    .from("services")
    .select("id, name")
    .eq("id", serviceId)
    .eq("business_id", business.id)
    .eq("status", "active")
    .eq("show_online", true)
    .maybeSingle();
  if (!service) return { ok: false, error: "Procedimento indisponível para agendamento online." };
  const tz = business.timezone;
  const today = todayKey(tz);
  const days = (await getAvailableDaysAction(slug, serviceId, today, addDaysKey(today, 45))).sort().slice(0, 3);
  const out: MelAvailability["days"] = [];
  for (const d of days) {
    const slots = await getAvailableSlotsAction(slug, serviceId, d);
    const times = slots.map((s) => formatTime(s.start, tz)).slice(0, 6);
    if (times.length) {
      const label = formatDateKey(d, "EEEE, dd/MM");
      out.push({ date: d, label: label.charAt(0).toUpperCase() + label.slice(1), times });
    }
  }
  return { ok: true, data: { serviceId: service.id as string, serviceName: service.name as string, days: out } };
}

// ---------------------------------------------------------------------
// Follow-up: pedido para o studio chamar no WhatsApp
// ---------------------------------------------------------------------
const contactSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  name: z
    .string()
    .trim()
    .min(2, "Informe seu nome")
    .max(80)
    .regex(/^[\p{L}][\p{L} '.-]*$/u, "Use só letras no nome"),
  phone: z.string().trim().min(8, "Informe seu WhatsApp").max(30),
  service: z.string().trim().max(120).optional().nullable(),
  context: z.string().max(600).optional().nullable(),
  consent: z.literal(true, { message: "Marque a autorização para o studio te chamar" }),
});

export async function melContactAction(input: z.input<typeof contactSchema>): Promise<{ ok: true; firstName: string } | { ok: false; error: string; field?: string }> {
  const p = contactSchema.safeParse(input);
  if (!p.success) {
    const issue = p.error.issues[0];
    return { ok: false, error: issue?.message ?? "Confira os dados.", field: String(issue?.path[0] ?? "") };
  }
  const phone = normalizeBrazilPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Confira o número de WhatsApp (com DDD).", field: "phone" };
  if (!(await checkRateLimit("mel-contato", 4, 600))) return { ok: false, error: "Recebemos seus pedidos. Tente de novo em alguns minutos." };
  const business = await getPublicBusiness(p.data.slug);
  if (!business) return { ok: false, error: "Indisponível no momento." };
  const note = p.data.context ? maskPersonal(p.data.context) : null;
  const { error } = await createServiceClient().rpc("create_assistant_lead", {
    p_business_id: business.id,
    p_name: p.data.name,
    p_phone: phone,
    p_service: p.data.service ?? null,
    p_note: note,
  });
  if (error) return { ok: false, error: "Não foi possível registrar agora. Tente de novo ou fale pelo WhatsApp." };

  after(() =>
    notifyAdmins(business.id, {
      kind: "lead",
      title: "Pedido de contato pela Mel",
      body: `${p.data.name} pediu para ser chamada no WhatsApp${p.data.service ? ` · interesse: ${p.data.service}` : ""}`,
      url: "/admin/follow-up",
    }).catch(() => undefined),
  );

  // Aviso para a dona (se o e-mail estiver configurado)
  const ownerEmail = business.email;
  if (ownerEmail && emailConfig().configured) {
    const lines = [`${p.data.name} pediu pela assistente para ser chamada no WhatsApp ${formatPhone(phone)}.`];
    if (p.data.service) lines.push(`Procedimento de interesse: ${p.data.service}`);
    if (note) lines.push(`Última pergunta: “${note}”`);
    after(async () => {
      await sendEmail({
        to: ownerEmail,
        subject: `Novo pedido de contato pela assistente — ${p.data.name}`,
        html: renderEmailHtml({
          businessName: business.name,
          logoUrl: business.logo_url,
          title: "Novo pedido de contato pela assistente",
          message: lines.join("\n\n"),
          details: [
            ["Nome", p.data.name],
            ["WhatsApp", formatPhone(phone)],
            ...(p.data.service ? ([["Procedimento", p.data.service]] as [string, string][]) : []),
          ],
          ctaLabel: "Abrir o follow-up no painel",
          ctaUrl: `${SITE_URL}/admin/follow-up`,
          footer: business.name,
        }),
        text: `${lines.join("\n")}\n\nPainel: ${SITE_URL}/admin/follow-up`,
        fromName: business.name,
      }).catch(() => undefined);
    });
  }
  return { ok: true, firstName: p.data.name.split(" ")[0] };
}

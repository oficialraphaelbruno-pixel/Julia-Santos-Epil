import "server-only";
import { createHmac } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/admin";
import { emailConfig, escTemplateVar, renderEmailHtml, sendEmail, sendResendTemplate, type SendResult } from "@/lib/email";
import { addDaysKey, localToUtcIso, todayKey } from "@/lib/format";
import { formatPhone, isAnonymizedPhone } from "@/lib/phone";
import { SITE_URL } from "@/lib/env";
import { newTracking } from "@/lib/tracking";
import { derivedSecret } from "@/lib/crypto";
import { hashToken } from "@/lib/tokens";
import { whatsappLink } from "@/lib/whatsapp";
import { discountText } from "@/lib/coupon-code";
import { returnDaysFor, type ReturnService } from "@/lib/return-days";
import { parseReturnAnswers, thirdEmail, type ReturnQuizAnswers } from "@/lib/return-quiz";
import { FOLLOWUP_TEMPLATES, thirdTemplateFor, type FollowupTemplateKey, type FollowupVariables } from "@/lib/followup-templates";

/**
 * Sequência de retorno (follow-up automático), uma por atendimento concluído:
 *  1. N dias depois do atendimento: convite para agendar de novo. N é o prazo do
 *     procedimento (Serviços) ou, se ele não tiver, o padrão do Follow-up.
 *  2. X dias depois do e-mail 1, se não agendou: quiz de retorno (se a sequência com quiz estiver ligada).
 *  3. Y horas depois do e-mail 2, se não agendou: mensagem escolhida pelas respostas do quiz.
 * Só para quem autorizou receber novidades, tem e-mail, não está bloqueada e não tem
 * outro atendimento (não cancelado) depois daquele. Para quando ela agenda ou sai da lista.
 */

/** Arte dos e-mails de retorno. */
const BANNER_URL = `${SITE_URL}/email/retorno-banner.jpg`;

type Biz = { name: string; slug: string; timezone: string; logo_url: string | null; email: string | null; whatsapp_phone: string | null };
type ClientRow = { full_name: string; email: string | null; phone: string; marketing_consent: boolean; blocked_at: string | null };

/** Token do link do quiz/descadastro: derivado do id (não precisa ser guardado). */
export function followupToken(id: string) {
  const secret = derivedSecret("return-followup", process.env.FOLLOWUP_TOKEN_SECRET);
  if (!secret) throw new Error("Segredo indisponível (configure SUPABASE_SECRET_KEY).");
  return createHmac("sha256", secret).update(id).digest("base64url");
}

export const quizUrl = (token: string) => `${SITE_URL}/retorno/${token}`;
export const unsubscribeUrl = (token: string) => `${SITE_URL}/retorno/${token}/sair`;

function footer(b: Biz) {
  return `Você recebe este e-mail porque autorizou receber novidades do ${b.name}.${b.whatsapp_phone ? ` WhatsApp ${formatPhone(b.whatsapp_phone)}` : ""}`;
}

async function stopReason(db: ReturnType<typeof createServiceClient>, a: { client_id: string; starts_at: string }, c: ClientRow | null) {
  if (!c?.email || isAnonymizedPhone(c.phone)) return "sem_autorizacao" as const;
  if (c.blocked_at) return "bloqueada" as const;
  if (!c.marketing_consent) return "sem_autorizacao" as const;
  const { count } = await db
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("client_id", a.client_id)
    .gt("starts_at", a.starts_at)
    .neq("status", "cancelled");
  return count ? ("agendou" as const) : null;
}

async function logMessage(
  db: ReturnType<typeof createServiceClient>,
  row: { business_id: string; appointment_id: string; template: string; dedupe: string; to: string; trackId?: string | null },
  r: Awaited<ReturnType<typeof sendEmail>>,
) {
  await db.from("message_logs").insert({
    business_id: row.business_id,
    appointment_id: row.appointment_id,
    channel: "email",
    template: row.template,
    dedupe_key: r.ok ? row.dedupe : null,
    recipient: row.to,
    status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
    provider_message_id: r.ok ? r.id : null,
    error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
    track_id: row.trackId ?? null,
  });
}

/**
 * Envia pelo modelo do Resend (editável lá); se o modelo não existir/estiver em rascunho,
 * usa o texto padrão do sistema.
 */
async function sendFollowupEmail(
  key: FollowupTemplateKey,
  vars: FollowupVariables,
  base: { to: string; replyTo: string | null; fromName: string; unsubscribeUrl: string; dedupe: string },
  fallback: () => Promise<SendResult>,
): Promise<SendResult> {
  const text = new Set(["NOME", "EMPRESA", "SERVICO", "DIAS", "TITULO", "EXTRA", "BOTAO_TEXTO", "RODAPE"]);
  const variables = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, text.has(k) ? escTemplateVar(v) : v]));
  const r = await sendResendTemplate({
    template: FOLLOWUP_TEMPLATES[key].alias,
    variables,
    to: base.to,
    replyTo: base.replyTo,
    fromName: base.fromName,
    unsubscribeUrl: base.unsubscribeUrl,
    idempotencyKey: base.dedupe,
  });
  if (r.ok || !r.fallback) return r;
  return fallback();
}

/** Conteúdo do e-mail 1 (texto aprovado). Exportado para a prévia e os testes. */
export function firstEmailContent(first: string, service: string, days: number, b: Pick<Biz, "name">) {
  return {
    subject: `Que tal agendar seu próximo horário, ${first}? 💛`,
    title: "Que tal agendar seu próximo horário?",
    message: `Olá, ${first}! Já faz ${days} dias desde o seu último atendimento aqui no ${b.name}. Foi um prazer te receber! 💛\n\nQuando quiser voltar, é só escolher o melhor dia e horário pelo site: é rápido, não precisa criar conta e a confirmação chega por e-mail.`,
  };
}

export function secondEmailContent(first: string, service: string) {
  return {
    subject: `${first}, 1 minutinho? Como está a sua pele 💛`,
    title: "Como você está desde o último atendimento?",
    message: `Oi, ${first}! Preparamos um quiz rapidinho, com 4 perguntas, para entender como está a sua pele desde o seu último atendimento (${service}).\n\nNo final, você já vê a melhor forma de garantir o seu próximo horário.`,
  };
}

export async function sendReturnReminders(): Promise<{ email1: number; email2: number; email3: number }> {
  const out = { email1: 0, email2: 0, email3: 0 };
  if (!emailConfig().configured) return out;
  const db = createServiceClient();
  const { data: configs } = await db
    .from("assistant_settings")
    .select(
      "business_id, followup_return_days, followup_quiz_enabled, followup_second_days, followup_third_hours, business:businesses(name, slug, timezone, logo_url, email, whatsapp_phone)",
    )
    .not("followup_return_days", "is", null);

  for (const cfg of configs ?? []) {
    const fallbackDays = cfg.followup_return_days as number;
    const b = cfg.business as unknown as Biz;
    const bookBase = `${SITE_URL}/agendar/${b.slug}`;
    const { data: svcRows } = await db.from("services").select("id, return_days").eq("business_id", cfg.business_id);
    const services = (svcRows ?? []) as ReturnService[];

    // ---------- e-mail 1 ----------
    type Due = { id: string; client_id: string; starts_at: string; service_id: string | null; extras: { service_id?: string }[] | null; service_name: string; client: ClientRow | null; days: number };
    const appts: Due[] = [];
    for (const n of new Set([fallbackDays, ...services.flatMap((s) => (s.return_days ? [s.return_days] : []))])) {
      const target = addDaysKey(todayKey(b.timezone), -n);
      const { data } = await db
        .from("appointments")
        .select("id, client_id, starts_at, service_id, extras, service_name, client:clients(full_name, email, phone, marketing_consent, blocked_at)")
        .eq("business_id", cfg.business_id)
        .eq("status", "completed")
        .gte("starts_at", localToUtcIso(target, "00:00", b.timezone))
        .lt("starts_at", localToUtcIso(addDaysKey(target, 1), "00:00", b.timezone));
      for (const a of (data ?? []) as unknown as Omit<Due, "days">[]) {
        const ids = [a.service_id, ...(a.extras ?? []).map((e) => e.service_id)];
        if (returnDaysFor(ids, services, fallbackDays) === n) appts.push({ ...a, days: n });
      }
    }
    for (const a of appts) {
      const days = a.days;
      const c = a.client;
      if (await stopReason(db, a, c)) continue;
      const { count: started } = await db.from("return_followups").select("id", { count: "exact", head: true }).eq("appointment_id", a.id);
      if (started) continue;
      const { count: legacy } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", `retorno:${a.id}`).eq("status", "sent");
      if (legacy) continue;

      const id = crypto.randomUUID();
      const token = followupToken(id);
      const first = c!.full_name.split(" ")[0];
      const service = a.service_name.split(" + ")[0];
      const e = firstEmailContent(first, service, days, b);
      const vars1: FollowupVariables = {
        NOME: first, EMPRESA: b.name, SERVICO: service, DIAS: String(days), TITULO: "", EXTRA: "", BOTAO_TEXTO: "", BOTAO_LINK: bookBase,
        LINK_AGENDAR: bookBase, LINK_QUIZ: quizUrl(token), LINK_SAIR: unsubscribeUrl(token), RODAPE: footer(b),
      };
      let trackId: string | null = null;
      const tracking = newTracking();
      const r = await sendFollowupEmail("email1", vars1, { to: c!.email!, replyTo: b.email, fromName: b.name, unsubscribeUrl: unsubscribeUrl(token), dedupe: `retorno:${a.id}` }, () => ((trackId = tracking.id), sendEmail({
        to: c!.email!,
        subject: e.subject,
        html: renderEmailHtml({
          businessName: b.name,
          bannerUrl: BANNER_URL,
          logoUrl: b.logo_url,
          title: e.title,
          message: e.message,
          details: [["Último atendimento", service]],
          ctaLabel: "Agendar meu horário",
          ctaUrl: bookBase,
          footer: footer(b),
          unsubscribeUrl: unsubscribeUrl(token),
          tracking,
        }),
        text: `${e.message}\n\nAgendar: ${bookBase}\n\n${footer(b)}\nNão quer mais receber? ${unsubscribeUrl(token)}`,
        replyTo: b.email,
        fromName: b.name,
        unsubscribeUrl: unsubscribeUrl(token),
      })));
      await logMessage(db, { trackId, business_id: cfg.business_id, appointment_id: a.id, template: "retorno", dedupe: `retorno:${a.id}`, to: c!.email! }, r);
      if (r.ok) {
        await db.from("return_followups").insert({
          id,
          business_id: cfg.business_id,
          appointment_id: a.id,
          client_id: a.client_id,
          token_hash: hashToken(token),
          email1_at: new Date().toISOString(),
        });
        out.email1++;
      }
    }

    if (!cfg.followup_quiz_enabled) continue;

    // ---------- e-mails 2 e 3 ----------
    const secondBefore = new Date(Date.now() - (cfg.followup_second_days as number) * 86400000 + 3600000).toISOString();
    const thirdBefore = new Date(Date.now() - (cfg.followup_third_hours as number) * 3600000 + 3600000).toISOString();
    const { data: open } = await db
      .from("return_followups")
      .select(
        "id, appointment_id, client_id, email1_at, email2_at, email3_at, quiz, appointment:appointments(starts_at, service_id, service_name), client:clients(full_name, email, phone, marketing_consent, blocked_at)",
      )
      .eq("business_id", cfg.business_id)
      .is("stopped_reason", null)
      .is("email3_at", null)
      .not("email1_at", "is", null)
      .limit(200);

    let referralLabel: string | null = null;
    const { data: ref } = await db.from("referral_programs").select("enabled, reward_type, reward_value").eq("business_id", cfg.business_id).maybeSingle();
    if (ref?.enabled) referralLabel = discountText(ref.reward_type as string, ref.reward_value as number);

    for (const f of (open ?? []) as unknown as {
      id: string;
      appointment_id: string;
      client_id: string;
      email1_at: string;
      email2_at: string | null;
      quiz: unknown;
      appointment: { starts_at: string; service_id: string | null; service_name: string } | null;
      client: ClientRow | null;
    }[]) {
      const due2 = !f.email2_at && f.email1_at <= secondBefore;
      const due3 = !!f.email2_at && f.email2_at <= thirdBefore;
      if (!due2 && !due3) continue;
      if (!f.appointment) continue;
      const reason = await stopReason(db, { client_id: f.client_id, starts_at: f.appointment.starts_at }, f.client);
      if (reason) {
        await db.from("return_followups").update({ stopped_reason: reason }).eq("id", f.id);
        continue;
      }
      const c = f.client!;
      const token = followupToken(f.id);
      const first = c.full_name.split(" ")[0];
      const service = f.appointment.service_name.split(" + ")[0];
      const bookSame = f.appointment.service_id ? `${bookBase}?servico=${f.appointment.service_id}` : bookBase;
      const baseVars: FollowupVariables = {
        NOME: first, EMPRESA: b.name, SERVICO: service, DIAS: String(Math.round((Date.now() - Date.parse(f.appointment.starts_at)) / 86400000)), TITULO: "", EXTRA: "", BOTAO_TEXTO: "", BOTAO_LINK: bookSame,
        LINK_AGENDAR: bookSame, LINK_QUIZ: quizUrl(token), LINK_SAIR: unsubscribeUrl(token), RODAPE: footer(b),
      };
      const sendBase = { to: c.email!, replyTo: b.email, fromName: b.name, unsubscribeUrl: unsubscribeUrl(token) };

      if (due2) {
        const e = secondEmailContent(first, service);
        let trackId: string | null = null;
        const tracking = newTracking();
        const r = await sendFollowupEmail("email2", baseVars, { ...sendBase, dedupe: `retorno2:${f.appointment_id}` }, () => ((trackId = tracking.id), sendEmail({
          to: c.email!,
          subject: e.subject,
          html: renderEmailHtml({
            businessName: b.name,
            bannerUrl: BANNER_URL,
            logoUrl: b.logo_url,
            title: e.title,
            message: e.message,
            details: [["Último atendimento", service]],
            ctaLabel: "Fazer o quiz (1 minuto)",
            ctaUrl: quizUrl(token),
            secondaryLabel: "Prefiro já agendar",
            secondaryUrl: bookSame,
            footer: footer(b),
            unsubscribeUrl: unsubscribeUrl(token),
            tracking,
          }),
          text: `${e.message}\n\nFazer o quiz: ${quizUrl(token)}\nPrefiro já agendar: ${bookSame}\n\n${footer(b)}\nNão quer mais receber? ${unsubscribeUrl(token)}`,
          replyTo: b.email,
          fromName: b.name,
          unsubscribeUrl: unsubscribeUrl(token),
        })));
        await logMessage(db, { trackId, business_id: cfg.business_id, appointment_id: f.appointment_id, template: "retorno_quiz", dedupe: `retorno2:${f.appointment_id}`, to: c.email! }, r);
        if (r.ok) {
          await db.from("return_followups").update({ email2_at: new Date().toISOString() }).eq("id", f.id);
          out.email2++;
        }
        continue;
      }

      const answers: ReturnQuizAnswers | null = f.quiz ? parseReturnAnswers((f.quiz as { respostas?: unknown }).respostas) : null;
      const wa = b.whatsapp_phone ? whatsappLink(b.whatsapp_phone, `Oi, Julia! Respondi o quiz de retorno e queria falar sobre o meu próximo atendimento (${service}). 💛`) : null;
      const e = thirdEmail(first, service, answers, { referralLabel, hasWhatsapp: Boolean(wa) });
      const ctaUrl = e.cta === "whatsapp" && wa ? wa : e.cta === "agendar_mesmo" ? bookSame : e.cta === "quiz" ? quizUrl(token) : bookBase;
      const secondary = answers ? (e.cta === "whatsapp" ? { label: "Prefiro já agendar", url: bookSame } : undefined) : { label: "Responder o quiz (1 minuto)", url: quizUrl(token) };
      const t3 = thirdTemplateFor(answers, { referralLabel, service });
      const needsWa = t3.key === "duvida" || t3.key === "saude";
      const vars3: FollowupVariables = {
        ...baseVars,
        TITULO: t3.title,
        EXTRA: t3.extra,
        BOTAO_TEXTO: t3.buttonText,
        BOTAO_LINK: needsWa && wa ? wa : t3.sameService ? bookSame : bookBase,
      };
      let trackId: string | null = null;
      const tracking = newTracking();
      const fallback3 = () => ((trackId = tracking.id), sendEmail({
        to: c.email!,
        subject: e.subject,
        html: renderEmailHtml({
          businessName: b.name,
          bannerUrl: BANNER_URL,
          logoUrl: b.logo_url,
          title: e.title,
          message: e.message,
          details: [["Último atendimento", service]],
          ctaLabel: e.ctaLabel,
          ctaUrl,
          secondaryLabel: secondary?.label,
          secondaryUrl: secondary?.url,
          footer: footer(b),
          unsubscribeUrl: unsubscribeUrl(token),
          tracking,
        }),
        text: `${e.message}\n\n${e.ctaLabel}: ${ctaUrl}${secondary ? `\n${secondary.label}: ${secondary.url}` : ""}\n\n${footer(b)}\nNão quer mais receber? ${unsubscribeUrl(token)}`,
        replyTo: b.email,
        fromName: b.name,
        unsubscribeUrl: unsubscribeUrl(token),
      }));
      // Sem WhatsApp cadastrado, os modelos "dúvida" e "saúde" não fazem sentido: usa o padrão.
      const r = needsWa && !wa ? await fallback3() : await sendFollowupEmail(t3.key, vars3, { ...sendBase, dedupe: `retorno3:${f.appointment_id}` }, fallback3);
      await logMessage(db, { trackId, business_id: cfg.business_id, appointment_id: f.appointment_id, template: "retorno_final", dedupe: `retorno3:${f.appointment_id}`, to: c.email! }, r);
      if (r.ok) {
        await db.from("return_followups").update({ email3_at: new Date().toISOString() }).eq("id", f.id);
        out.email3++;
      }
    }
  }
  return out;
}

import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/env";
import { isAnonymizedPhone } from "@/lib/phone";
import { discountText } from "@/lib/coupon-code";
import { clientReferralLink, getReferralProgram, type ReferralProgram } from "@/lib/public-data";
import { optOutToken } from "@/lib/optout";
import { newTracking, type Tracking } from "@/lib/tracking";

/**
 * Campanha "indique uma amiga": cada cliente que já agendou e autorizou novidades
 * recebe o próprio link. Só sai quando alguém clica no botão do painel, e no máximo
 * uma vez por mês para cada cliente.
 */
type Biz = { id: string; name: string; logo_url: string | null; email: string | null };
type Target = { id: string; full_name: string; email: string };

const TEMPLATE = "indicacao_campanha";
const dedupeKey = (clientId: string) => `indicacao:${clientId}:${new Date().toISOString().slice(0, 7)}`;

/** Quem ainda vai receber neste mês. */
export async function referralCampaignTargets(businessId: string): Promise<Target[]> {
  const db = createServiceClient();
  const [{ data: clients }, { data: appts }, { data: sent }] = await Promise.all([
    db.from("clients").select("id, full_name, email, phone").eq("business_id", businessId).eq("marketing_consent", true).is("blocked_at", null).not("email", "is", null).limit(5000),
    db.from("appointments").select("client_id").eq("business_id", businessId).neq("status", "cancelled").limit(50000),
    db.from("message_logs").select("dedupe_key").eq("business_id", businessId).eq("template", TEMPLATE).eq("status", "sent").limit(20000),
  ]);
  const booked = new Set((appts ?? []).map((a) => a.client_id as string));
  const done = new Set((sent ?? []).map((m) => m.dedupe_key as string));
  return ((clients ?? []) as (Target & { phone: string })[]).filter((c) => booked.has(c.id) && !isAnonymizedPhone(c.phone) && !done.has(dedupeKey(c.id)));
}

function content(first: string, program: ReferralProgram, link: string) {
  const friend = program.friend_value ? `Ela ganha ${discountText(program.friend_type, program.friend_value)} no primeiro horário. ` : "";
  const validity = program.reward_valid_days ? ` (válido por ${program.reward_valid_days} dias)` : "";
  return {
    subject: `${first}, indique uma amiga e ganhe desconto 💛`,
    title: "Este link é só seu",
    message: `Oi, ${first}! Envie o seu link pessoal para uma amiga que ainda não é cliente.\n\n${friend}Depois que ela for atendida, você ganha ${discountText(program.reward_type, program.reward_value)} no seu próximo horário${validity}. O desconto entra sozinho quando você agendar pelo site com o mesmo WhatsApp e e-mail do seu cadastro.\n\nPerdeu o link? No site, chame a Mel, toque em "Programa de indicação" e informe seu WhatsApp e e-mail.`,
    share: `https://wa.me/?text=${encodeURIComponent(`Amiga, agenda pelo meu link! ✨ ${link}`)}`,
  };
}

async function deliver(business: Biz, program: ReferralProgram, to: string, first: string, link: string, optOut: string | undefined, subjectPrefix = "", tracking?: Tracking) {
  const e = content(first, program, link);
  return sendEmail({
    to,
    subject: subjectPrefix + e.subject,
    html: renderEmailHtml({
      businessName: business.name,
      logoUrl: business.logo_url,
      bannerUrl: `${SITE_URL}/email/indicacao-banner.jpg`,
      bannerAlt: `${business.name}: indique uma amiga, as duas ganham`,
      title: e.title,
      message: e.message,
      details: [["Seu link", link]],
      ctaLabel: "Enviar para uma amiga no WhatsApp",
      ctaUrl: e.share,
      footer: `Você recebe este e-mail porque autorizou receber novidades do ${business.name}.`,
      unsubscribeUrl: optOut,
      tracking,
    }),
    text: `${e.message}\n\nSeu link: ${link}${optOut ? `\n\nNão quer mais receber? ${optOut}` : ""}`,
    replyTo: business.email,
    fromName: business.name,
    unsubscribeUrl: optOut,
  });
}

/** Teste para a própria pessoa do painel, com um link de exemplo. */
export async function sendReferralTest(business: Biz, to: string) {
  const program = await getReferralProgram(business.id);
  if (!program?.enabled) return { ok: false as const, error: "Ligue o programa de indicação primeiro." };
  if (!emailConfig().configured) return { ok: false as const, error: "O envio de e-mail não está configurado." };
  const r = await deliver(business, program, to, "Maria", `${SITE_URL}/indicacao/exemplo`, undefined, "[TESTE] ");
  return r.ok ? { ok: true as const } : { ok: false as const, error: "Não foi possível enviar o teste." };
}

export async function sendReferralCampaign(business: Biz) {
  const program = await getReferralProgram(business.id);
  if (!program?.enabled) return { ok: false as const, error: "Ligue o programa de indicação primeiro." };
  if (!emailConfig().configured) return { ok: false as const, error: "O envio de e-mail não está configurado." };
  const db = createServiceClient();
  let sent = 0;
  let failed = 0;
  for (const c of await referralCampaignTargets(business.id)) {
    const link = await clientReferralLink(business.id, c.id, SITE_URL);
    if (!link) continue;
    const tracking = newTracking();
    const r = await deliver(business, program, c.email, c.full_name.split(" ")[0], link, `${SITE_URL}/novidades/sair/${optOutToken(c.id)}`, "", tracking);
    await db.from("message_logs").insert({
      business_id: business.id,
      channel: "email",
      template: TEMPLATE,
      dedupe_key: r.ok ? dedupeKey(c.id) : null,
      recipient: c.email,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
      track_id: tracking.id,
    });
    if (r.ok) sent++;
    else failed++;
    await new Promise((r) => setTimeout(r, 600)); // limite de envios por segundo do Resend
  }
  return { ok: true as const, sent, failed };
}

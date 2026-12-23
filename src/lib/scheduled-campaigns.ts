import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/env";
import { isAnonymizedPhone } from "@/lib/phone";
import { formatDateKey, todayKey } from "@/lib/format";
import { optOutToken } from "@/lib/optout";
import { dueCampaigns, type CampaignKey } from "@/lib/campaign-calendar";
import { sendReferralCampaign } from "@/lib/referral-campaign";
import { sendBirthdayCampaign } from "@/lib/birthday-campaign";
import { newTracking } from "@/lib/tracking";

type Biz = { id: string; name: string; slug: string; logo_url: string | null; email: string | null; timezone: string };
type Content = { subject: string; title: string; message: string; banner: string; alt: string; cta: string; url: string };

/** Conteúdo com as regras atuais do painel; null se o recurso estiver desligado. */
async function campaignContent(db: ReturnType<typeof createServiceClient>, key: Exclude<CampaignKey, "indicacao">, b: Biz): Promise<Content | null> {
  if (key === "fidelidade") {
    const { data: p } = await db.from("loyalty_programs").select("enabled, visits_required, reward_service_id, reward_valid_days, start_date").eq("business_id", b.id).maybeSingle();
    if (!p?.enabled || !p.reward_service_id) return null;
    const { data: s } = await db.from("services").select("name").eq("id", p.reward_service_id).maybeSingle();
    if (!s) return null;
    return {
      subject: "Novidade: chegou o nosso cartão fidelidade 💛",
      title: "Tá sabendo da novidade?",
      message: `O cartão fidelidade do ${b.name} começou!\n\nA cada ${p.visits_required} atendimentos${p.start_date ? `, contados a partir de ${formatDateKey(p.start_date as string)}` : ""}, o ${(p.visits_required as number) + 1}º tem ${s.name} de presente.${p.reward_valid_days ? ` O presente vale por ${p.reward_valid_days} dias.` : ""}\n\nÉ automático: não precisa de cartãozinho de papel. Veja como funciona e acompanhe o seu pelo link.`,
      banner: "fidelidade-banner.jpg",
      alt: `${b.name}: o cartão fidelidade começou`,
      cta: "Ver o cartão fidelidade",
      url: `${SITE_URL}/fidelidade`,
    };
  }
  const { data: g } = await db.from("gift_card_settings").select("enabled, service_ids").eq("business_id", b.id).maybeSingle();
  if (!g?.enabled || !(g.service_ids as string[]).length) return null;
  return {
    subject: "Presenteie com um momento de cuidado 🎁",
    title: "Já conhece o vale-presente?",
    message: `Agora dá para presentear com procedimentos do ${b.name}.\n\nVocê escolhe um ou mais (até 8 horas no total), paga pelo site e o vale chega por e-mail assim que o pagamento é confirmado. Quem ganha agenda pelo site com o código, dentro da validade.`,
    banner: "vale-banner.jpg",
    alt: `${b.name}: vale-presente digital`,
    cta: "Escolher o presente",
    url: `${SITE_URL}/vale-presente`,
  };
}

/** Chamado pelo disparo diário. Vai para quem autorizou receber novidades. */
export async function sendScheduledCampaigns() {
  let sent = 0;
  if (!emailConfig().configured) return sent;
  const db = createServiceClient();
  const { data: businesses } = await db.from("businesses").select("id, name, slug, logo_url, email, timezone");
  for (const b of (businesses ?? []) as Biz[]) {
    // Fora da Vercel dá para simular o dia nos testes.
    const today = (!process.env.VERCEL && process.env.CAMPAIGNS_TODAY) || todayKey(b.timezone);
    sent += await sendBirthdayCampaign(b, today);
    for (const key of dueCampaigns(today)) {
      // Indicação tem link por cliente e o mesmo controle do botão do painel (uma vez por mês).
      if (key === "indicacao") {
        const r = await sendReferralCampaign(b);
        if (r.ok) sent += r.sent;
        continue;
      }
      const c = await campaignContent(db, key, b);
      if (!c) continue;
      const template = `campanha_${key}`;
      const [{ data: clients }, { data: done }] = await Promise.all([
        db.from("clients").select("id, email, phone").eq("business_id", b.id).eq("marketing_consent", true).is("blocked_at", null).not("email", "is", null).limit(5000),
        db.from("message_logs").select("dedupe_key").eq("business_id", b.id).eq("template", template).eq("status", "sent").limit(10000),
      ]);
      const already = new Set((done ?? []).map((m) => m.dedupe_key as string));
      for (const client of (clients ?? []) as { id: string; email: string; phone: string }[]) {
        const dedupe = `campanha:${key}:${client.id}`;
        if (already.has(dedupe) || isAnonymizedPhone(client.phone)) continue;
        const optOut = `${SITE_URL}/novidades/sair/${optOutToken(client.id)}`;
        const tracking = newTracking();
        const r = await sendEmail({
          to: client.email,
          subject: c.subject,
          html: renderEmailHtml({
            businessName: b.name,
            logoUrl: b.logo_url,
            bannerUrl: `${SITE_URL}/email/${c.banner}`,
            bannerAlt: c.alt,
            title: c.title,
            message: c.message,
            details: [],
            ctaLabel: c.cta,
            ctaUrl: c.url,
            footer: `Você recebe este e-mail porque autorizou receber novidades do ${b.name}.`,
            unsubscribeUrl: optOut,
            tracking,
          }),
          text: `${c.message}\n\n${c.cta}: ${c.url}\n\nNão quer mais receber? ${optOut}`,
          replyTo: b.email,
          fromName: b.name,
          unsubscribeUrl: optOut,
        });
        await db.from("message_logs").insert({
          business_id: b.id,
          channel: "email",
          template,
          dedupe_key: r.ok ? dedupe : null,
          recipient: client.email,
          status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
          provider_message_id: r.ok ? r.id : null,
          error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
          track_id: tracking.id,
        });
        if (r.ok) sent++;
        await new Promise((r) => setTimeout(r, 600)); // limite de envios por segundo do Resend
      }
    }
  }
  return sent;
}

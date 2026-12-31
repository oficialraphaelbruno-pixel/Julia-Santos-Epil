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
import { offerDue, offerSentence, SEASONAL_OFFERS, type OfferCode, type SeasonalCoupon } from "@/lib/seasonal-content";
import { newTracking } from "@/lib/tracking";
import { INVITE_CLIENT_IDS, INVITE_DATE, INVITE_TEMPLATE, inviteMessage } from "@/lib/invite-campaign";
import { greetingName, YEAR_END_DATE, YEAR_END_TEMPLATE, yearEndMessage } from "@/lib/year-end-campaign";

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

/** Envia para quem autorizou receber novidades, uma vez por cliente. */
async function sendToSubscribers(db: ReturnType<typeof createServiceClient>, b: Biz, c: Content, template: string, dedupeBase: string) {
  let sent = 0;
    const [{ data: clients }, { data: done }] = await Promise.all([
      db.from("clients").select("id, email, phone").eq("business_id", b.id).eq("marketing_consent", true).is("blocked_at", null).not("email", "is", null).limit(5000),
      db.from("message_logs").select("dedupe_key").eq("business_id", b.id).eq("template", template).eq("status", "sent").limit(10000),
    ]);
    const already = new Set((done ?? []).map((m) => m.dedupe_key as string));
    for (const client of (clients ?? []) as { id: string; email: string; phone: string }[]) {
      const dedupe = `${dedupeBase}:${client.id}`;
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
  return sent;
}

/** Anúncio dos cupons das datas do ano: valores e prazos lidos do painel na hora do envio. */
async function sendSeasonalOffers(db: ReturnType<typeof createServiceClient>, b: Biz, today: string) {
  let sent = 0;
  const { data } = await db
    .from("coupons")
    .select("code, discount_type, discount_value, combo_discount_value, bonus_condition, bonus_discount_value, bonus_min_services, valid_from, valid_until, once_per_client, service_ids")
    .eq("business_id", b.id)
    .eq("active", true)
    .eq("is_public", true);
  for (const coupon of (data ?? []) as SeasonalCoupon[]) {
    if (!offerDue(coupon, today)) continue;
    let names: string[] = [];
    if (coupon.service_ids?.length) {
      const { data: services } = await db.from("services").select("name").in("id", coupon.service_ids);
      names = (services ?? []).map((s) => s.name as string);
    }
    const code = coupon.code as OfferCode;
    const o = SEASONAL_OFFERS[code];
    sent += await sendToSubscribers(
      db,
      b,
      {
        subject: o.subject,
        title: o.title,
        message: `${o.intro}\n\n${offerSentence(coupon, names)}\n\nTe espero! 💛\nJulia Santos`,
        banner: `ofertas/${code.toLowerCase()}.jpg`,
        alt: `${b.name}: ${o.name}`,
        cta: "Agendar com o cupom",
        url: `${SITE_URL}/agendar/${b.slug}?cupom=${code}`,
      },
      `campanha_oferta_${code}`,
      `campanha:oferta:${code}:${coupon.valid_from}`,
    );
  }
  return sent;
}

/** Agradecimento de 31/12/2026 para quem autorizou receber novidades, uma vez por cliente. */
async function sendYearEndThanks(db: ReturnType<typeof createServiceClient>, b: Biz, today: string) {
  if (today !== YEAR_END_DATE) return 0;
  const [{ data: clients }, { data: done }] = await Promise.all([
    db.from("clients").select("id, full_name, email, phone").eq("business_id", b.id).eq("marketing_consent", true).is("blocked_at", null).not("email", "is", null).limit(5000),
    db.from("message_logs").select("dedupe_key").eq("business_id", b.id).eq("template", YEAR_END_TEMPLATE).eq("status", "sent").limit(10000),
  ]);
  const already = new Set((done ?? []).map((m) => m.dedupe_key as string));
  let sent = 0;
  for (const client of (clients ?? []) as { id: string; full_name: string; email: string; phone: string }[]) {
    const dedupe = `campanha:fim-de-ano:2026:${client.id}`;
    if (already.has(dedupe) || isAnonymizedPhone(client.phone)) continue;
    const c = yearEndMessage(greetingName(client.full_name));
    const url = `${SITE_URL}/agendar/${b.slug}`;
    const tracking = newTracking();
    const r = await sendEmail({
      to: client.email,
      subject: c.subject,
      html: renderEmailHtml({
        businessName: b.name,
        logoUrl: b.logo_url,
        bannerUrl: `${SITE_URL}/email/fim-de-ano.jpg`,
        bannerAlt: `${b.name}: obrigada por 2026`,
        title: c.title,
        message: c.message,
        details: [],
        ctaLabel: c.cta,
        ctaUrl: url,
        tracking,
      }),
      text: `${c.title}\n\n${c.message}\n\n${c.cta}: ${url}`,
      replyTo: b.email,
      fromName: b.name,
    });
    await db.from("message_logs").insert({
      business_id: b.id,
      channel: "email",
      template: YEAR_END_TEMPLATE,
      dedupe_key: r.ok ? dedupe : null,
      recipient: client.email,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
      track_id: tracking.id,
    });
    if (r.ok) sent++;
    await new Promise((r) => setTimeout(r, 600));
  }
  return sent;
}

/** Convite de 02/01/2027 para as clientes listadas, uma vez por cliente. */
async function sendInvite2027(db: ReturnType<typeof createServiceClient>, b: Biz, today: string) {
  if (today !== INVITE_DATE) return 0;
  const [{ data: clients }, { data: done }] = await Promise.all([
    db.from("clients").select("id, full_name, email, phone").eq("business_id", b.id).in("id", INVITE_CLIENT_IDS).eq("marketing_consent", false).is("blocked_at", null).not("email", "is", null),
    db.from("message_logs").select("dedupe_key").eq("business_id", b.id).eq("template", INVITE_TEMPLATE).eq("status", "sent"),
  ]);
  const already = new Set((done ?? []).map((m) => m.dedupe_key as string));
  let sent = 0;
  for (const client of (clients ?? []) as { id: string; full_name: string; email: string; phone: string }[]) {
    const dedupe = `campanha:convite:2027:${client.id}`;
    if (already.has(dedupe) || isAnonymizedPhone(client.phone)) continue;
    const c = inviteMessage(greetingName(client.full_name));
    const join = `${SITE_URL}/novidades/entrar/${optOutToken(client.id)}`;
    const book = `${SITE_URL}/agendar/${b.slug}`;
    const tracking = newTracking();
    const r = await sendEmail({
      to: client.email,
      subject: c.subject,
      html: renderEmailHtml({
        businessName: b.name,
        logoUrl: b.logo_url,
        bannerUrl: `${SITE_URL}/email/agenda-2027.jpg`,
        bannerAlt: `${b.name}: agenda 2027 aberta`,
        title: c.title,
        message: c.message,
        details: [],
        ctaLabel: c.cta,
        ctaUrl: join,
        secondaryLabel: c.secondary,
        secondaryUrl: book,
        tracking,
      }),
      text: `${c.title}\n\n${c.message}\n\n${c.cta}: ${join}\n${c.secondary}: ${book}`,
      replyTo: b.email,
      fromName: b.name,
    });
    await db.from("message_logs").insert({
      business_id: b.id,
      channel: "email",
      template: INVITE_TEMPLATE,
      dedupe_key: r.ok ? dedupe : null,
      recipient: client.email,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
      track_id: tracking.id,
    });
    if (r.ok) sent++;
    await new Promise((r) => setTimeout(r, 600));
  }
  return sent;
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
      sent += await sendToSubscribers(db, b, c, `campanha_${key}`, `campanha:${key}`);
    }
    sent += await sendSeasonalOffers(db, b, today);
    sent += await sendYearEndThanks(db, b, today);
    sent += await sendInvite2027(db, b, today);
  }
  return sent;
}

import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { clientReferralLink, getReferralProgram } from "@/lib/public-data";
import { discountText } from "@/lib/coupon-code";
import { formatPhone } from "@/lib/phone";
import { todayKey } from "@/lib/format";
import { SITE_URL } from "@/lib/env";
import { welcomeMessage, welcomeSubject } from "@/lib/welcome-content";

/** Boas-vindas no primeiro agendamento: uma única vez por cliente. */
export async function sendWelcomeIfFirst(appointmentId: string) {
  if (!emailConfig().configured) return false;
  const db = createServiceClient();
  const { data } = await db
    .from("appointments")
    .select("id, business_id, client_id, status, client:clients(full_name, email), business:businesses(name, logo_url, whatsapp_phone, email, timezone)")
    .eq("id", appointmentId)
    .maybeSingle();
  if (!data || data.status === "cancelled") return false;
  const client = data.client as unknown as { full_name: string; email: string | null } | null;
  const business = data.business as unknown as { name: string; logo_url: string | null; whatsapp_phone: string | null; email: string | null; timezone: string };
  if (!client?.email) return false;
  const { data: settings } = await db.from("notification_settings").select("email_enabled").eq("business_id", data.business_id).maybeSingle();
  if (!settings?.email_enabled) return false;
  const { count: others } = await db
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("client_id", data.client_id)
    .neq("id", data.id)
    .neq("status", "cancelled");
  if (others) return false;
  const dedupe = `welcome:${data.client_id}`;
  const { count: sentBefore } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", dedupe).eq("status", "sent");
  if (sentBefore) return false;

  const [program, { data: loyalty }, referralUrl] = await Promise.all([
    getReferralProgram(data.business_id),
    db.from("loyalty_programs").select("enabled, visits_required, reward_valid_days, start_date, reward:services(name)").eq("business_id", data.business_id).maybeSingle(),
    clientReferralLink(data.business_id, data.client_id, SITE_URL),
  ]);
  const rewardName = (loyalty?.reward as unknown as { name: string } | null)?.name;
  const firstName = client.full_name.trim().split(/\s+/)[0];
  const message = welcomeMessage({
    firstName,
    referral:
      program?.enabled && referralUrl
        ? { friend: program.friend_value > 0 ? discountText(program.friend_type, program.friend_value) : null, reward: discountText(program.reward_type, program.reward_value), validDays: program.reward_valid_days }
        : null,
    loyalty: loyalty?.enabled && rewardName ? { visits: loyalty.visits_required, rewardName, validDays: loyalty.reward_valid_days, startDate: loyalty.start_date } : null,
    whatsapp: business.whatsapp_phone ? formatPhone(business.whatsapp_phone) : null,
    today: todayKey(business.timezone),
  });
  const subject = welcomeSubject(firstName);
  const r = await sendEmail({
    to: client.email,
    subject,
    html: renderEmailHtml({
      businessName: business.name,
      logoUrl: business.logo_url,
      title: subject,
      message,
      details: [],
      ctaLabel: referralUrl ? "Indicar uma amiga" : "Falar com a Mel no site",
      ctaUrl: referralUrl ?? SITE_URL,
      ...(referralUrl ? { secondaryLabel: "Tirar uma dúvida com a Mel no site", secondaryUrl: SITE_URL } : {}),
      footer: business.whatsapp_phone ? `${business.name} · WhatsApp ${formatPhone(business.whatsapp_phone)}` : business.name,
    }),
    text: `${message}\n\n${referralUrl ? `Seu link de indicação: ${referralUrl}\n` : ""}${SITE_URL}`,
    replyTo: business.email,
    fromName: business.name,
  });
  await db.from("message_logs").insert({
    business_id: data.business_id,
    appointment_id: data.id,
    channel: "email",
    template: "boas_vindas",
    dedupe_key: r.ok ? dedupe : null,
    recipient: client.email,
    status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
    provider_message_id: r.ok ? r.id : null,
    error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
  });
  return r.ok;
}

/**
 * Repasse da rotina diária: primeiro agendamento dos últimos 3 dias que ainda não recebeu as
 * boas-vindas (falha no envio, por exemplo). Começa em 28/12/2026, quando o e-mail foi criado.
 */
export async function sendPendingWelcomes() {
  const since = Math.max(Date.now() - 3 * 864e5, Date.parse("2026-12-28T00:00:00-03:00"));
  const { data } = await createServiceClient()
    .from("appointments")
    .select("id")
    .gte("created_at", new Date(since).toISOString())
    .neq("status", "cancelled")
    .order("created_at")
    .limit(50);
  let sent = 0;
  for (const a of data ?? []) if (await sendWelcomeIfFirst(a.id as string)) sent++;
  return sent;
}

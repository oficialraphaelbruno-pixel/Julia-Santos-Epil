import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { renderEmailHtml, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/env";
import { isAnonymizedPhone } from "@/lib/phone";
import { formatDateKey, localToUtcIso } from "@/lib/format";
import { discountText } from "@/lib/coupon-code";
import { optOutToken } from "@/lib/optout";
import { newTracking } from "@/lib/tracking";
import { addDays, birthdayWeek, dueBirthdaySteps, BIRTHDAY_CAMPAIGN, type BirthdayStep } from "@/lib/birthday-plan";

type Biz = { id: string; name: string; slug: string; logo_url: string | null; email: string | null; timezone: string };
const CODE = "ANIVERSARIO";

export function birthdayContent(step: BirthdayStep, first: string, business: string, discount: string, monday: string, sunday: string) {
  const week = `de ${formatDateKey(monday)} a ${formatDateKey(sunday)}`;
  const how = `Use o cupom ${CODE} no agendamento pelo site: vale para atendimentos ${week}, a semana do seu aniversário.`;
  if (step === "mes")
    return {
      subject: `${first}, é o mês do seu aniversário 🎉`,
      title: "Seu mês chegou!",
      message: `Oi, ${first}! É o mês do seu aniversário e o ${business} separou um presente: ${discount}.\n\n${how}\n\nJá dá para reservar o seu horário.`,
    };
  if (step === "semana")
    return {
      subject: `${first}, chegou a sua semana 🎂`,
      title: "É a semana do seu aniversário",
      message: `Oi, ${first}! A sua semana chegou, e o seu presente (${discount}) está esperando.\n\n${how}\n\nQue tal se presentear com um momento de cuidado?`,
    };
  return {
    subject: `${first}, seu presente vale só até domingo 💛`,
    title: "Ainda dá tempo",
    message: `Oi, ${first}! Passando para lembrar: o seu presente de aniversário (${discount}) termina no domingo.\n\n${how}`,
  };
}

/** Chamado pelo disparo diário. Quem já tem horário na semana não recebe os lembretes. */
export async function sendBirthdayCampaign(b: Biz, today: string) {
  let sent = 0;
  const db = createServiceClient();
  const { data: coupon } = await db.from("coupons").select("discount_type, discount_value, active").eq("business_id", b.id).eq("code", CODE).maybeSingle();
  if (!coupon?.active) return sent;
  const discount = discountText(coupon.discount_type, coupon.discount_value);
  const { data: clients } = await db
    .from("clients")
    .select("id, full_name, email, phone, birthday")
    .eq("business_id", b.id)
    .eq("marketing_consent", true)
    .is("blocked_at", null)
    .not("email", "is", null)
    .not("birthday", "is", null)
    .limit(5000);
  for (const c of (clients ?? []) as { id: string; full_name: string; email: string; phone: string; birthday: string }[]) {
    if (isAnonymizedPhone(c.phone)) continue;
    for (const step of dueBirthdaySteps(c.birthday, today)) {
      const dedupe = `aniversario:${step}:${BIRTHDAY_CAMPAIGN.year}:${c.id}`;
      const { count: already } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", dedupe).eq("status", "sent");
      if (already) continue;
      const { monday, sunday } = birthdayWeek(c.birthday);
      if (step !== "mes") {
        const { count: booked } = await db
          .from("appointments")
          .select("id", { count: "exact", head: true })
          .eq("client_id", c.id)
          .neq("status", "cancelled")
          .gte("starts_at", localToUtcIso(monday, "00:00", b.timezone))
          .lt("starts_at", localToUtcIso(addDays(sunday, 1), "00:00", b.timezone));
        if (booked) continue;
      }
      const e = birthdayContent(step, c.full_name.split(" ")[0], b.name, discount, monday, sunday);
      const optOut = `${SITE_URL}/novidades/sair/${optOutToken(c.id)}`;
      const url = `${SITE_URL}/agendar/${b.slug}?cupom=${CODE}`;
      const tracking = newTracking();
      const r = await sendEmail({
        to: c.email,
        subject: e.subject,
        html: renderEmailHtml({
          businessName: b.name,
          logoUrl: b.logo_url,
          bannerUrl: `${SITE_URL}/email/aniversario-banner.jpg`,
          bannerAlt: `${b.name}: feliz aniversário`,
          title: e.title,
          message: e.message,
          details: [["Cupom", CODE]],
          ctaLabel: "Agendar com o meu presente",
          ctaUrl: url,
          footer: `Você recebe este e-mail porque autorizou receber novidades do ${b.name}.`,
          unsubscribeUrl: optOut,
          tracking,
        }),
        text: `${e.message}\n\nAgendar: ${url}\n\nNão quer mais receber? ${optOut}`,
        replyTo: b.email,
        fromName: b.name,
        unsubscribeUrl: optOut,
      });
      await db.from("message_logs").insert({
        business_id: b.id,
        channel: "email",
        template: `aniversario_${step}`,
        dedupe_key: r.ok ? dedupe : null,
        recipient: c.email,
        status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
        provider_message_id: r.ok ? r.id : null,
        error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
        track_id: tracking.id,
      });
      if (r.ok) sent++;
      await new Promise((res) => setTimeout(res, 600)); // limite de envios por segundo do Resend
    }
  }
  return sent;
}

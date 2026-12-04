import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { addDaysKey, localToUtcIso, todayKey } from "@/lib/format";
import { formatPhone, isAnonymizedPhone } from "@/lib/phone";
import { SITE_URL } from "@/lib/env";

/**
 * Lembrete de retorno (follow-up automático): N dias depois do último atendimento concluído,
 * convida a cliente para agendar de novo. Só para quem autorizou receber novidades, tem e-mail,
 * não está bloqueada e não tem outro atendimento depois daquele. Uma vez por atendimento.
 */
export async function sendReturnReminders(): Promise<number> {
  if (!emailConfig().configured) return 0;
  const db = createServiceClient();
  const { data: configs } = await db
    .from("assistant_settings")
    .select("business_id, followup_return_days, business:businesses(name, slug, timezone, logo_url, email, whatsapp_phone)")
    .not("followup_return_days", "is", null);
  let sent = 0;
  for (const cfg of configs ?? []) {
    const days = cfg.followup_return_days as number;
    const b = cfg.business as unknown as { name: string; slug: string; timezone: string; logo_url: string | null; email: string | null; whatsapp_phone: string | null };
    const target = addDaysKey(todayKey(b.timezone), -days);
    const { data: appts } = await db
      .from("appointments")
      .select("id, client_id, starts_at, service_name, client:clients(full_name, email, phone, marketing_consent, blocked_at)")
      .eq("business_id", cfg.business_id)
      .eq("status", "completed")
      .gte("starts_at", localToUtcIso(target, "00:00", b.timezone))
      .lt("starts_at", localToUtcIso(addDaysKey(target, 1), "00:00", b.timezone));
    for (const a of (appts ?? []) as unknown as {
      id: string;
      client_id: string;
      starts_at: string;
      service_name: string;
      client: { full_name: string; email: string | null; phone: string; marketing_consent: boolean; blocked_at: string | null } | null;
    }[]) {
      const c = a.client;
      if (!c?.email || !c.marketing_consent || c.blocked_at || isAnonymizedPhone(c.phone)) continue;
      const { count: later } = await db
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("client_id", a.client_id)
        .gt("starts_at", a.starts_at)
        .neq("status", "cancelled");
      if (later) continue;
      const dedupe = `retorno:${a.id}`;
      const { count: already } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", dedupe).eq("status", "sent");
      if (already) continue;

      const first = c.full_name.split(" ")[0];
      const service = a.service_name.split(" + ")[0];
      const bookUrl = `${SITE_URL}/agendar/${b.slug}`;
      const message = `Olá, ${first}! Já faz ${days} dias desde o seu último atendimento (${service}) aqui no ${b.name}.\n\nQuando quiser, é só escolher o melhor dia e horário pelo site. Vai ser um prazer te receber de novo 💛`;
      const footerContact = b.whatsapp_phone ? ` ou fale com a gente no WhatsApp ${formatPhone(b.whatsapp_phone)}` : "";
      const r = await sendEmail({
        to: c.email,
        subject: `Que tal agendar seu próximo horário, ${first}? — ${b.name}`,
        html: renderEmailHtml({
          businessName: b.name,
          logoUrl: b.logo_url,
          title: "Que tal agendar seu próximo horário?",
          message,
          details: [["Último atendimento", service]],
          ctaLabel: "Agendar meu horário",
          ctaUrl: bookUrl,
          footer: `Não quer mais receber estes lembretes? Responda este e-mail${footerContact}.`,
        }),
        text: `${message}\n\nAgendar: ${bookUrl}\n\nNão quer mais receber estes lembretes? Responda este e-mail${footerContact}.`,
        replyTo: b.email,
        fromName: b.name,
      });
      await db.from("message_logs").insert({
        business_id: cfg.business_id,
        appointment_id: a.id,
        channel: "email",
        template: "retorno",
        dedupe_key: r.ok ? dedupe : null,
        recipient: c.email,
        status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
        provider_message_id: r.ok ? r.id : null,
        error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
      });
      if (r.ok) sent++;
    }
  }
  return sent;
}

import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { SITE_URL } from "@/lib/env";
import { notifyAppointmentEvent } from "@/lib/admin-notify";
import { notifyWaitlistForAppointment } from "@/lib/waitlist";

/**
 * Sinal não pago no prazo: cancela o agendamento (libera o horário), avisa a cliente
 * por e-mail e a equipe no painel. Roda quando alguém abre a agenda do site, o painel
 * ou na rotina diária — não depende de agendador de hora em hora.
 */
let lastRun = 0;

/** Cancela os vencidos e devolve os ids (rápido; os avisos vão em notifyExpired). */
export async function expireOverdueDeposits(force = false): Promise<string[]> {
  const now = Date.now();
  if (!force && now - lastRun < 30_000) return [];
  lastRun = now;
  const { data, error } = await createServiceClient().rpc("expire_overdue_deposits", { p_business_id: null });
  if (error) {
    console.error("[sinal-vencido]", error.message);
    return [];
  }
  return ((data as { appointment_id: string }[] | null) ?? []).map((r) => r.appointment_id);
}

/** E-mail "seu horário foi liberado" (uma vez por agendamento) + aviso no painel. */
export async function notifyExpired(ids: string[]) {
  if (!ids.length) return;
  const db = createServiceClient();
  for (const id of ids) {
    await notifyAppointmentEvent(id, "deposit_expired").catch(() => undefined);
    await notifyWaitlistForAppointment(id).catch(() => undefined);
    const dedupe = `sinal-vencido:${id}`;
    const { count } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", dedupe).eq("status", "sent");
    if (count) continue;
    const { data: a } = await db
      .from("appointments")
      .select(
        "id, business_id, service_id, service_name, starts_at, deposit_due_at, client:clients(full_name, email), business:businesses(name, slug, timezone, logo_url, email, whatsapp_phone)",
      )
      .eq("id", id)
      .maybeSingle();
    const client = a?.client as unknown as { full_name: string; email: string | null } | null;
    const b = a?.business as unknown as { name: string; slug: string; timezone: string; logo_url: string | null; email: string | null; whatsapp_phone: string | null } | null;
    if (!a || !client?.email || !b || !emailConfig().configured) continue;
    const first = client.full_name.split(" ")[0];
    const tz = b.timezone;
    const url = `${SITE_URL}/agendar/${b.slug}${a.service_id ? `?servico=${a.service_id}` : ""}`;
    const message = `Oi, ${first}! Como o sinal do seu agendamento não foi pago até ${a.deposit_due_at ? formatDateTime(a.deposit_due_at, tz) : "o prazo"}, o horário foi liberado para outras clientes.\n\nSe ainda quiser ser atendida, é só agendar de novo pelo site. Lembrando que a confirmação do horário acontece somente após o pagamento do sinal. 💛`;
    const subject = `Seu horário do dia ${formatDate(a.starts_at, tz).slice(0, 5)} foi liberado`;
    const footer = b.whatsapp_phone ? `${b.name} · WhatsApp ${formatPhone(b.whatsapp_phone)}` : b.name;
    const r = await sendEmail({
      to: client.email,
      subject: `${subject} — ${b.name}`,
      html: renderEmailHtml({
        businessName: b.name,
        logoUrl: b.logo_url,
        title: "Seu horário foi liberado",
        message,
        details: [
          ["Procedimento", a.service_name],
          ["Data", formatDate(a.starts_at, tz)],
          ["Horário", formatTime(a.starts_at, tz)],
        ],
        ctaLabel: "Agendar novamente",
        ctaUrl: url,
        footer,
      }),
      text: `${message}\n\nAgendar novamente: ${url}\n\n${footer}`,
      replyTo: b.email,
      fromName: b.name,
    });
    await db.from("message_logs").insert({
      business_id: a.business_id,
      appointment_id: a.id,
      channel: "email",
      template: "sinal_vencido",
      dedupe_key: r.ok ? dedupe : null,
      recipient: client.email,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
    });
  }
}

/** Para usar dentro de uma requisição (site, painel): cancela agora e avisa em segundo plano. */
export async function runDepositExpiry() {
  const { after } = await import("next/server");
  const ids = await expireOverdueDeposits();
  if (ids.length) after(() => notifyExpired(ids).catch((e) => console.error("[sinal-vencido] aviso:", e)));
  return ids.length;
}

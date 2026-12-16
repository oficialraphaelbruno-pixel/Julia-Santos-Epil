import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { formatDateKey, formatTime, todayKey } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { filterSlotsByGoogle } from "@/lib/availability";

const MAX_NOTIFICATIONS = 3;
const MIN_GAP_MS = 30 * 60_000;

/** Dia (AAAA-MM-DD) de um horário no fuso da empresa. */
function localDay(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/**
 * Abriu vaga num dia (cancelamento, sinal vencido): avisa por e-mail quem está na lista
 * de espera daquele dia, se houver horário livre para os procedimentos dela.
 * Cada pessoa recebe no máximo 3 avisos (com intervalo de 30 min); a primeira que agendar fica com o horário.
 */
export async function notifyWaitlistForDay(businessId: string, day: string) {
  const db = createServiceClient();
  const { data: biz } = await db.from("businesses").select("name, slug, timezone, logo_url, whatsapp_phone, email").eq("id", businessId).maybeSingle();
  if (!biz || day < todayKey(biz.timezone as string)) return 0;
  const { data: entries } = await db
    .from("waitlist_entries")
    .select("id, full_name, email, service_ids, service_names, notified_count, last_notified_at")
    .eq("business_id", businessId)
    .eq("day", day)
    .in("status", ["active", "notified"])
    .order("created_at");
  if (!entries?.length || !emailConfig().configured) return 0;
  let sent = 0;
  for (const e of entries as {
    id: string; full_name: string; email: string; service_ids: string[]; service_names: string; notified_count: number; last_notified_at: string | null;
  }[]) {
    if (e.notified_count >= MAX_NOTIFICATIONS) continue;
    if (e.last_notified_at && Date.now() - Date.parse(e.last_notified_at) < MIN_GAP_MS) continue;
    const { data: slotsRaw } = await db.rpc("get_available_slots_v3", {
      p_business_id: businessId,
      p_service_ids: e.service_ids,
      p_day: day,
      p_extra_minutes: 0,
      p_exclude_appointment_id: null,
      p_online: true,
    });
    const slots = ((slotsRaw as { slot_start: string; slot_end: string }[] | null) ?? []).map((s) => ({
      start: new Date(s.slot_start).toISOString(),
      end: new Date(s.slot_end).toISOString(),
    }));
    const free = (await filterSlotsByGoogle(businessId, e.service_ids[0], slots)).slots;
    if (!free.length) continue;
    // marca antes de enviar (evita aviso duplicado em execuções simultâneas)
    const { data: marked } = await db
      .from("waitlist_entries")
      .update({ status: "notified", notified_count: e.notified_count + 1, last_notified_at: new Date().toISOString() })
      .eq("id", e.id)
      .eq("notified_count", e.notified_count)
      .select("id");
    if (!marked?.length) continue;
    const tz = biz.timezone as string;
    const first = e.full_name.split(" ")[0];
    const dayLabel = formatDateKey(day, "EEEE, dd/MM");
    const times = free.slice(0, 6).map((s) => formatTime(s.start, tz));
    const qs = new URLSearchParams({ data: day });
    qs.set("servico", e.service_ids[0]);
    const url = `${SITE_URL}/agendar/${biz.slug}?${qs.toString()}`;
    const message = `Oi, ${first}! Abriu horário no dia que você queria: ${dayLabel}. 🎉\n\nHorários livres agora: ${times.join(", ")}.\n\nComo outras clientes também estão na lista de espera, quem agendar primeiro fica com o horário. É só tocar no botão abaixo.`;
    const r = await sendEmail({
      to: e.email,
      subject: `Abriu horário em ${formatDateKey(day, "dd/MM")}! — ${biz.name}`,
      html: renderEmailHtml({
        businessName: biz.name as string,
        logoUrl: biz.logo_url as string | null,
        title: "Abriu um horário para você ✨",
        message,
        details: [
          ["Dia", dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1)],
          ["Procedimento", e.service_names || "—"],
          ["Horários livres", times.join(" · ")],
        ],
        ctaLabel: "Agendar agora",
        ctaUrl: url,
        footer: biz.whatsapp_phone ? `${biz.name} · WhatsApp ${formatPhone(biz.whatsapp_phone as string)}` : (biz.name as string),
      }),
      text: `${message}\n\nAgendar: ${url}`,
      replyTo: biz.email as string | null,
      fromName: biz.name as string,
    });
    await db.from("message_logs").insert({
      business_id: businessId,
      channel: "email",
      template: "lista_espera",
      dedupe_key: null,
      recipient: e.email,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
    });
    if (r.ok) sent++;
  }
  return sent;
}

/** Depois de um cancelamento/sinal vencido: confere a lista de espera do dia do agendamento. */
export async function notifyWaitlistForAppointment(appointmentId: string) {
  const db = createServiceClient();
  const { data: a } = await db.from("appointments").select("business_id, starts_at, business:businesses(timezone)").eq("id", appointmentId).maybeSingle();
  if (!a || Date.parse(a.starts_at as string) < Date.now()) return 0;
  const tz = (a.business as unknown as { timezone: string } | null)?.timezone ?? "America/Sao_Paulo";
  return notifyWaitlistForDay(a.business_id as string, localDay(a.starts_at as string, tz));
}

/** A cliente agendou no dia em que estava na lista de espera: sai da lista. */
export async function markWaitlistBooked(businessId: string, phone: string, startsAt: string, tz: string) {
  await createServiceClient()
    .from("waitlist_entries")
    .update({ status: "booked" })
    .eq("business_id", businessId)
    .eq("phone", phone)
    .eq("day", localDay(startsAt, tz))
    .in("status", ["active", "notified"]);
}

/** Entradas de dias que já passaram deixam de valer. */
export async function expireWaitlist() {
  const db = createServiceClient();
  await db.from("waitlist_entries").update({ status: "expired" }).lt("day", todayKey("America/Sao_Paulo")).in("status", ["active", "notified"]);
}

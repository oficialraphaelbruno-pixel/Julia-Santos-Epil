import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { deleteEvent, getConnection, googleConfig, upsertEvent } from "@/lib/google-calendar";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { sendWhatsappTemplate, whatsappCloudConfig } from "@/lib/whatsapp-cloud";
import { renderTemplate, type TemplateKey, type Templates } from "@/lib/templates";
import { sendWelcomeIfFirst } from "@/lib/welcome-email";
import { businessAddress } from "@/lib/public-data";
import { buildAnamnesePdf } from "@/lib/anamnese-pdf";
import type { AnamneseAnswers } from "@/lib/anamnese";
import { formatDate, formatDateTime, formatDuration, formatMoney, formatTime } from "@/lib/format";
import { PIX_KEY_TYPE_LABEL, formatPixKey } from "@/lib/pix";
import { SITE_URL } from "@/lib/env";
import { formatPhone, isAnonymizedPhone } from "@/lib/phone";
import { loyaltyCardFor, loyaltyProgressText, notifyLoyaltyReward } from "@/lib/loyalty";
import { notifyWaitlistForAppointment } from "@/lib/waitlist";

export type AppointmentEvent = "booking" | "confirm" | "cancel" | "reschedule" | "update" | "complete" | "reminder_day_before" | "reminder_2h";

const GOOGLE_STATUSES = ["confirmed", "in_progress", "completed"];

interface Loaded {
  id: string;
  business_id: string;
  client_id: string;
  needs_studio_confirmation: boolean;
  status: string;
  starts_at: string;
  ends_at: string;
  service_name: string;
  price_cents: number;
  duration_minutes: number;
  reference_code: string;
  notes: string | null;
  deposit_cents: number;
  deposit_status: string;
  deposit_due_at: string | null;
  deposit_full: boolean | null;
  service: { pre_care_text: string | null; post_care_text: string | null } | null;
  client: { full_name: string; phone: string; email: string | null } | null;
  business: {
    name: string;
    slug: string;
    timezone: string;
    google_review_url: string | null;
    logo_url: string | null;
    whatsapp_phone: string | null;
    email: string | null;
    address_line: string | null;
    address_district: string | null;
    address_city: string | null;
    address_state: string | null;
    address_zip: string | null;
  };
}

async function load(appointmentId: string) {
  const db = createServiceClient();
  const { data } = await db
    .from("appointments")
    .select(
      "id, business_id, client_id, needs_studio_confirmation, status, starts_at, ends_at, service_name, price_cents, duration_minutes, reference_code, notes, deposit_cents, deposit_status, deposit_due_at, deposit_full, service:services(pre_care_text, post_care_text), client:clients(full_name, phone, email), business:businesses(name, slug, timezone, logo_url, whatsapp_phone, email, google_review_url, address_line, address_district, address_city, address_state, address_zip)",
    )
    .eq("id", appointmentId)
    .maybeSingle();
  return data as unknown as Loaded | null;
}

async function logSync(businessId: string, appointmentId: string, action: string, ok: boolean, message?: string) {
  const db = createServiceClient();
  await db.from("sync_logs").insert({ business_id: businessId, appointment_id: appointmentId, action, ok, message: message?.slice(0, 500) ?? null });
}

/** Mantém o evento do Google Agenda alinhado ao agendamento interno. */
export async function syncAppointmentToGoogle(appointmentId: string) {
  const a = await load(appointmentId);
  if (!a) return;
  const conn = await getConnection(a.business_id);
  if (!conn || !conn.calendar_id || !googleConfig().configured) return;
  const db = createServiceClient();
  const { data: link } = await db.from("appointment_external_events").select("*").eq("appointment_id", a.id).maybeSingle();

  try {
    if (GOOGLE_STATUSES.includes(a.status)) {
      const sameCalendar = link && link.calendar_id === conn.calendar_id;
      const ev = await upsertEvent(a.business_id, sameCalendar ? link.external_event_id : null, {
        appointmentId: a.id,
        summary: `${a.service_name} — ${a.client?.full_name ?? "Cliente"}`,
        description: [
          `Referência: ${a.reference_code}`,
          a.client && !isAnonymizedPhone(a.client.phone) ? `Cliente: ${a.client.full_name} · WhatsApp +${a.client.phone}` : null,
          `Valor: ${formatMoney(a.price_cents)}`,
          `Painel: ${SITE_URL}/admin/agenda/${a.id}`,
        ]
          .filter(Boolean)
          .join("\n"),
        location: businessAddress(a.business),
        start: a.starts_at,
        end: a.ends_at,
        timeZone: a.business.timezone,
      });
      if (link && !sameCalendar) await deleteEvent(a.business_id, link.calendar_id, link.external_event_id).catch(() => null);
      await db.from("appointment_external_events").upsert({
        appointment_id: a.id,
        business_id: a.business_id,
        provider: "google",
        calendar_id: ev.calendarId,
        external_event_id: ev.id,
        synced_at: new Date().toISOString(),
      });
      await logSync(a.business_id, a.id, link ? "atualizar_evento" : "criar_evento", true);
    } else if (link) {
      await deleteEvent(a.business_id, link.calendar_id, link.external_event_id);
      await db.from("appointment_external_events").delete().eq("appointment_id", a.id);
      await logSync(a.business_id, a.id, "remover_evento", true);
    }
    await db.from("google_calendar_connections").update({ last_sync_at: new Date().toISOString(), status: "connected", last_error: null }).eq("business_id", a.business_id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falha na sincronização";
    await logSync(a.business_id, a.id, "sincronizar", false, msg);
    await db.from("google_calendar_connections").update({ status: "error", last_error: msg.slice(0, 500) }).eq("business_id", a.business_id);
  }
}

function templateFor(event: AppointmentEvent, status: string, depositStatus: string): TemplateKey | null {
  switch (event) {
    case "booking":
      if (depositStatus === "aguardando") return "sinal";
      return status === "confirmed" ? "confirmacao" : "recebido";
    case "complete":
      return "orientacoes_pos";
    case "confirm":
      return "confirmacao";
    case "cancel":
      return "cancelamento";
    case "reschedule":
      return "reagendamento";
    case "reminder_day_before":
    case "reminder_2h":
      return "lembrete";
    default:
      return null;
  }
}

const SUBJECTS: Record<TemplateKey, string> = {
  recebido: "Recebemos seu agendamento",
  confirmacao: "Agendamento confirmado ✨",
  lembrete: "Lembrete do seu atendimento",
  cancelamento: "Agendamento cancelado",
  reagendamento: "Agendamento reagendado",
  sinal: "Seu horário está reservado — falta o sinal",
  orientacoes_pre: "Orientações para o seu atendimento",
  orientacoes_pos: "Cuidados após o seu atendimento 💛",
  aniversario: "Feliz aniversário! 🎉",
};

/** Envia as comunicações automáticas configuradas (e-mail e, se ativado, WhatsApp oficial). */
export async function notifyAppointment(appointmentId: string, event: AppointmentEvent, opts: { manageToken?: string } = {}) {
  const a = await load(appointmentId);
  if (!a || !a.client) return;
  const key = templateFor(event, a.status, a.deposit_status);
  if (!key) return;
  const db = createServiceClient();
  const { data: settings } = await db.from("notification_settings").select("*").eq("business_id", a.business_id).maybeSingle();
  if (!settings) return;

  const flag: Record<AppointmentEvent, boolean> = {
    booking: settings.email_on_booking,
    confirm: settings.email_on_confirm,
    cancel: settings.email_on_cancel,
    reschedule: settings.email_on_reschedule,
    update: false,
    complete: settings.email_on_confirm,
    reminder_day_before: settings.email_reminder_day_before,
    reminder_2h: settings.email_reminder_2h,
  };
  const dedupe = (channel: string) => `${a.id}:${channel}:${event}:${a.starts_at}`;
  const manageUrl = opts.manageToken ? `${SITE_URL}/agendamento/${opts.manageToken}` : undefined;
  // Depois do atendimento: link da página de pós-atendimento (cuidados, próxima sessão e indicação)
  const postCareUrl =
    key === "orientacoes_pos"
      ? `${SITE_URL}/pos-atendimento?nome=${encodeURIComponent(a.client.full_name.split(" ")[0])}&servico=${encodeURIComponent(a.service_name.split(" + ")[0])}`
      : undefined;
  const tz = a.business.timezone;
  const { data: bs } = await db
    .from("booking_settings")
    .select("pix_key, pix_key_type, pix_holder_name, pix_bank")
    .eq("business_id", a.business_id)
    .maybeSingle();
  const pixText = bs?.pix_key
    ? `Chave (${PIX_KEY_TYPE_LABEL[bs.pix_key_type ?? ""] ?? "Pix"}): ${formatPixKey(bs.pix_key, bs.pix_key_type)}${bs.pix_holder_name ? `\nFavorecida: ${bs.pix_holder_name}` : ""}${bs.pix_bank ? `\nBanco: ${bs.pix_bank}` : ""}`
    : "";
  // Todo atendimento concluído recebe o e-mail (com o convite para avaliar no Google). Serviço sem
  // cuidados cadastrados leva só o agradecimento: não inventamos orientações.
  const thanksOnly = key === "orientacoes_pos" && !a.service?.post_care_text?.trim();
  const subject = thanksOnly ? "Obrigada pela sua visita 💛" : SUBJECTS[key];
  const rendered = renderTemplate(
    key,
    {
      nome: a.client.full_name,
      servico: a.service_name,
      startsAt: a.starts_at,
      tz,
      empresa: a.business.name,
      link: manageUrl,
      sinal: formatMoney(a.deposit_cents),
      pix: pixText,
      orientacoes: (key === "orientacoes_pos" ? a.service?.post_care_text : a.service?.pre_care_text) ?? "",
    },
    settings.templates as Templates,
  );
  const text = thanksOnly
    ? `Olá, ${a.client.full_name.trim().split(/\s+/)[0]}! ✨\nObrigada pela visita à ${a.business.name}! Espero que você tenha gostado do seu atendimento de ${a.service_name}.\n\nQualquer dúvida, é só chamar. 💛`
    : rendered;
  // Sinal pendente: deixa claro que a confirmação depende do pagamento e até quando.
  const depositNote =
    key === "sinal" && a.deposit_status === "aguardando"
      ? `Importante: a confirmação do seu horário acontece somente após o pagamento ${a.deposit_full ? "" : "do sinal"}`.trim() +
        `${a.deposit_due_at ? `, até ${formatDateTime(a.deposit_due_at, tz)}` : ""}. Se não for pago no prazo, o horário é liberado automaticamente para outra cliente.`
      : null;
  // Agendado fora do horário para a manhã seguinte: deixa claro que ainda depende do studio.
  const nightNote =
    a.needs_studio_confirmation && a.status === "pending" && (event === "booking" || key === "sinal" || key === "recebido")
      ? "🌙 Como o agendamento foi feito fora do horário de atendimento para a manhã seguinte, seu horário fica reservado, mas só é confirmado depois que o studio confirmar. Você recebe a confirmação por e-mail."
      : null;
  // Pós-atendimento: mostra o andamento do Cartão Fidelidade (quando o programa está ligado).
  const loyaltyCard = key === "orientacoes_pos" ? await loyaltyCardFor(a.client_id).catch(() => null) : null;
  const loyaltyNote = loyaltyCard ? loyaltyProgressText(loyaltyCard) : null;
  // Orientações pré-procedimento acompanham a confirmação.
  const preCare = (key === "confirmacao" || key === "sinal" || key === "recebido") && a.service?.pre_care_text ? a.service.pre_care_text : null;

  async function already(channel: string) {
    const { count } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", dedupe(channel)).eq("status", "sent");
    return (count ?? 0) > 0;
  }
  async function log(channel: "email" | "whatsapp_api", status: "sent" | "failed" | "skipped", recipient: string, extra: { id?: string; error?: string }) {
    await db.from("message_logs").insert({
      business_id: a!.business_id,
      appointment_id: a!.id,
      channel,
      template: key!,
      dedupe_key: status === "sent" ? dedupe(channel) : null,
      recipient,
      status,
      provider_message_id: extra.id ?? null,
      error: extra.error?.slice(0, 500) ?? null,
    });
  }

  // ---------- E-mail ----------
  if (settings.email_enabled && flag[event] && a.client.email && emailConfig().configured && !(await already("email"))) {
    const address = businessAddress(a.business);
    const html = renderEmailHtml({
      businessName: a.business.name,
      logoUrl: a.business.logo_url,
      title: subject,
      message: [text, nightNote, depositNote, loyaltyNote, preCare ? `Orientações para o seu atendimento:\n${preCare}` : null].filter(Boolean).join("\n\n"),
      details: [
        ["Procedimento", a.service_name],
        ["Data", formatDate(a.starts_at, tz)],
        ["Horário", `${formatTime(a.starts_at, tz)} às ${formatTime(a.ends_at, tz)}`],
        ["Duração", formatDuration(a.duration_minutes)],
        ["Referência", a.reference_code],
        ...(a.deposit_status === "aguardando"
          ? ([
              [a.deposit_full ? "Pagamento" : "Sinal", formatMoney(a.deposit_cents)],
              ...(a.deposit_due_at ? [["Pague até", formatDateTime(a.deposit_due_at, tz)]] : []),
            ] as [string, string][])
          : []),
        ...(address ? ([["Endereço", address]] as [string, string][]) : []),
      ],
      ctaLabel: postCareUrl
        ? thanksOnly
          ? "Agendar a próxima sessão"
          : "Ver cuidados e agendar a próxima sessão"
        : manageUrl
          ? key === "sinal"
            ? a.deposit_full
              ? "Pagar agora (Pix ou cartão)"
              : "Pagar o sinal agora (Pix ou cartão)"
            : "Gerenciar meu agendamento"
          : undefined,
      ctaUrl: postCareUrl ?? manageUrl,
      ...(postCareUrl && a.business.google_review_url
        ? { secondaryLabel: "Gostou? Avalie o studio no Google ⭐", secondaryUrl: a.business.google_review_url }
        : {}),
      footer: a.business.whatsapp_phone ? `${a.business.name} · WhatsApp ${formatPhone(a.business.whatsapp_phone)}` : a.business.name,
    });
    // Confirmação: leva a ficha de anamnese preenchida em PDF (só para a cliente).
    let attachments: { filename: string; content: Uint8Array; contentType: string }[] | undefined;
    if (key === "confirmacao") {
      const { data: an } = await db
        .from("anamneses")
        .select("answers, signed_name, signed_at")
        .eq("appointment_id", a.id)
        .maybeSingle();
      if (an) {
        try {
          const pdf = await buildAnamnesePdf({
            businessName: a.business.name,
            logoUrl: a.business.logo_url,
            clientName: a.client.full_name,
            phone: formatPhone(a.client.phone),
            email: a.client.email,
            answers: an.answers as AnamneseAnswers,
            signedName: an.signed_name,
            signedAt: an.signed_at,
            tz,
            service: a.service_name,
            appointmentDate: `${formatDate(a.starts_at, tz)} às ${formatTime(a.starts_at, tz)}`,
          });
          attachments = [{ filename: `Ficha-de-anamnese-${a.reference_code}.pdf`, content: pdf, contentType: "application/pdf" }];
        } catch (e) {
          console.error("[anamnese] PDF não gerado:", e instanceof Error ? e.message : e);
        }
      }
    }
    const r = await sendEmail({
      attachments,
      to: a.client.email,
      subject: `${subject} — ${a.business.name}`,
      html,
      text: `${[text, nightNote, depositNote, loyaltyNote, preCare ? `Orientações para o seu atendimento:\n${preCare}` : null].filter(Boolean).join("\n\n")}${postCareUrl ? `\n\n${thanksOnly ? "Próxima sessão" : "Cuidados e próxima sessão"}: ${postCareUrl}${a.business.google_review_url ? `\n\nGostou? Avalie o studio no Google: ${a.business.google_review_url}` : ""}` : manageUrl ? `\n\nGerenciar: ${manageUrl}` : ""}`,
      replyTo: settings.email_reply_to ?? a.business.email,
      fromName: a.business.name,
    });
    await log("email", r.ok ? "sent" : r.skipped ? "skipped" : "failed", a.client.email, r.ok ? { id: r.id } : { error: r.error });
  }

  // ---------- WhatsApp oficial (somente se ativado após teste real) ----------
  if (settings.whatsapp_api_enabled && whatsappCloudConfig().configured && !isAnonymizedPhone(a.client.phone) && !(await already("whatsapp_api"))) {
    const r = await sendWhatsappTemplate(a.client.phone, key, [
      a.client.full_name.split(" ")[0],
      a.service_name,
      formatDate(a.starts_at, tz),
      formatTime(a.starts_at, tz),
      ...(key === "sinal" ? [formatMoney(a.deposit_cents)] : []),
    ]);
    if (!r.skipped) await log("whatsapp_api", r.ok ? "sent" : "failed", a.client.phone, r.ok ? { id: r.id } : { error: r.error });
  }
}

/**
 * Indicação: quando a amiga indicada é atendida (concluído), o banco libera o desconto de quem indicou.
 * Aqui avisamos quem indicou por e-mail (uma vez por desconto), com o link pessoal para indicar de novo.
 */
export async function notifyReferralReward(appointmentId: string) {
  const db = createServiceClient();
  const { data: appt } = await db.from("appointments").select("business_id, client_id").eq("id", appointmentId).maybeSingle();
  if (!appt) return;
  const { data: ref } = await db
    .from("referrals")
    .select("id, status, referrer:clients!referrals_business_id_referrer_client_id_fkey(id, full_name, email, phone), referred:clients!referrals_business_id_referred_client_id_fkey(full_name)")
    .eq("business_id", appt.business_id)
    .eq("referred_client_id", appt.client_id)
    .eq("status", "qualified")
    .maybeSingle();
  const r = ref as unknown as {
    id: string;
    referrer: { id: string; full_name: string; email: string | null; phone: string } | null;
    referred: { full_name: string } | null;
  } | null;
  if (!r?.referrer?.email || isAnonymizedPhone(r.referrer.phone)) return;
  const { data: reward } = await db
    .from("referral_rewards")
    .select("id, status, discount_type, discount_value, expires_at")
    .eq("referral_id", r.id)
    .eq("status", "available")
    .maybeSingle();
  if (!reward) return;
  const [{ data: settings }, { data: business }] = await Promise.all([
    db.from("notification_settings").select("email_enabled, email_reply_to").eq("business_id", appt.business_id).maybeSingle(),
    db.from("businesses").select("name, email, logo_url, whatsapp_phone, timezone, slug").eq("id", appt.business_id).maybeSingle(),
  ]);
  if (!settings?.email_enabled || !business || !emailConfig().configured) return;
  const dedupeKey = `referral_reward:${reward.id}:email`;
  const { count } = await db.from("message_logs").select("id", { count: "exact", head: true }).eq("dedupe_key", dedupeKey).eq("status", "sent");
  if ((count ?? 0) > 0) return;

  const { discountText } = await import("@/lib/coupon-code");
  const { clientReferralLink } = await import("@/lib/public-data");
  const link = await clientReferralLink(appt.business_id, r.referrer.id, SITE_URL);
  const first = r.referrer.full_name.split(" ")[0];
  const friend = r.referred?.full_name.split(" ")[0] ?? "sua amiga";
  const discount = discountText(reward.discount_type, reward.discount_value);
  const validity = reward.expires_at ? ` Ele vale até ${formatDate(reward.expires_at, business.timezone)}.` : "";
  const bookUrl = `${SITE_URL}/agendar/${business.slug}`;
  const message = `Oi, ${first}! ${friend} veio ao studio por indicação sua — obrigada pela confiança! 💛\n\nVocê ganhou ${discount} no seu próximo atendimento.${validity}\n\nÉ só agendar pelo site com o mesmo WhatsApp e e-mail do seu cadastro: o desconto entra sozinho no resumo.${link ? `\n\nQuer indicar mais amigas? Seu link pessoal: ${link}` : ""}`;
  const html = renderEmailHtml({
    businessName: business.name,
    logoUrl: business.logo_url,
    title: "Você ganhou um desconto por indicação 🎁",
    message,
    details: [
      ["Desconto", discount],
      ...(reward.expires_at ? ([["Válido até", formatDate(reward.expires_at, business.timezone)]] as [string, string][]) : []),
    ],
    ctaLabel: "Agendar com desconto",
    ctaUrl: bookUrl,
    footer: business.whatsapp_phone ? `${business.name} · WhatsApp ${formatPhone(business.whatsapp_phone)}` : business.name,
  });
  const sent = await sendEmail({
    to: r.referrer.email,
    subject: `Você ganhou ${discount} por indicação — ${business.name}`,
    html,
    text: `${message}\n\nAgendar: ${bookUrl}`,
    replyTo: settings.email_reply_to ?? business.email,
    fromName: business.name,
  });
  await db.from("message_logs").insert({
    business_id: appt.business_id,
    appointment_id: appointmentId,
    channel: "email",
    template: "indicacao_premio",
    dedupe_key: sent.ok ? dedupeKey : null,
    recipient: r.referrer.email,
    status: sent.ok ? "sent" : sent.skipped ? "skipped" : "failed",
    provider_message_id: sent.ok ? sent.id : null,
    error: sent.ok ? null : (sent.error?.slice(0, 500) ?? null),
  });
}

/** Ponto único chamado após qualquer alteração de agendamento. Nunca lança erro. */
export async function afterAppointmentChange(appointmentId: string, event: AppointmentEvent, opts: { manageToken?: string } = {}) {
  await Promise.allSettled([
    syncAppointmentToGoogle(appointmentId),
    // A confirmação sai primeiro; as boas-vindas (só no primeiro agendamento) vêm depois.
    notifyAppointment(appointmentId, event, opts).then(() => (event === "booking" || event === "confirm" ? sendWelcomeIfFirst(appointmentId) : false)),
    ...(event === "complete" ? [notifyReferralReward(appointmentId), notifyLoyaltyReward(appointmentId)] : []),
    // Abriu vaga: avisa quem está na lista de espera daquele dia.
    ...(event === "cancel" ? [notifyWaitlistForAppointment(appointmentId)] : []),
  ]);
}

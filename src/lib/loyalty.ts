import "server-only";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";
import { emailConfig, renderEmailHtml, sendEmail } from "@/lib/email";
import { formatDate, formatMoney } from "@/lib/format";
import { formatPhone, isAnonymizedPhone, normalizeBrazilPhone } from "@/lib/phone";

/** Regras públicas do programa de fidelidade (null = desligado ou sem presente definido). */
export interface LoyaltyRules {
  required: number;
  rewardServiceId: string;
  rewardName: string;
  rewardValueCents: number;
  validDays: number | null;
  startDate: string;
  /** Serviços que permitem usar o presente: o próprio serviço e os combos que o incluem. */
  qualifyingServiceIds: string[];
  /** O serviço do presente pode ser agendado pelo site (aparece no agendamento online). */
  rewardBookableOnline: boolean;
}

export const getLoyaltyRules = cache(async (businessId: string): Promise<LoyaltyRules | null> => {
  const db = createServiceClient();
  const { data: p } = await db
    .from("loyalty_programs")
    .select("enabled, visits_required, reward_valid_days, start_date, reward_service:services(id, name, price_cents, status, show_online)")
    .eq("business_id", businessId)
    .maybeSingle();
  const svc = (p?.reward_service ?? null) as unknown as { id: string; name: string; price_cents: number; status: string; show_online: boolean } | null;
  if (!p?.enabled || !svc || svc.status !== "active") return null;
  const { data: combos } = await db.from("service_combo_items").select("combo_id").eq("business_id", businessId).eq("service_id", svc.id);
  return {
    required: p.visits_required as number,
    rewardServiceId: svc.id,
    rewardName: svc.name,
    rewardValueCents: svc.price_cents,
    validDays: (p.reward_valid_days as number | null) ?? null,
    startDate: p.start_date as string,
    qualifyingServiceIds: [svc.id, ...((combos ?? []) as { combo_id: string }[]).map((c) => c.combo_id)],
    rewardBookableOnline: Boolean(svc.show_online),
  };
});

export interface LoyaltyCard {
  firstName: string;
  required: number;
  cardStamps: number;
  stampsTotal: number;
  rewardsAvailable: number;
  rewardExpiresAt: string | null;
  rewardsUsed: number;
  rewardName: string;
  rewardValueCents: number;
}

/** Situação do cartão de uma cliente (servidor, chave secreta). */
export async function loyaltyCardFor(clientId: string, firstName = ""): Promise<LoyaltyCard | null> {
  const { data } = await createServiceClient().rpc("loyalty_status", { p_client_id: clientId });
  const s = ((data ?? []) as {
    enabled: boolean;
    visits_required: number;
    stamps_total: number;
    card_stamps: number;
    rewards_available: number;
    next_reward_expires_at: string | null;
    rewards_used: number;
    reward_service_name: string | null;
    reward_value_cents: number | null;
  }[])[0];
  if (!s?.enabled || !s.reward_service_name) return null;
  return {
    firstName,
    required: s.visits_required,
    cardStamps: s.card_stamps,
    stampsTotal: s.stamps_total,
    rewardsAvailable: s.rewards_available,
    rewardExpiresAt: s.next_reward_expires_at,
    rewardsUsed: s.rewards_used,
    rewardName: s.reward_service_name,
    rewardValueCents: s.reward_value_cents ?? 0,
  };
}

/**
 * Cliente identificada por WhatsApp E e-mail juntos (os dois precisam bater com o cadastro).
 * Devolve null em qualquer divergência, sem revelar se o número é de alguma cliente.
 */
export async function findClientByPhoneAndEmail(businessId: string, phone: string, email: string) {
  const p = normalizeBrazilPhone(phone);
  const e = (email ?? "").trim().toLowerCase();
  if (!p || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  const { data: client } = await createServiceClient()
    .from("clients")
    .select("id, full_name, email, phone, blocked_at")
    .eq("business_id", businessId)
    .eq("phone", p)
    .maybeSingle();
  if (!client || client.blocked_at || isAnonymizedPhone(client.phone) || (client.email ?? "").trim().toLowerCase() !== e) return null;
  return { id: client.id as string, firstName: String(client.full_name).split(" ")[0] };
}

/** Frase do cartão para e-mails e mensagens. */
export function loyaltyProgressText(card: LoyaltyCard) {
  if (card.rewardsAvailable > 0) {
    return `🎁 Seu Cartão Fidelidade está completo! Você ganhou ${card.rewardName} de presente${card.rewardExpiresAt ? ` (válido até ${formatDate(card.rewardExpiresAt, "America/Sao_Paulo")})` : ""}.`;
  }
  const left = card.required - card.cardStamps;
  return `💮 Cartão Fidelidade: ${card.cardStamps} de ${card.required} carimbos. Falta${left === 1 ? "" : "m"} ${left} para você ganhar ${card.rewardName} de presente.`;
}

/**
 * Depois de um atendimento concluído: se o cartão completou agora, avisa a cliente por e-mail
 * (uma vez por presente) e marca o presente como avisado.
 */
export async function notifyLoyaltyReward(appointmentId: string) {
  const db = createServiceClient();
  const { data: appt } = await db.from("appointments").select("business_id, client_id").eq("id", appointmentId).maybeSingle();
  if (!appt) return;
  const card = await loyaltyCardFor(appt.client_id as string);
  if (!card || card.rewardsAvailable < 1) return;
  const { data: reward } = await db
    .from("loyalty_rewards")
    .select("id, expires_at")
    .eq("client_id", appt.client_id)
    .eq("status", "available")
    .is("notified_at", null)
    .order("cycle")
    .limit(1)
    .maybeSingle();
  if (!reward) return;
  const [{ data: client }, { data: settings }, { data: business }] = await Promise.all([
    db.from("clients").select("full_name, email, phone").eq("id", appt.client_id).maybeSingle(),
    db.from("notification_settings").select("email_enabled, email_reply_to").eq("business_id", appt.business_id).maybeSingle(),
    db.from("businesses").select("name, email, logo_url, whatsapp_phone, timezone, slug").eq("id", appt.business_id).maybeSingle(),
  ]);
  // marca antes de enviar: nunca manda duas vezes
  const { data: marked } = await db.from("loyalty_rewards").update({ notified_at: new Date().toISOString() }).eq("id", reward.id).is("notified_at", null).select("id");
  if (!marked?.length) return;
  if (!client?.email || isAnonymizedPhone(client.phone) || !settings?.email_enabled || !business || !emailConfig().configured) return;

  const first = String(client.full_name).split(" ")[0];
  const validity = reward.expires_at ? formatDate(reward.expires_at, business.timezone) : null;
  const bookUrl = `${SITE_URL}/agendar/${business.slug}`;
  const message = `Oi, ${first}! Você completou o seu Cartão Fidelidade: foram ${card.required} atendimentos com a gente. Obrigada por confiar no nosso trabalho! 💛\n\nPor isso, no seu próximo agendamento a ${card.rewardName} é presente nosso.${validity ? ` O presente vale até ${validity}.` : ""}\n\nÉ só agendar pelo site com o mesmo WhatsApp e e-mail do seu cadastro e incluir a ${card.rewardName}: o presente entra sozinho no resumo.`;
  const html = renderEmailHtml({
    businessName: business.name,
    logoUrl: business.logo_url,
    title: "Você completou seu Cartão Fidelidade! 🎁",
    message,
    details: [
      ["Presente", card.rewardName],
      ["Valor do presente", formatMoney(card.rewardValueCents)],
      ...(validity ? ([["Válido até", validity]] as [string, string][]) : []),
    ],
    ctaLabel: "Agendar com meu presente",
    ctaUrl: bookUrl,
    secondaryLabel: "Ver meu Cartão Fidelidade",
    secondaryUrl: `${SITE_URL}/fidelidade`,
    footer: business.whatsapp_phone ? `${business.name} · WhatsApp ${formatPhone(business.whatsapp_phone)}` : business.name,
  });
  const sent = await sendEmail({
    to: client.email,
    subject: `Seu Cartão Fidelidade está completo 🎁 — ${business.name}`,
    html,
    text: `${message}\n\nAgendar: ${bookUrl}\nMeu cartão: ${SITE_URL}/fidelidade`,
    replyTo: settings.email_reply_to ?? business.email,
    fromName: business.name,
  });
  await db.from("message_logs").insert({
    business_id: appt.business_id,
    appointment_id: appointmentId,
    channel: "email",
    template: "fidelidade_presente",
    dedupe_key: sent.ok ? `fidelidade:${reward.id}:email` : null,
    recipient: client.email,
    status: sent.ok ? "sent" : sent.skipped ? "skipped" : "failed",
    provider_message_id: sent.ok ? sent.id : null,
    error: sent.ok ? null : (sent.error?.slice(0, 500) ?? null),
  });
}

/** Marca como concluídos os atendimentos de dias encerrados (quando ligado) e dispara os eventos. */
let lastAutoComplete = 0;
export async function autoCompletePast(force = false): Promise<string[]> {
  if (!force && Date.now() - lastAutoComplete < 60_000) return [];
  lastAutoComplete = Date.now();
  const { data, error } = await createServiceClient().rpc("auto_complete_past_appointments", { p_business_id: null });
  if (error) {
    console.error("[fidelidade] conclusão automática falhou:", error.message);
    return [];
  }
  return ((data ?? []) as { appointment_id: string }[]).map((r) => r.appointment_id);
}

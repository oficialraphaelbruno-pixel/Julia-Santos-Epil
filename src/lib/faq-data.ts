import "server-only";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/admin";
import type { FaqItem, FaqService, FaqSettings } from "@/lib/faq-content";
import { discountText } from "@/lib/coupon-code";
import { getLoyaltyRules } from "@/lib/loyalty";

export interface AssistantSettings {
  enabled: boolean;
  name: string;
  welcome_message: string;
  personality: string | null;
  extra_info: string | null;
  avoid_topics: string | null;
  daily_limit: number;
  model: string;
}

/** A assistente só aparece no site quando ligada no painel E com a chave da OpenAI configurada na Vercel. */
export function openaiConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

/** Dados públicos do FAQ e da assistente (lidos no servidor com a chave secreta). */
export const getFaqData = cache(async (businessId: string) => {
  const db = createServiceClient();
  const [faq, services, settings, assistant, referral, loyaltyRules] = await Promise.all([
    db
      .from("faq_items")
      .select("id, category, question, answer, sort_order, published, link_key")
      .eq("business_id", businessId)
      .eq("published", true)
      .order("sort_order")
      .order("created_at"),
    db
      .from("services")
      .select("id, name, price_cents, duration_minutes, description, pre_care_text, post_care_text")
      .eq("business_id", businessId)
      .eq("status", "active")
      .eq("show_online", true)
      .order("sort_order")
      .order("name"),
    db
      .from("booking_settings")
      .select(
        "online_enabled, deposit_enabled, deposit_percent, deposit_deadline_hours, pix_key, pix_key_type, pix_holder_name, pix_bank, deposit_instructions, cancellation_policy, allow_client_cancel, cancel_min_hours, allow_client_reschedule, reschedule_min_hours, deposit_provider, infinitepay_pix",
      )
      .eq("business_id", businessId)
      .maybeSingle(),
    db
      .from("assistant_settings")
      .select("enabled, name, welcome_message, personality, extra_info, avoid_topics, daily_limit, model")
      .eq("business_id", businessId)
      .maybeSingle(),
    db
      .from("referral_programs")
      .select("enabled, reward_type, reward_value, friend_type, friend_value, reward_valid_days")
      .eq("business_id", businessId)
      .maybeSingle(),
    getLoyaltyRules(businessId),
  ]);
  const ref = referral.data as {
    enabled: boolean;
    reward_type: string;
    reward_value: number;
    friend_type: string;
    friend_value: number;
    reward_valid_days: number | null;
  } | null;
  return {
    faq: (faq.data ?? []) as FaqItem[],
    services: (services.data ?? []) as FaqService[],
    settings: (settings.data as FaqSettings | null) ?? null,
    assistant: (assistant.data as AssistantSettings | null) ?? null,
    referral: ref?.enabled
      ? {
          rewardLabel: discountText(ref.reward_type, ref.reward_value),
          friendLabel: ref.friend_value > 0 ? discountText(ref.friend_type, ref.friend_value) : null,
          validDays: ref.reward_valid_days,
        }
      : null,
    loyalty: loyaltyRules
      ? {
          required: loyaltyRules.required,
          rewardName: loyaltyRules.rewardName,
          rewardValueCents: loyaltyRules.rewardValueCents,
          validDays: loyaltyRules.validDays,
          startDate: loyaltyRules.startDate,
        }
      : null,
  };
});

export type PublicReferral = NonNullable<Awaited<ReturnType<typeof getFaqData>>["referral"]>;

/** Configuração mínima que o site precisa para mostrar o balão da assistente. */
export async function getPublicAssistant(businessId: string) {
  const { assistant, services, referral, loyalty } = await getFaqData(businessId);
  if (!assistant?.enabled || !openaiConfigured()) return null;
  return {
    name: assistant.name,
    welcome: assistant.welcome_message,
    services: services.map((s) => ({ id: s.id ?? "", name: s.name })).filter((s) => s.id),
    referral,
    loyalty: loyalty ? { required: loyalty.required, rewardName: loyalty.rewardName } : null,
  };
}

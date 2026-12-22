import type { AppointmentStatus } from "@/lib/constants";

export interface Business {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  plan: string;
  billing_exempt: boolean;
  whatsapp_phone: string | null;
  instagram_url: string | null;
  email: string | null;
  address_line: string | null;
  address_district: string | null;
  address_city: string | null;
  address_state: string | null;
  address_zip: string | null;
  maps_url: string | null;
  google_review_url?: string | null;
  monthly_report_emails?: string[];
  legal_name: string | null;
  document_id: string | null;
  business_hours_note: string | null;
  hero_title: string | null;
  hero_subtitle: string | null;
  about_title: string | null;
  about_text: string | null;
  philosophy_text: string | null;
  logo_url: string | null;
  photo_url: string | null;
  cover_url: string | null;
  privacy_policy: string | null;
  terms_of_use: string | null;
}

export interface BookingSettings {
  business_id: string;
  online_enabled: boolean;
  intro_text: string | null;
  auto_confirm: boolean;
  min_advance_minutes: number;
  max_advance_days: number;
  slot_interval_minutes: number;
  /** Horário fixo por agendamento (min). null = usa a duração do procedimento. */
  fixed_slot_minutes: number | null;
  /** Com horário fixo: ocupa só o tempo real, arredondado (15/30 min). */
  occupy_round_minutes: number | null;
  /** A cliente pode escolher pagar o valor completo no agendamento online. */
  allow_full_payment: boolean;
  /** Exige a ficha de anamnese no agendamento online. */
  require_anamnese: boolean;
  /** Faltas a partir das quais o agendamento online exige pagamento completo (0 = desligado). */
  no_show_limit?: number;
  /** Agendamento fora do horário (feito à noite para a manhã seguinte) precisa da confirmação do studio. */
  night_confirm_enabled?: boolean;
  night_start?: string;
  night_end?: string;
  night_until?: string;
  allow_client_cancel: boolean;
  cancel_min_hours: number;
  allow_client_reschedule: boolean;
  reschedule_min_hours: number;
  cancellation_policy: string | null;
  max_active_bookings_per_client: number;
  deposit_enabled: boolean;
  deposit_percent: number;
  deposit_deadline_hours: number;
  pix_key: string | null;
  pix_key_type: string | null;
  pix_holder_name: string | null;
  pix_bank: string | null;
  pix_city: string | null;
  deposit_instructions: string | null;
  /** Como a cliente paga o sinal: Pix manual (comprovante) ou InfinitePay (Pix ou cartão, automático). */
  deposit_provider: "pix_manual" | "infinitepay";
  infinitepay_handle: string | null;
  /** Pix ativo no link da InfinitePay (chave Pix cadastrada na conta InfinitePay). */
  infinitepay_pix?: boolean;
}

export interface Service {
  id: string;
  business_id: string;
  category_id: string | null;
  professional_id: string | null;
  name: string;
  description: string | null;
  price_cents: number;
  duration_minutes: number;
  prep_minutes: number;
  buffer_after_minutes: number;
  image_url: string | null;
  status: "active" | "inactive" | "archived";
  show_online: boolean;
  is_combo: boolean;
  sort_order: number;
  pre_care_text: string | null;
  post_care_text: string | null;
  return_days: number | null;
}

export interface Category {
  id: string;
  name: string;
  sort_order: number;
}

export interface Professional {
  id: string;
  display_name: string;
  active: boolean;
}

export interface Client {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  birthday: string | null;
  notes: string | null;
  marketing_consent: boolean;
  privacy_accepted_at: string | null;
  source: "admin" | "online";
  created_at: string;
  /** Caminho da foto no bucket privado "client-photos". */
  photo_path: string | null;
  blocked_at: string | null;
  blocked_reason: string | null;
  /** Cliente permuta (parceria): cupom liberado sem limite no agendamento manual. */
  permuta?: boolean;
}

/** Serviço extra adicionado por oferta (order bump). */
export interface AppointmentExtra {
  /** "servico" = procedimento adicional escolhido pela cliente; sem kind = oferta. */
  kind?: "servico";
  offer_id?: string;
  service_id: string;
  name: string;
  price_cents: number;
  original_price_cents: number;
  duration_minutes: number;
}

/** Oferta (order bump) configurada no painel. */
export interface ServiceOffer {
  id: string;
  service_id: string;
  offer_service_id: string;
  offer_price_cents: number;
  headline: string | null;
  active: boolean;
  sort_order: number;
}

export interface Appointment {
  id: string;
  business_id: string;
  professional_id: string;
  service_id: string | null;
  client_id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  source: "admin" | "online";
  reference_code: string;
  service_name: string;
  price_cents: number;
  duration_minutes: number;
  notes: string | null;
  client_message: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
  reschedule_count: number;
  created_at: string;
  deposit_cents: number;
  deposit_status: DepositStatus;
  deposit_due_at: string | null;
  deposit_paid_at: string | null;
  deposit_informed_at?: string | null;
  deposit_full?: boolean;
  coupon_code: string | null;
  discount_cents: number;
  original_price_cents: number | null;
  extras: AppointmentExtra[] | null;
  referral_discount_cents?: number;
  referral_reward_id?: string | null;
}

export type DepositStatus = "nao_exigido" | "aguardando" | "pago" | "dispensado" | "devolvido";

export interface WorkingHour {
  id: string;
  professional_id: string;
  weekday: number;
  is_open: boolean;
  open_time: string | null;
  close_time: string | null;
  break_start: string | null;
  break_end: string | null;
}

export type MemberRole = "owner" | "staff";

/** Cupom oferecido no agendamento manual pelo painel. */
export interface CouponOption {
  code: string;
  description: string | null;
  discount_type: "percent" | "fixed";
  discount_value: number;
  service_ids: string[] | null;
  active: boolean;
  bonus_condition?: "combo_mais_avulso" | "min_procedimentos" | null;
  bonus_discount_value?: number | null;
  bonus_min_services?: number | null;
}

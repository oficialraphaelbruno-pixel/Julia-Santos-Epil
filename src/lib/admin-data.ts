import "server-only";
import type { AdminContext } from "@/lib/auth";
import type { CouponOption, Professional } from "@/lib/types";

export async function getProfessionals(ctx: AdminContext) {
  const { data } = await ctx.supabase
    .from("professionals")
    .select("id, display_name, active")
    .eq("business_id", ctx.business.id)
    .order("created_at");
  return (data ?? []) as Professional[];
}

/** Cupons ativos e dentro da validade (mais o cupom já usado no agendamento, se houver). */
export async function getCouponOptions(ctx: AdminContext, keepCode?: string | null): Promise<CouponOption[]> {
  const { data } = await ctx.supabase
    .from("coupons")
    .select("code, description, discount_type, discount_value, service_ids, active, valid_from, valid_until, bonus_condition, bonus_discount_value, bonus_min_services")
    .eq("business_id", ctx.business.id)
    .order("code");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.business.timezone }).format(new Date());
  return ((data ?? []) as (CouponOption & { valid_from: string | null; valid_until: string | null })[])
    .filter(
      (c) =>
        c.code === keepCode ||
        (c.active && (!c.valid_from || c.valid_from <= today) && (!c.valid_until || c.valid_until >= today)),
    )
    .map(({ code, description, discount_type, discount_value, service_ids, active, bonus_condition, bonus_discount_value, bonus_min_services }) => ({
      code,
      description,
      discount_type,
      discount_value,
      service_ids,
      active,
      bonus_condition: bonus_condition ?? null,
      bonus_discount_value: bonus_discount_value ?? null,
      bonus_min_services: bonus_min_services ?? null,
    }));
}

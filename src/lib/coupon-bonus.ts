/**
 * Cupom com desconto maior em pacote (ex.: 10% normal e 15% em combo + outro procedimento).
 * Mesma regra da função do banco public.coupon_value_for (o banco é quem decide no agendamento;
 * aqui é só para mostrar a prévia e os textos).
 */
export type BonusCondition = "combo_mais_avulso" | "min_procedimentos";

export interface CouponBonusFields {
  /** Percentual dos combos, quando diferente do avulso (por item). */
  combo_discount_value?: number | null;
  discount_type: "percent" | "fixed";
  discount_value: number;
  bonus_condition?: BonusCondition | null;
  bonus_discount_value?: number | null;
  bonus_min_services?: number | null;
}

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function valueText(type: string, value: number) {
  return type === "percent" ? `${value}%` : money(value);
}

/** Ex.: "em combo + outro procedimento", "a partir de 3 procedimentos". */
export function bonusConditionText(c: Pick<CouponBonusFields, "bonus_condition" | "bonus_min_services">) {
  if (c.bonus_condition === "combo_mais_avulso") return "em combo + outro procedimento";
  if (c.bonus_condition === "min_procedimentos") return `a partir de ${c.bonus_min_services ?? 2} procedimentos`;
  return "";
}

export function hasBonus(c: CouponBonusFields) {
  return Boolean(c.bonus_condition && c.bonus_discount_value && c.bonus_discount_value > c.discount_value);
}

/** Ex.: "10% de desconto (15% em combo + outro procedimento)". */
export function couponLabel(c: CouponBonusFields) {
  const base = `${valueText(c.discount_type, c.discount_value)} de desconto`;
  if (c.combo_discount_value) return `${base} (${c.combo_discount_value}% em combos)`;
  return hasBonus(c) ? `${base} (${valueText(c.discount_type, c.bonus_discount_value!)} ${bonusConditionText(c)})` : base;
}

/** Valor do desconto que vale para estes procedimentos (normal ou o maior). */
export function couponValueFor(c: CouponBonusFields, services: { is_combo: boolean }[]): number {
  if (!hasBonus(c)) return c.discount_value;
  if (c.bonus_condition === "combo_mais_avulso") {
    return services.some((s) => s.is_combo) && services.some((s) => !s.is_combo) ? c.bonus_discount_value! : c.discount_value;
  }
  return services.length >= (c.bonus_min_services ?? 2) ? c.bonus_discount_value! : c.discount_value;
}

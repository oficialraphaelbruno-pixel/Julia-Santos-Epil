import { describe, expect, it } from "vitest";
import { couponLabel, couponValueFor } from "@/lib/coupon-bonus";

const mesDaMulher = { discount_type: "percent" as const, discount_value: 10, bonus_condition: "combo_mais_avulso" as const, bonus_discount_value: 15 };
const combo = { is_combo: true };
const avulso = { is_combo: false };

describe("cupom com desconto maior em pacote", () => {
  it("10% num procedimento só e 15% em combo + avulso", () => {
    expect(couponValueFor(mesDaMulher, [avulso])).toBe(10);
    expect(couponValueFor(mesDaMulher, [combo])).toBe(10);
    expect(couponValueFor(mesDaMulher, [avulso, avulso])).toBe(10);
    expect(couponValueFor(mesDaMulher, [combo, avulso])).toBe(15);
  });
  it("a partir de N procedimentos", () => {
    const c = { ...mesDaMulher, bonus_condition: "min_procedimentos" as const, bonus_min_services: 3 };
    expect(couponValueFor(c, [avulso, avulso])).toBe(10);
    expect(couponValueFor(c, [avulso, avulso, combo])).toBe(15);
  });
  it("texto para a cliente", () => {
    expect(couponLabel(mesDaMulher)).toBe("10% de desconto (15% em combo + outro procedimento)");
    expect(couponLabel({ discount_type: "percent", discount_value: 10 })).toBe("10% de desconto");
  });
});

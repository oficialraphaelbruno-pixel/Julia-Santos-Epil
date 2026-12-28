import { describe, expect, it } from "vitest";
import { offerDue, offerSentence, type SeasonalCoupon } from "@/lib/seasonal-content";

const base: SeasonalCoupon = { code: "MAE", discount_type: "percent", discount_value: 10, combo_discount_value: 15, bonus_condition: null, bonus_discount_value: null, bonus_min_services: null, valid_from: "2027-05-01", valid_until: "2027-05-31", once_per_client: true, service_ids: null };

describe("ofertas das datas do ano", () => {
  it("sai no início do cupom, com 3 dias de folga", () => {
    expect(offerDue(base, "2027-04-30")).toBe(false);
    expect(offerDue(base, "2027-05-01")).toBe(true);
    expect(offerDue(base, "2027-05-04")).toBe(true);
    expect(offerDue(base, "2027-05-05")).toBe(false);
  });
  it("ignora cupom fora da lista ou sem prazo", () => {
    expect(offerDue({ ...base, code: "BEMVINDA10" }, "2027-05-01")).toBe(false);
    expect(offerDue({ ...base, valid_until: null }, "2027-05-01")).toBe(false);
  });
  it("usa os valores do painel", () => {
    expect(offerSentence(base, [])).toBe("Use o cupom MAE e ganhe 10% de desconto e 15% em combos. Vale até 31/05/2027, uma vez por cliente.");
    expect(offerSentence({ ...base, code: "PELE", combo_discount_value: null }, ["Limpeza de Pele"])).toContain("10% de desconto em Limpeza de Pele.");
  });
});

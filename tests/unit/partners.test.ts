import { describe, expect, it } from "vitest";
import { monthResult, parcels, partnerBalances, reserveBalance, type Purchase } from "@/lib/partners";

const buy = (o: Partial<Purchase>): Purchase => ({
  id: "1", purchased_on: "2027-01-05", description: "x", category: "Material", supplier: null, kind: "despesa", amount_cents: 10000, paid_by: null,
  method: "pix", account: null, installments: 1, paid_installments: 0, first_due: "2027-01-05", in_result: true, receipt_path: null, notes: null, ...o,
});
const partners = [
  { id: "j", name: "Julia", percent: 55 },
  { id: "r", name: "Raphael", percent: 35 },
];

describe("sócios", () => {
  it("divide em parcelas sem perder centavos", () => {
    const p = parcels(buy({ amount_cents: 10000, installments: 3, first_due: "2027-01-31", paid_installments: 1 }));
    expect(p.map((x) => x.cents)).toEqual([3334, 3333, 3333]);
    expect(p.map((x) => x.due)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(p.map((x) => x.paid)).toEqual([true, false, false]);
  });
  it("lucro, reserva e parte de cada um", () => {
    const r = monthResult({
      month: "2027-01", revenueCents: 500000, cardFeesCents: 10000, expensesCents: 190000, reservePercent: 10, partners,
      purchases: [buy({ amount_cents: 100000 }), buy({ kind: "investimento", amount_cents: 999999 }), buy({ in_result: false, amount_cents: 5000 })],
    });
    expect([r.purchasesCents, r.profitCents, r.reserveCents, r.shares.map((s) => s.cents), r.leftCents]).toEqual([100000, 200000, 20000, [110000, 70000], 0]);
  });
  it("prejuízo não distribui", () => {
    const r = monthResult({ month: "2027-01", revenueCents: 0, cardFeesCents: 0, expensesCents: 100, reservePercent: 20, partners, purchases: [] });
    expect([r.profitCents, r.reserveCents, r.shares[0].cents]).toEqual([-100, 0, 0]);
  });
  it("o que cada um investiu e o saldo da reserva", () => {
    const purchases = [buy({ paid_by: "r", amount_cents: 30000 }), buy({ kind: "investimento", amount_cents: 5000 })];
    expect(partnerBalances(partners, purchases, [{ id: "1", partner_id: "r", paid_on: "2027-02-01", amount_cents: 10000, notes: null }])[1].dueCents).toBe(20000);
    expect(reserveBalance([{ data: { reserveCents: 40000 } }], purchases)).toBe(35000);
  });
});

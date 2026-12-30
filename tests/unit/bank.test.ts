import { describe, expect, it } from "vitest";
import { bankBalance, type BankMark } from "@/lib/bank";

const saldo: BankMark = { id: "s", kind: "saldo", amount_cents: 60168, note: null, at: "2026-12-30T19:00:00Z" };
const pay = (amount_cents: number, method: string, paid_at: string, fee_cents = 0, kind = "pagamento") => ({ kind, method, amount_cents, fee_cents, paid_at, label: "x" });

describe("deveria ter no banco", () => {
  it("sem saldo conferido não calcula", () => expect(bankBalance([], [], [])).toBeNull());
  it("soma o líquido, ignora espécie e o que veio antes", () => {
    const r = bankBalance(
      [saldo, { id: "r", kind: "saida", amount_cents: 1000, note: null, at: "2027-01-02T12:00:00Z" }],
      [pay(5000, "pix", "2027-01-01T12:00:00Z"), pay(3500, "cartao_credito", "2027-01-01T13:00:00Z", 110), pay(3200, "dinheiro", "2027-01-01T14:00:00Z"), pay(7000, "pix", "2026-12-30T18:00:00Z")],
      [
        { description: "luz", method: "pix", amount_cents: 2000, paid_at: "2027-01-02", updated_at: "2027-01-02T10:00:00Z" },
        { description: "antiga", method: "pix", amount_cents: 9999, paid_at: "2026-12-30", updated_at: "2026-12-30T10:00:00Z" },
      ],
    );
    expect(r?.expectedCents).toBe(60168 + 5000 + 3390 - 2000 - 1000);
  });
});

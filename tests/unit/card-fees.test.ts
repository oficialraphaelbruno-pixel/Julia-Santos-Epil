import { describe, expect, it } from "vitest";
import { feeCents, findRate, formatRate, grossUpCents, netCents, parseRate, type CardFeeRate } from "@/lib/card-fees";

const rates: CardFeeRate[] = [
  { channel: "link", brand: "todas", method: "credito", installments: 1, rate: 4.2 },
  { channel: "link", brand: "todas", method: "credito", installments: 2, rate: 6.09 },
  { channel: "tap", brand: "visa", method: "credito", installments: 1, rate: 3.15 },
  { channel: "tap", brand: "amex", method: "credito", installments: 1, rate: 4.91 },
];

describe("taxas de cartão (InfinitePay)", () => {
  it("encontra a taxa por canal, bandeira e parcelas", () => {
    expect(findRate(rates, "link", "credito", 1)).toBe(4.2);
    expect(findRate(rates, "link", "credito", 2, "visa")).toBe(6.09); // link ignora bandeira
    expect(findRate(rates, "tap", "credito", 1, "visa")).toBe(3.15);
    expect(findRate(rates, "tap", "credito", 1, "amex")).toBe(4.91);
    expect(findRate(rates, "tap", "debito", 1, "visa")).toBeNull();
    expect(findRate(rates, "link", "credito", 3)).toBeNull();
  });

  it("calcula taxa e valor líquido", () => {
    expect(feeCents(10000, 3.15)).toBe(315);
    expect(netCents(10000, 4.2)).toBe(9580);
  });

  it("fórmula da InfinitePay: valor cobrado = líquido ÷ (1 − taxa)", () => {
    // R$ 100,00 líquido no link à vista (4,20%) → R$ 104,39 (arredonda para cima)
    expect(grossUpCents(10000, 4.2)).toBe(10439);
    expect(netCents(grossUpCents(10000, 4.2), 4.2)).toBeGreaterThanOrEqual(10000);
    // InfiniteTap Visa 1x (3,15%)
    expect(grossUpCents(10000, 3.15)).toBe(10326);
    expect(grossUpCents(10000, 0)).toBe(10000);
  });

  it("lê e formata percentuais", () => {
    expect(parseRate("4,2")).toBe(4.2);
    expect(parseRate("6,09%")).toBe(6.09);
    expect(parseRate("")).toBeNull();
    expect(parseRate("abc")).toBe("invalid");
    expect(parseRate("120")).toBe("invalid");
    expect(formatRate(4.2)).toBe("4,20%");
  });
});

import { describe, expect, it } from "vitest";
import { cleanCouponCode, normalizeCouponCode } from "@/lib/coupon-code";
import { highlightFor } from "@/lib/home-highlights";

describe("código de cupom", () => {
  it("mãe, MÃE e MAE são o mesmo cupom", () => {
    for (const c of ["mãe", "MÃE", " Mae ", "MAE"]) expect(normalizeCouponCode(c)).toBe("MAE");
    expect(cleanCouponCode("mãe")).toBe("MAE");
  });
});

describe("destaques da página inicial", () => {
  it("liga e desliga nas datas", () => {
    expect(highlightFor("2027-04-25")).toBeNull();
    expect(highlightFor("2027-04-26")?.key).toBe("maes");
    expect(highlightFor("2027-05-09")?.key).toBe("maes");
    expect(highlightFor("2027-05-10")).toBeNull();
    expect(highlightFor("2027-06-12")?.key).toBe("namorados");
    expect(highlightFor("2027-12-04")?.key).toBe("natal");
    expect(highlightFor("2027-12-25")).toBeNull();
  });
});

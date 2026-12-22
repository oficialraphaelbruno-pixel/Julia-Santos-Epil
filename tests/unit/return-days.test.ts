import { describe, expect, it } from "vitest";
import { returnDaysFor } from "@/lib/return-days";

const services = [
  { id: "axila", return_days: 15 },
  { id: "limpeza", return_days: 60 },
  { id: "virilha", return_days: null },
  { id: "combo", return_days: null },
];
const days = (...ids: string[]) => returnDaysFor(ids, services, 30);

describe("prazo de retorno por procedimento", () => {
  it("usa o prazo do procedimento ou o padrão (combos em 30)", () => {
    expect(days("axila")).toBe(15);
    expect(days("limpeza")).toBe(60);
    expect(days("virilha")).toBe(30);
    expect(days("combo")).toBe(30);
    expect(days()).toBe(30);
  });
  it("com vários no mesmo atendimento, vale o menor", () => {
    expect(days("limpeza", "virilha")).toBe(30);
    expect(days("limpeza", "axila")).toBe(15);
  });
});

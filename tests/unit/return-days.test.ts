import { describe, expect, it } from "vitest";
import { returnDaysFor } from "@/lib/return-days";

const services = [
  { id: "axila", return_days: 15 },
  { id: "limpeza", return_days: 60 },
  { id: "virilha", return_days: null },
  { id: "combo", return_days: null },
];
const combos = [
  { combo_id: "combo", service_id: "axila" },
  { combo_id: "combo", service_id: "virilha" },
];
const days = (...ids: string[]) => returnDaysFor(ids, services, combos, 30);

describe("prazo de retorno por procedimento", () => {
  it("usa o prazo do procedimento ou o padrão", () => {
    expect(days("axila")).toBe(15);
    expect(days("limpeza")).toBe(60);
    expect(days("virilha")).toBe(30);
    expect(days()).toBe(30);
  });
  it("com vários, vale o menor; combo herda dos itens", () => {
    expect(days("limpeza", "virilha")).toBe(30);
    expect(days("limpeza", "axila")).toBe(15);
    expect(days("combo")).toBe(15);
  });
});

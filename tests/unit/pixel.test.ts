import { describe, expect, it } from "vitest";
import { pixelAllowed } from "@/lib/pixel";

describe("onde o Pixel pode rodar", () => {
  it("páginas públicas", () => {
    expect(pixelAllowed("/", "")).toBe(true);
    expect(pixelAllowed("/quiz/combo", "?utm_source=ig&fbclid=x")).toBe(true);
    expect(pixelAllowed("/agendar/julia-santos-epil", "?cupom=ABC")).toBe(true);
  });
  it("nunca em telas com link pessoal ou no painel", () => {
    expect(pixelAllowed("/agendamento/abc123", "")).toBe(false);
    expect(pixelAllowed("/agendar/julia-santos-epil/consultar", "")).toBe(false);
    expect(pixelAllowed("/quiz", "?t=segredo")).toBe(false);
    expect(pixelAllowed("/admin", "")).toBe(false);
  });
});

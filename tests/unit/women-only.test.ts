import { describe, expect, it } from "vitest";
import { looksMaleName, womenOnlyParagraph } from "@/lib/women-only";

describe("atendimento exclusivo para mulheres", () => {
  it("identifica nomes masculinos comuns (com ou sem acento)", () => {
    for (const n of ["João Pedro Silva", "joao", "José Carlos", "Carlos Eduardo", "Luiz", "Thiago Souza", "Antônio"]) expect(looksMaleName(n)).toBe(true);
  });
  it("não barra nomes femininos nem nomes usados pelos dois", () => {
    for (const n of ["Maria João", "Julia Santos", "Andrea Lima", "Alex Souza", "Ariel", "Darci", "Pamela", "Suellen", "Lua", ""]) expect(looksMaleName(n)).toBe(false);
  });
  it("lê o trecho da regra nos Termos de Uso; sem a regra, desliga", () => {
    const terms = "1. Agendamento\nTexto.\n\nO atendimento do studio é exclusivo para mulheres, para preservar a privacidade.\n\n3. Outro";
    expect(womenOnlyParagraph(terms)).toBe("O atendimento do studio é exclusivo para mulheres, para preservar a privacidade.");
    expect(womenOnlyParagraph("Sem essa regra.")).toBeNull();
    expect(womenOnlyParagraph(null)).toBeNull();
  });
});

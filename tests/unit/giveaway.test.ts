import { describe, expect, it } from "vitest";
import { maskedContact, maskedName, parseParticipantList, participantKey } from "@/lib/giveaway";

describe("lista de participantes do sorteio", () => {
  it("entende os formatos comuns e ignora repetidas", () => {
    const r = parseParticipantList(
      ["1. Ana Paula - @anapaula", "Beatriz Souza; (31) 98888-1111", "@carol_m", "Débora Lima @debora.l", "", "ana paula - @AnaPaula", "Fernanda", "- Gabi — @gabi"].join("\n"),
    );
    expect(r.items.map((i) => [i.name, i.contact])).toEqual([
      ["Ana Paula", "@anapaula"],
      ["Beatriz Souza", "(31) 98888-1111"],
      ["@carol_m", "@carol_m"],
      ["Débora Lima", "@debora.l"],
      ["Fernanda", ""],
      ["Gabi", "@gabi"],
    ]);
    expect(r.duplicates).toBe(1);
  });

  it("usa o contato para identificar a mesma pessoa, sem acento e minúsculo", () => {
    expect(participantKey("Júlia", "")).toBe("julia");
    expect(participantKey("Qualquer", "@Bia.Souza")).toBe("@bia.souza");
    expect(participantKey("A", "(31) 98888-1111")).toBe("5531988881111");
    expect(participantKey("B", "5531988881111")).toBe("5531988881111");
  });

  it("ignora linhas sem nome e respeita o limite", () => {
    expect(parseParticipantList("---\n***\n...").items).toHaveLength(0);
    expect(parseParticipantList(Array.from({ length: 20 }, (_, i) => `Pessoa ${i}`).join("\n"), 5).items).toHaveLength(5);
  });
});

describe("nomes protegidos na tela do sorteio", () => {
  it("mostra nome e inicial do sobrenome", () => {
    expect(maskedName("Ana Paula Souza Lima")).toBe("Ana Paula L.");
    expect(maskedName("Beatriz Souza")).toBe("Beatriz S.");
    expect(maskedName("Carol")).toBe("Carol");
  });
  it("esconde parte do contato", () => {
    expect(maskedContact("@anapaula")).toBe("@an•••••");
    expect(maskedContact("(31) 98888-1111")).toBe("(••) •••••-1111");
    expect(maskedContact("")).toBe("");
  });
});

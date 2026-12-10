import { describe, expect, it } from "vitest";
import { parseSuggestion, suggestionSystemPrompt } from "@/lib/faq-suggest-core";
import { faqLinkHref, FAQ_LINK_KEYS, isFaqLinkKey } from "@/lib/faq-links";
import { buildSystemPrompt, parseMelReply } from "@/lib/mel-prompt";

describe("sugestão de FAQ pela IA", () => {
  it("instruções: só com os dados, sem inventar, com lista de links reais", () => {
    const p = suggestionSystemPrompt("DADOS DO TESTE", "Julia Santos Epil");
    expect(p).toContain("SOMENTE as informações");
    expect(p).toContain("Nunca invente");
    expect(p).toContain("[COMPLETAR: ...]");
    expect(p).toContain('"descontos"');
    expect(p).toContain("DADOS DO TESTE");
  });
  it("lê a resposta da IA e descarta link inventado", () => {
    const s = parseSuggestion({ status: "pronta", categoria: "outros", pergunta: "Como consigo desconto?", resposta: "Veja em https://golpe.com os cupons.", link: "site-falso", falta: null });
    expect(s).toMatchObject({ status: "pronta", category: "outros", question: "Como consigo desconto?", link: null });
    expect(s?.answer).not.toContain("http");
  });
  it("'pronta' com [COMPLETAR] vira 'precisa_info'; categoria desconhecida vira 'outros'", () => {
    const s = parseSuggestion({ status: "pronta", categoria: "xyz", pergunta: "Tem estacionamento?", resposta: "Sim, [COMPLETAR: onde]", link: null });
    expect(s).toMatchObject({ status: "precisa_info", category: "outros" });
  });
  it("formato errado retorna null; fora do tema aceita resposta vazia", () => {
    expect(parseSuggestion(null)).toBeNull();
    expect(parseSuggestion({ status: "talvez", pergunta: "a", resposta: "b" })).toBeNull();
    expect(parseSuggestion({ status: "fora_do_tema", pergunta: "", resposta: "" })?.status).toBe("fora_do_tema");
  });
  it("links apontam só para páginas reais do site", () => {
    expect(faqLinkHref("descontos", { slug: "julia" })).toBe("/duvidas#descontos");
    expect(faqLinkHref("termos", { slug: "julia" })).toBe("/termos");
    expect(faqLinkHref("consultar", { slug: "julia" })).toBe("/agendar/julia/consultar");
    expect(faqLinkHref("instagram", { slug: "julia", instagramUrl: null })).toBeNull();
    for (const k of FAQ_LINK_KEYS) expect(isFaqLinkKey(k)).toBe(true);
    expect(isFaqLinkKey("https://x.com")).toBe(false);
  });
  it("Mel: aceita link de apoio válido e ignora inventado", () => {
    expect(parseMelReply('{"resposta":"Cupons chegam por e-mail","respondeu":true,"acoes":["novidades"],"link":"descontos"}')?.link).toBe("descontos");
    expect(parseMelReply('{"resposta":"Oi","respondeu":true,"acoes":[],"link":"http://x"}')?.link).toBeNull();
    const p = buildSystemPrompt({ name: "Mel", businessName: "J", ownerFirstName: "J", personality: null, avoidTopics: null, knowledge: "D", today: "hoje" });
    expect(p).toContain('"link"');
    expect(p).toContain('"descontos"');
  });
});

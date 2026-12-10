import { describe, expect, it } from "vitest";
import { parseReturnAnswers, returnResult, thirdEmail, RETURN_QUIZ } from "@/lib/return-quiz";

const base = { pelos: "cresceu", pele: "otima", impede: "quero", proxima: "repetir" } as const;

describe("quiz de retorno", () => {
  it("valida respostas na ordem das perguntas", () => {
    expect(RETURN_QUIZ).toHaveLength(4);
    expect(parseReturnAnswers(["cresceu", "otima", "tempo", "repetir"])).toEqual({ pelos: "cresceu", pele: "otima", impede: "tempo", proxima: "repetir" });
    expect(parseReturnAnswers(["cresceu", "otima", "tempo"])).toBeNull();
    expect(parseReturnAnswers(["cresceu", "hackear", "tempo", "repetir"])).toBeNull();
    expect(parseReturnAnswers("x")).toBeNull();
  });
  it("quer repetir → agendar o mesmo procedimento", () => {
    const r = returnResult(base);
    expect(r.primary).toBe("agendar_mesmo");
    expect(r.title).toBe("Está na hora do seu próximo horário!");
  });
  it("irritação → sempre falar com a Julia antes (sem orientação de saúde)", () => {
    const r = returnResult({ ...base, pele: "irritacao" });
    expect(r.primary).toBe("whatsapp");
    expect(r.healthNote).toBe(true);
    expect(r.text).toContain("WhatsApp");
  });
  it("valor: indicação só aparece se o programa estiver ligado", () => {
    expect(returnResult({ ...base, impede: "valor" }).showReferral).toBe(false);
    const r = returnResult({ ...base, impede: "valor" }, { referralLabel: "10% de desconto" });
    expect(r.showReferral).toBe(true);
    expect(r.text).toContain("10% de desconto");
  });
  it("e-mail 3: sem respostas é o convite final; com respostas segue o que ela disse", () => {
    const none = thirdEmail("Maria", "Virilha", null);
    expect(none.subject).toBe("Última chamadinha, Maria 💛");
    const tempo = thirdEmail("Maria", "Virilha", { ...base, impede: "tempo" }, { hasWhatsapp: true });
    expect(tempo.subject).toContain("um minutinho");
    expect(tempo.cta).toBe("agendar_mesmo");
    expect(tempo.ctaLabel).toBe("Agendar Virilha");
    const duvida = thirdEmail("Maria", "Virilha", { ...base, impede: "duvida" }, { hasWhatsapp: true });
    expect(duvida.cta).toBe("whatsapp");
    const semWa = thirdEmail("Maria", "Virilha", { ...base, impede: "duvida" }, { hasWhatsapp: false });
    expect(semWa.cta).toBe("agendar");
  });
});

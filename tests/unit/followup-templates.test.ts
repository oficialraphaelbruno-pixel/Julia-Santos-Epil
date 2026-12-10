import { describe, expect, it } from "vitest";
import { FOLLOWUP_TEMPLATES, FOLLOWUP_VARIABLES, thirdTemplateFor } from "@/lib/followup-templates";
import { renderTemplate } from "@/lib/templates";

describe("modelos do Resend (sequência de retorno)", () => {
  it("cada modelo tem um apelido único e só usa variáveis conhecidas", () => {
    const aliases = Object.values(FOLLOWUP_TEMPLATES).map((t) => t.alias);
    expect(new Set(aliases).size).toBe(aliases.length);
    for (const t of Object.values(FOLLOWUP_TEMPLATES)) {
      const used = `${t.subject}${t.title}${t.message}${t.ctaVar}${t.secondaryVar ?? ""}`.match(/\{\{\{([A-Z_]+)\}\}\}/g) ?? [];
      for (const u of used) expect(FOLLOWUP_VARIABLES).toContain(u.slice(3, -3));
    }
  });
  it("sem respostas: convite final", () => {
    expect(thirdTemplateFor(null, { service: "Axilas" }).key).toBe("semQuiz");
  });
  it("irritação vai para o modelo de saúde", () => {
    expect(thirdTemplateFor({ pelos: "cresceu", pele: "irritacao", impede: "valor", proxima: "repetir" }, { service: "Axilas" }).key).toBe("saude");
  });
  it("valor + indicação: texto extra com o prêmio e botão para o mesmo procedimento", () => {
    const t = thirdTemplateFor({ pelos: "aparecendo", pele: "otima", impede: "valor", proxima: "repetir" }, { service: "Axilas", referralLabel: "10% de desconto" });
    expect(t.key).toBe("valor");
    expect(t.extra).toContain("10% de desconto");
    expect(t.sameService).toBe(true);
    expect(t.title).toBe("Ótimo momento para garantir o seu próximo horário");
  });
  it("conhecer outros procedimentos: agenda geral", () => {
    const t = thirdTemplateFor({ pelos: "cresceu", pele: "otima", impede: "tempo", proxima: "outros" }, { service: "Axilas" });
    expect(t.sameService).toBe(false);
    expect(t.extra).toContain("todos os procedimentos");
  });
});

describe("mensagem de aniversário editável", () => {
  it("usa o texto padrão com o primeiro nome", () => {
    expect(renderTemplate("aniversario", { nome: "Maria Silva", empresa: "Studio" })).toContain("Feliz aniversário, Maria!");
  });
  it("usa o texto editado na Comunicação", () => {
    expect(renderTemplate("aniversario", { nome: "Maria Silva", empresa: "Studio" }, { aniversario: "Parabéns, {nome}! Beijos, {empresa}" })).toBe("Parabéns, Maria! Beijos, Studio");
  });
});

import { describe, expect, it } from "vitest";
import { anamneseAlerts, anamneseAnswersSchema, ageFrom, blockingAnswers, HEALTH_QUESTIONS, AESTHETIC_QUESTIONS } from "@/lib/anamnese";

const allNo = Object.fromEntries([...HEALTH_QUESTIONS, ...AESTHETIC_QUESTIONS].map((q) => [q.key, "nao"]));
const base = { ...allNo, sensibilidade: "media", nascimento: "1994-03-08" };

describe("ficha de anamnese", () => {
  it("aceita tudo Não e exige a sensibilidade", () => {
    expect(anamneseAnswersSchema.safeParse(base).success).toBe(true);
    expect(anamneseAnswersSchema.safeParse({ ...allNo }).success).toBe(false);
  });
  it("exige a data de nascimento", () => {
    for (const nascimento of [undefined, "", "2999-01-01", "1800-01-01"]) expect(anamneseAnswersSchema.safeParse({ ...base, nascimento }).success).toBe(false);
  });
  it("Sim com 'Qual' exige o detalhe", () => {
    expect(anamneseAnswersSchema.safeParse({ ...base, alergia: "sim" }).success).toBe(false);
    expect(anamneseAnswersSchema.safeParse({ ...base, alergia: "sim", alergia_qual: "cera de mel" }).success).toBe(true);
  });
  it("Roacutan ou lesões ativas impedem o agendamento online", () => {
    expect(blockingAnswers(base)).toHaveLength(0);
    expect(blockingAnswers({ ...base, roacutan: "sim" }).map((q) => q.key)).toEqual(["roacutan"]);
    expect(blockingAnswers({ ...base, pele: "sim", pele_qual: "ferida" }).map((q) => q.key)).toEqual(["pele"]);
  });
  it("alertas para a profissional", () => {
    expect(anamneseAlerts({ ...base, alergia: "sim", alergia_qual: "cera de mel", gravida: "sim" })).toEqual([
      "Possui alergia a cosméticos, ceras ou medicamentos: cera de mel",
      "Está grávida",
    ]);
  });
  it("idade", () => {
    expect(ageFrom("1990-12-20", "2026-12-15")).toBe(35);
    expect(ageFrom("", "2026-12-15")).toBeNull();
  });
});

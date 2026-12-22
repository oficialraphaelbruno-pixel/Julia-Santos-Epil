import { z } from "zod";

/**
 * Ficha de anamnese (epilação corporal) — mesmas perguntas da ficha em PDF do studio.
 * Usada no agendamento online, no painel e no PDF anexado ao e-mail de confirmação.
 */

export type YesNo = "sim" | "nao";

export interface YesNoQuestion {
  key: string;
  label: string;
  /** Campo "Qual/Quais" que abre quando a resposta é Sim. */
  detail?: string;
  /** Resposta Sim impede o agendamento online (orienta falar com o studio). */
  blocks?: boolean;
  /** Pergunta curta (aparece em grade de duas colunas). */
  short?: boolean;
}

export const HEALTH_QUESTIONS: YesNoQuestion[] = [
  { key: "alergia", label: "Possui alergia a cosméticos, ceras ou medicamentos?", detail: "Qual" },
  { key: "medicamentos", label: "Faz uso de medicamentos contínuos?", detail: "Quais" },
  { key: "roacutan", label: "Usa ou usou recentemente isotretinoína (Roacutan)?", blocks: true },
  { key: "pele", label: "Possui problemas de pele, lesões, feridas ou inflamações?", detail: "Quais", blocks: true },
  { key: "diabetes", label: "Diabetes", short: true },
  { key: "hormonais", label: "Problemas hormonais", short: true },
  { key: "circulatorios", label: "Problemas circulatórios", short: true },
  { key: "epilepsia", label: "Epilepsia", short: true },
  { key: "cancer", label: "Câncer", short: true },
  { key: "queloide", label: "Tendência a queloide", short: true },
  { key: "gravida", label: "Está grávida", short: true },
  { key: "amamentando", label: "Está amamentando", short: true },
];

export const AESTHETIC_QUESTIONS: YesNoQuestion[] = [
  { key: "reacao", label: "Teve alguma reação negativa?", detail: "Qual" },
  { key: "encravados", label: "Costuma ter pelos encravados ou manchas?" },
];

export const METHODS = [
  { key: "cera_quente", label: "Cera quente" },
  { key: "cera_fria", label: "Cera fria" },
  { key: "lamina", label: "Lâmina" },
  { key: "laser", label: "Laser" },
] as const;

export const SENSITIVITY = [
  { key: "baixa", label: "Baixa" },
  { key: "media", label: "Média" },
  { key: "alta", label: "Alta" },
] as const;

/** Orientações importantes (texto da ficha do studio). */
export const GUIDELINES: { text: string; strong?: boolean }[] = [
  { text: "O procedimento é liberado apenas após análise da anamnese." },
  { text: "Respostas negativas indicam liberação do procedimento." },
  { text: "Respostas positivas serão avaliadas pela profissional, podendo haver adaptação ou contraindicação." },
  { text: "O uso de isotretinoína (Roacutan) contraindica o procedimento com cera.", strong: true },
  { text: "Lesões, feridas, inflamações ou doenças de pele ativas impedem a realização do procedimento.", strong: true },
  { text: "Gestantes podem realizar com cautela e produtos adequados." },
  { text: "Na dúvida, o procedimento será adiado visando a segurança da cliente." },
];

export function termText(businessName: string) {
  return `Declaro que todas as informações acima são verdadeiras e estou ciente dos cuidados, riscos e orientações antes e após o procedimento de epilação/depilação realizado pela ${businessName}.`;
}

const yesNo = z.enum(["sim", "nao"], { message: "Responda Sim ou Não" });
const detail = z.string().trim().max(300).optional().default("");

const shape: Record<string, z.ZodTypeAny> = {
  // Obrigatória: é ela que alimenta o cupom e a mensagem de aniversário.
  nascimento: z
    .string({ message: "Informe sua data de nascimento" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe sua data de nascimento")
    .refine((v) => v >= "1900-01-01" && v < new Date().toISOString().slice(0, 10), "Confira a data de nascimento"),
  profissao: z.string().trim().max(80).optional().default(""),
  metodos: z.array(z.enum(["cera_quente", "cera_fria", "lamina", "laser"])).max(4).optional().default([]),
  regioes: z.string().trim().max(300).optional().default(""),
  sensibilidade: z.enum(["baixa", "media", "alta"], { message: "Escolha a sensibilidade da pele" }),
};
for (const q of [...HEALTH_QUESTIONS, ...AESTHETIC_QUESTIONS]) {
  shape[q.key] = yesNo;
  if (q.detail) shape[`${q.key}_qual`] = detail;
}

export const anamneseAnswersSchema = z.object(shape).superRefine((v, ctx) => {
  for (const q of [...HEALTH_QUESTIONS, ...AESTHETIC_QUESTIONS]) {
    if (q.detail && v[q.key] === "sim" && !String(v[`${q.key}_qual`] ?? "").trim()) {
      ctx.addIssue({ code: "custom", path: [`${q.key}_qual`], message: `Conte ${q.detail.toLowerCase()}` });
    }
  }
});

export type AnamneseAnswers = Record<string, string | string[]>;

export const anamneseSubmissionSchema = z.object({
  answers: anamneseAnswersSchema,
  accepted: z.literal(true, { message: "Aceite o termo de responsabilidade" }),
  signedName: z.string().trim().min(3, "Digite seu nome completo").max(160),
});
export type AnamneseSubmission = z.input<typeof anamneseSubmissionSchema>;

/** Perguntas com "Sim" que impedem o agendamento online. */
export function blockingAnswers(a: AnamneseAnswers): YesNoQuestion[] {
  return HEALTH_QUESTIONS.filter((q) => q.blocks && a[q.key] === "sim");
}

/** Respostas "Sim" (para a profissional avaliar), com o detalhe quando houver. */
export function anamneseAlerts(a: AnamneseAnswers): string[] {
  return [...HEALTH_QUESTIONS, ...AESTHETIC_QUESTIONS]
    .filter((q) => a[q.key] === "sim")
    .map((q) => {
      const d = q.detail ? String(a[`${q.key}_qual`] ?? "").trim() : "";
      return `${q.label.replace(/\?$/, "")}${d ? `: ${d}` : ""}`;
    });
}

/** Idade na data de hoje (AAAA-MM-DD). */
export function ageFrom(birth: string, todayKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const [by, bm, bd] = birth.split("-").map(Number);
  const [ty, tm, td] = todayKey.split("-").map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

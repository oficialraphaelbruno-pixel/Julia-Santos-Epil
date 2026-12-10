/**
 * Modelos da sequência de retorno publicados no Resend (a equipe edita os textos lá).
 * O sistema escolhe o modelo e preenche as variáveis {{{...}}}; se um modelo não existir
 * no Resend, o e-mail sai com o texto padrão do sistema (mesmo conteúdo abaixo).
 */
import { BLOCKER_TEXT, returnResult, type BlockerAnswer, type ReturnQuizAnswers } from "@/lib/return-quiz";

export type FollowupTemplateKey = "email1" | "email2" | "semQuiz" | BlockerAnswer | "saude";

export interface FollowupTemplateSpec {
  alias: string;
  name: string;
  subject: string;
  title: string;
  message: string;
  ctaLabel: string;
  /** Variável com o link do botão. */
  ctaVar: string;
  secondaryLabel?: string;
  secondaryVar?: string;
}

/** Variáveis que o sistema sempre envia (todas declaradas em todos os modelos). */
export const FOLLOWUP_VARIABLES = [
  "NOME",
  "EMPRESA",
  "SERVICO",
  "DIAS",
  "TITULO",
  "EXTRA",
  "BOTAO_TEXTO",
  "BOTAO_LINK",
  "LINK_AGENDAR",
  "LINK_QUIZ",
  "LINK_SAIR",
  "RODAPE",
] as const;
export type FollowupVariables = Record<(typeof FOLLOWUP_VARIABLES)[number], string>;

const thanks = "Oi, {{{NOME}}}! Obrigada por responder o quiz. ";
const booking = (k: BlockerAnswer, subject: string): FollowupTemplateSpec => ({
  alias: `retorno-3-${k}`,
  name: `Retorno · E-mail 3 · respondeu: ${LABEL[k]}`,
  subject,
  title: "{{{TITULO}}}",
  message: `${thanks}${BLOCKER_TEXT[k]}{{{EXTRA}}}`,
  ctaLabel: "Escolher meu horário",
  ctaVar: "BOTAO_LINK",
});
const LABEL: Record<BlockerAnswer, string> = {
  tempo: "falta de tempo",
  valor: "valor",
  esqueci: "esqueceu",
  duvida: "tem dúvida",
  quero: "já quer agendar",
};

export const FOLLOWUP_TEMPLATES: Record<FollowupTemplateKey, FollowupTemplateSpec> = {
  email1: {
    alias: "retorno-1",
    name: "Retorno · E-mail 1 · convite (30 dias)",
    subject: "Que tal agendar seu próximo horário, {{{NOME}}}? 💛",
    title: "Que tal agendar seu próximo horário?",
    message:
      "Olá, {{{NOME}}}! Já faz {{{DIAS}}} dias desde o seu último atendimento aqui no {{{EMPRESA}}}. Foi um prazer te receber! 💛\n\nQuando quiser voltar, é só escolher o melhor dia e horário pelo site: é rápido, não precisa criar conta e a confirmação chega por e-mail.",
    ctaLabel: "Agendar meu horário",
    ctaVar: "LINK_AGENDAR",
  },
  email2: {
    alias: "retorno-2-quiz",
    name: "Retorno · E-mail 2 · quiz",
    subject: "{{{NOME}}}, 1 minutinho? Como está a sua pele 💛",
    title: "Como você está desde o último atendimento?",
    message:
      "Oi, {{{NOME}}}! Preparamos um quiz rapidinho, com 4 perguntas, para entender como está a sua pele desde o seu último atendimento ({{{SERVICO}}}).\n\nNo final, você já vê a melhor forma de garantir o seu próximo horário.",
    ctaLabel: "Fazer o quiz (1 minuto)",
    ctaVar: "LINK_QUIZ",
    secondaryLabel: "Prefiro já agendar",
    secondaryVar: "LINK_AGENDAR",
  },
  semQuiz: {
    alias: "retorno-3-sem-quiz",
    name: "Retorno · E-mail 3 · não respondeu o quiz",
    subject: "Última chamadinha, {{{NOME}}} 💛",
    title: "Vamos marcar o seu próximo horário?",
    message:
      "Oi, {{{NOME}}}! A agenda está aberta e vai ser um prazer te receber de novo para {{{SERVICO}}}.\n\nSe preferir, ainda dá tempo de responder o quiz rapidinho: em 4 perguntas a gente entende como está a sua pele e te ajuda a escolher o melhor momento.",
    ctaLabel: "Agendar meu horário",
    ctaVar: "LINK_AGENDAR",
    secondaryLabel: "Responder o quiz (1 minuto)",
    secondaryVar: "LINK_QUIZ",
  },
  tempo: booking("tempo", "{{{NOME}}}, seu horário em um minutinho ⏰"),
  valor: booking("valor", "{{{NOME}}}, separamos isso para você 💛"),
  esqueci: booking("esqueci", "{{{NOME}}}, um lembrete carinhoso ✨"),
  quero: booking("quero", "{{{NOME}}}, faltou só escolher o horário 🗓️"),
  duvida: {
    ...booking("duvida", "{{{NOME}}}, a Julia tira a sua dúvida 💬"),
    ctaLabel: "Falar com a Julia no WhatsApp",
    secondaryLabel: "Prefiro já agendar",
    secondaryVar: "LINK_AGENDAR",
  },
  saude: {
    alias: "retorno-3-saude",
    name: "Retorno · E-mail 3 · contou irritação na pele",
    subject: "{{{NOME}}}, a Julia quer saber como você está 💛",
    title: "Antes do próximo horário, fale com a Julia",
    message: `${thanks}Você contou que teve irritação ou alguma reação. Conte para a Julia pelo WhatsApp como foi: ela vai avaliar com cuidado e te orientar antes do próximo atendimento.`,
    ctaLabel: "Falar com a Julia no WhatsApp",
    ctaVar: "BOTAO_LINK",
    secondaryLabel: "Prefiro já agendar",
    secondaryVar: "LINK_AGENDAR",
  },
};

/** Qual modelo do e-mail 3 usar e o que muda nele conforme as respostas. */
export function thirdTemplateFor(
  a: ReturnQuizAnswers | null,
  opts: { referralLabel?: string | null; service: string },
): { key: FollowupTemplateKey; title: string; extra: string; buttonText: string; sameService: boolean } {
  if (!a) return { key: "semQuiz", title: "", extra: "", buttonText: "", sameService: true };
  const r = returnResult(a, opts);
  const extra = r.text.startsWith(BLOCKER_TEXT[a.impede]) ? r.text.slice(BLOCKER_TEXT[a.impede].length) : "";
  if (r.healthNote) return { key: "saude", title: r.title, extra: "", buttonText: "", sameService: true };
  const same = r.primary === "agendar_mesmo";
  return {
    key: a.impede,
    title: r.title,
    extra,
    buttonText: same ? `Agendar ${opts.service}` : "Ver horários livres",
    sameService: same,
  };
}

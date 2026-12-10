/**
 * Quiz de retorno (e-mail 2 da sequência de follow-up) e a mensagem do e-mail 3,
 * escolhida a partir das respostas. Sem promessas de resultado nem orientação de saúde:
 * irritação/reação sempre leva a falar com a Julia antes de agendar.
 */

export type HairAnswer = "cresceu" | "aparecendo" | "lisinho";
export type SkinAnswer = "otima" | "sensivel" | "irritacao";
export type BlockerAnswer = "tempo" | "valor" | "esqueci" | "duvida" | "quero";
export type NextAnswer = "repetir" | "outros" | "decidindo";

export interface ReturnQuizAnswers {
  pelos: HairAnswer;
  pele: SkinAnswer;
  impede: BlockerAnswer;
  proxima: NextAnswer;
}

export interface ReturnQuizQuestion<K extends keyof ReturnQuizAnswers = keyof ReturnQuizAnswers> {
  key: K;
  question: (service: string) => string;
  options: { value: ReturnQuizAnswers[K]; label: (service: string) => string; emoji: string }[];
}

export const RETURN_QUIZ: ReturnQuizQuestion[] = [
  {
    key: "pelos",
    question: () => "Como estão os pelos desde o seu último atendimento?",
    options: [
      { value: "cresceu", label: () => "Já voltaram a crescer", emoji: "🌱" },
      { value: "aparecendo", label: () => "Estão começando a aparecer", emoji: "🌿" },
      { value: "lisinho", label: () => "Ainda está tudo lisinho", emoji: "✨" },
    ],
  },
  {
    key: "pele",
    question: () => "E a sua pele, como ficou depois do atendimento?",
    options: [
      { value: "otima", label: () => "Ótima, macia e sem incômodo", emoji: "💛" },
      { value: "sensivel", label: () => "Ficou um pouco sensível nos primeiros dias", emoji: "🌸" },
      { value: "irritacao", label: () => "Tive irritação ou alguma reação", emoji: "🩹" },
    ],
  },
  {
    key: "impede",
    question: () => "O que mais pesa na hora de agendar de novo?",
    options: [
      { value: "tempo", label: () => "Encontrar um horário na correria", emoji: "⏰" },
      { value: "valor", label: () => "O valor", emoji: "💰" },
      { value: "esqueci", label: () => "Acabei esquecendo", emoji: "🙈" },
      { value: "duvida", label: () => "Tenho uma dúvida antes", emoji: "💬" },
      { value: "quero", label: () => "Nada! Quero agendar", emoji: "🗓️" },
    ],
  },
  {
    key: "proxima",
    question: () => "Para a próxima sessão, você quer…",
    options: [
      { value: "repetir", label: (s) => `Repetir ${s}`, emoji: "🔁" },
      { value: "outros", label: () => "Conhecer outros procedimentos", emoji: "🌟" },
      { value: "decidindo", label: () => "Ainda estou decidindo", emoji: "🤔" },
    ],
  },
];

/** Valida as respostas vindas do navegador (lista de valores na ordem das perguntas). */
export function parseReturnAnswers(raw: unknown): ReturnQuizAnswers | null {
  if (!Array.isArray(raw) || raw.length !== RETURN_QUIZ.length) return null;
  const out: Record<string, string> = {};
  for (const [i, q] of RETURN_QUIZ.entries()) {
    const v = raw[i];
    if (!q.options.some((o) => o.value === v)) return null;
    out[q.key] = v as string;
  }
  return out as unknown as ReturnQuizAnswers;
}

export interface ReturnResult {
  title: string;
  text: string;
  /** Ação principal: agendar (com o procedimento já escolhido ou não) ou falar no WhatsApp. */
  primary: "agendar_mesmo" | "agendar" | "whatsapp";
  showReferral: boolean;
  healthNote: boolean;
}

export const HAIR_TITLE: Record<HairAnswer, string> = {
  cresceu: "Está na hora do seu próximo horário!",
  aparecendo: "Ótimo momento para garantir o seu próximo horário",
  lisinho: "Que bom que você está gostando do resultado!",
};

export const BLOCKER_TEXT: Record<BlockerAnswer, string> = {
  tempo: "Agendar pelo site leva um minutinho e mostra só os horários livres de verdade. Você escolhe o que encaixa na sua rotina e recebe a confirmação por e-mail.",
  valor: "Os cupons do studio chegam primeiro por e-mail para quem está inscrita nas novidades, como você. Fique de olho na sua caixa de entrada.",
  esqueci: "A gente te ajuda a lembrar: agende agora e receba a confirmação por e-mail, sem precisar criar conta.",
  duvida: "Fale com a Julia pelo WhatsApp: ela tira a sua dúvida com todo o cuidado antes de você agendar.",
  quero: "Faltou só escolher o dia e o horário. É rapidinho!",
};

/** Resultado mostrado no fim do quiz e base do e-mail 3. */
export function returnResult(a: ReturnQuizAnswers, opts: { referralLabel?: string | null } = {}): ReturnResult {
  const healthNote = a.pele === "irritacao";
  let text = BLOCKER_TEXT[a.impede];
  if (a.impede === "valor" && opts.referralLabel) {
    text += ` E indicando uma amiga, você ganha ${opts.referralLabel} no próximo agendamento.`;
  }
  if (a.proxima === "outros") text += " Na hora de agendar, você vê todos os procedimentos com valor e duração.";
  const primary: ReturnResult["primary"] = healthNote || a.impede === "duvida" ? "whatsapp" : a.proxima === "repetir" ? "agendar_mesmo" : "agendar";
  return {
    title: healthNote ? "Antes do próximo horário, fale com a Julia" : HAIR_TITLE[a.pelos],
    text: healthNote
      ? "Você contou que teve irritação ou alguma reação. Conte para a Julia pelo WhatsApp como foi: ela vai avaliar com cuidado e te orientar antes do próximo atendimento."
      : text,
    primary,
    showReferral: a.impede === "valor" && Boolean(opts.referralLabel),
    healthNote,
  };
}

export interface ThirdEmail {
  subject: string;
  title: string;
  message: string;
  ctaLabel: string;
  cta: "agendar_mesmo" | "agendar" | "whatsapp" | "quiz";
}

/** E-mail 3: usa as respostas do quiz; sem respostas, um convite final com o quiz ainda disponível. */
export function thirdEmail(first: string, service: string, a: ReturnQuizAnswers | null, opts: { referralLabel?: string | null; hasWhatsapp: boolean } = { hasWhatsapp: true }): ThirdEmail {
  if (!a) {
    return {
      subject: `Última chamadinha, ${first} 💛`,
      title: "Vamos marcar o seu próximo horário?",
      message: `Oi, ${first}! A agenda está aberta e vai ser um prazer te receber de novo para ${service}.\n\nSe preferir, ainda dá tempo de responder o quiz rapidinho: em 4 perguntas a gente entende como está a sua pele e te ajuda a escolher o melhor momento.`,
      ctaLabel: "Agendar meu horário",
      cta: "agendar_mesmo",
    };
  }
  const r = returnResult(a, opts);
  const wa = r.primary === "whatsapp" && opts.hasWhatsapp;
  const subjects: Record<BlockerAnswer, string> = {
    tempo: `${first}, seu horário em um minutinho ⏰`,
    valor: `${first}, separamos isso para você 💛`,
    esqueci: `${first}, um lembrete carinhoso ✨`,
    duvida: `${first}, a Julia tira a sua dúvida 💬`,
    quero: `${first}, faltou só escolher o horário 🗓️`,
  };
  return {
    subject: r.healthNote ? `${first}, a Julia quer saber como você está 💛` : subjects[a.impede],
    title: r.title,
    message: `Oi, ${first}! Obrigada por responder o quiz. ${r.text}`,
    ctaLabel: wa ? "Falar com a Julia no WhatsApp" : r.primary === "agendar_mesmo" ? `Agendar ${service}` : "Ver horários livres",
    cta: wa ? "whatsapp" : r.primary === "whatsapp" ? "agendar" : r.primary,
  };
}

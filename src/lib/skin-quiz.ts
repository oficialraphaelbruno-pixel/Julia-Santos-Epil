/**
 * Quiz "Descubra se sua pele está pronta para a epilação".
 * Textos, opções, pontuação e resultados trazidos do material criado no Lovable
 * (sua-pele-pronta.lovable.app). Regra: >= 70% "pronta", >= 40% "no caminho", senão "pedindo cuidado".
 */

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  scores: number[];
}

export const QUIZ_QUESTIONS: QuizQuestion[] = [
  { id: 1, question: "Com que frequência você usa lâmina?", options: ["Sempre", "Às vezes", "Quase nunca", "Nunca uso"], scores: [0, 1, 2, 3] },
  { id: 2, question: "Sua pele costuma ficar sensível após a epilação?", options: ["Sempre", "Às vezes", "Raramente", "Nunca"], scores: [0, 1, 2, 3] },
  { id: 3, question: "Você mantém a pele hidratada no dia a dia?", options: ["Todos os dias", "Algumas vezes na semana", "Raramente", "Nunca"], scores: [3, 2, 1, 0] },
  {
    id: 4,
    question: "Antes da epilação, você evita sol e produtos com ácido?",
    options: ["Sim, sempre", "Às vezes", "Não sabia que precisava", "Nunca evitei"],
    scores: [3, 2, 1, 0],
  },
  {
    id: 5,
    question: "Você já teve irritação, foliculite ou manchas após epilar?",
    options: ["Sim, com frequência", "Já tive algumas vezes", "Raramente", "Nunca"],
    scores: [0, 1, 2, 3],
  },
  { id: 6, question: "O que você mais busca ao epilar a pele?", options: ["Pele lisa e bonita", "Menos desconforto", "Segurança para a pele", "Tudo isso"], scores: [2, 2, 2, 3] },
  { id: 7, question: "Você sabia que a epilação com cera, quando bem feita, ajuda na saúde da pele?", options: ["Sim", "Já ouvi falar", "Não sabia"], scores: [3, 2, 1] },
  { id: 8, question: "Você faria um procedimento focado em cuidado, conforto e autoestima?", options: ["Com certeza", "Talvez", "Preciso de mais informações"], scores: [3, 2, 1] },
];

export type QuizResult = "ready" | "evolving" | "needs_care";

export const QUIZ_RESULTS: Record<QuizResult, { label: string; description: string; highlight: string }> = {
  needs_care: {
    label: "Sua pele está pedindo mais cuidado",
    description:
      "Sua pele está pedindo mais cuidado antes da epilação. O uso frequente da lâmina, a falta de hidratação e a presença de foliculite indicam que sua pele pode estar sensibilizada. Isso não é um problema, é apenas um sinal de que ela precisa de atenção profissional e dos cuidados certos. Com uma epilação feita de forma correta e orientada, é possível reduzir irritações, melhorar o aspecto da pele e recuperar o conforto no dia a dia.",
    highlight: "O primeiro passo é escolher um cuidado que respeite sua pele.",
  },
  evolving: {
    label: "Sua pele está no caminho certo",
    description:
      "Sua pele está no caminho certo, mas ainda pode evoluir. Alguns hábitos, como alternar métodos e hidratar de forma irregular, podem impactar diretamente no resultado da epilação. Pequenos ajustes fazem toda a diferença para conquistar uma pele mais uniforme, confortável e saudável. Com orientação profissional, sua epilação pode se tornar mais segura e com resultados muito melhores ao longo do tempo.",
    highlight: "Cuidar da pele também é um ato de autocuidado.",
  },
  ready: {
    label: "Sua pele está pronta",
    description:
      "Sua pele está pronta para uma epilação de excelência. Você já mantém hábitos que favorecem uma pele saudável, como hidratação regular e cuidados antes da epilação. Isso contribui para resultados mais bonitos, confortáveis e duradouros. Com uma profissional especializada, sua epilação vai além da remoção de pelos: ela se torna um cuidado completo com sua pele e sua autoestima.",
    highlight: "Continue priorizando o cuidado que sua pele merece.",
  },
};

/** Respostas = índice da opção escolhida em cada pergunta. Devolve null se estiver incompleto ou inválido. */
export function scoreQuiz(answers: unknown): { result: QuizResult; percent: number } | null {
  if (!Array.isArray(answers) || answers.length !== QUIZ_QUESTIONS.length) return null;
  let total = 0;
  let max = 0;
  for (const [i, q] of QUIZ_QUESTIONS.entries()) {
    const a = answers[i];
    if (!Number.isInteger(a) || a < 0 || a >= q.options.length) return null;
    total += q.scores[a];
    max += Math.max(...q.scores);
  }
  const percent = Math.round((total / max) * 100);
  return { result: percent >= 70 ? "ready" : percent >= 40 ? "evolving" : "needs_care", percent };
}

/** Origem do link (ex.: ?origem=instagram), só letras/números/-/_ e até 40 caracteres. */
export function cleanSource(raw: unknown): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase().slice(0, 40);
  return /^[a-z0-9_-]+$/.test(s) ? s : null;
}

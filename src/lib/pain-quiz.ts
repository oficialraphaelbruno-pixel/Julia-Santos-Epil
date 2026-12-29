/**
 * Quizzes de campanha (/quiz/<tema>): tocam no incômodo, tranquilizam a cada resposta e levam ao agendamento.
 * Preços, duração, cupom e regras da fidelidade chegam do painel; aqui não há valor fixo.
 */
export interface PainOption {
  label: string;
  /** Fala de acolhimento mostrada logo depois da escolha. */
  reply: string;
}
export interface PainQuestion {
  title: string;
  options: PainOption[];
}
export interface PainQuiz {
  slug: string;
  eyebrow: string;
  headline: string;
  lead: string;
  start: string;
  questions: PainQuestion[];
  /** Resultado conforme a resposta da última pergunta (mesma ordem das opções). */
  results: { title: string; text: string }[];
  steps: string[];
  offer: string | null;
  cta: string;
}

export interface QuizFacts {
  welcome: { code: string; label: string } | null;
  facial: { price: string; duration: string } | null;
  combos: { name: string; price: string }[];
  loyalty: { required: number; reward: string; validDays: number | null; startDate: string; started: boolean } | null;
}

export const QUIZ_SLUGS = ["depilacao", "limpeza-de-pele", "combo", "fidelidade"] as const;
export type QuizSlug = (typeof QUIZ_SLUGS)[number];

const o = (label: string, reply: string): PainOption => ({ label, reply });
const firstTime = (f: QuizFacts) => (f.welcome ? `Primeira vez no studio? Use o cupom ${f.welcome.code}: ${f.welcome.label}.` : null);

export function buildPainQuiz(slug: string, f: QuizFacts): PainQuiz | null {
  if (slug === "depilacao")
    return {
      slug,
      eyebrow: "Depilação com cera",
      headline: "Você adia a depilação por medo, vergonha ou porque a pele irrita?",
      lead: "Responda 5 perguntas, sem julgamento. No fim, mostramos como deixar esse momento mais tranquilo para você.",
      start: "Quero me sentir tranquila",
      questions: [
        { title: "Surgiu um passeio de última hora. O que passa pela sua cabeça?", options: [
          o("“E agora? Não me depilei…”", "Quem nunca? Com a depilação em dia, o convite deixa de virar preocupação."),
          o("Corro para a lâmina", "Resolve na pressa, mas o pelo volta logo. A cera tira pela raiz e o resultado dura mais."),
          o("Escolho uma roupa que esconda", "Você merece escolher a roupa pelo que gosta, e não pelo que precisa esconder."),
          o("Estou sempre em dia", "Que ótimo! Vamos ver como manter isso com ainda mais conforto."),
        ] },
        { title: "Depois de se depilar em casa, como a sua pele costuma ficar?", options: [
          o("Irritada ou com bolinhas", "Isso incomoda muito. Lâmina frequente costuma irritar. Conte isso antes do atendimento para receber as orientações certas."),
          o("Com pelos encravados", "É comum e tem cuidado: pele limpa, hidratada e sem esfregar logo depois. Você recebe essa orientação."),
          o("Áspera em poucos dias", "A lâmina corta só na superfície. A cera remove pela raiz, por isso a pele fica lisa por mais tempo."),
          o("Fica tudo bem", "Sinal de que a sua pele se adapta bem. A cera pode dar um intervalo maior entre um cuidado e outro."),
        ] },
        { title: "Quando pensa em depilar a virilha com alguém, o que você sente?", options: [
          o("Vergonha", "É o sentimento mais comum, e tudo bem. O atendimento é exclusivo para mulheres, com privacidade e sem comentários sobre o seu corpo."),
          o("Medo da dor", "A sensibilidade varia, e com regularidade costuma ficar mais confortável. Você pode avisar a qualquer momento se precisar de uma pausa."),
          o("Receio com a higiene", "Pergunte o que quiser sobre os cuidados. Você tem o direito de se sentir segura."),
          o("Vou tranquila", "Que bom! Então é só escolher o seu horário."),
        ] },
        { title: "Há quanto tempo você quer marcar e vai deixando para depois?", options: [
          o("Há semanas", "Marcar agora leva poucos minutos, e você escolhe o dia e o horário."),
          o("Há meses", "Sem culpa. O primeiro passo é o mais difícil, e ele pode ser hoje."),
          o("Nunca fiz com cera", "Toda primeira vez dá um friozinho. Avise que é a sua estreia: o atendimento segue no seu tempo."),
          o("Faço com frequência", "Ótimo! A regularidade, a cada 15 a 30 dias, ajuda no conforto e no resultado."),
        ] },
        { title: "O que mais te trava hoje?", options: [
          o("A dor", "Vamos falar sobre isso."),
          o("A vergonha", "Vamos falar sobre isso."),
          o("A irritação na pele", "Vamos falar sobre isso."),
          o("A correria", "Vamos falar sobre isso."),
        ] },
      ],
      results: [
        { title: "O medo da dor não precisa decidir por você", text: "Cada pele sente de um jeito. Chegue com a pele limpa e seca, avise sobre a sua sensibilidade e peça uma pausa sempre que precisar." },
        { title: "Aqui você pode ficar à vontade", text: "É um espaço só para mulheres, pensado para você se sentir confortável e respeitada. Para a Julia, é um cuidado, não um julgamento." },
        { title: "A sua pele merece mais cuidado e menos pressa", text: "Informe alergias e irritações antes do atendimento. Depois, você recebe as orientações para a pele se recuperar bem." },
        { title: "Cabe na sua rotina", text: "O agendamento é online: você escolhe o horário, recebe a confirmação e o lembrete." },
      ],
      steps: ["Você escolhe o procedimento e o horário pelo site", "Informa alergias e sensibilidades", "É atendida com privacidade, no seu tempo", "Recebe os cuidados para depois"],
      offer: firstTime(f),
      cta: "Agendar sem medo",
    };
  if (slug === "limpeza-de-pele")
    return {
      slug,
      eyebrow: "Limpeza de pele",
      headline: "Você se olha no espelho e sente que a pele anda cansada?",
      lead: "Cravos, oleosidade, textura… 5 perguntas rápidas para entender o que incomoda e por onde começar.",
      start: "Quero cuidar da minha pele",
      questions: [
        { title: "Quando você olha a pele de perto, o que mais aparece?", options: [
          o("Cravos", "É uma das queixas mais comuns. Só não vale espremer em casa: machuca e pode marcar."),
          o("Oleosidade e brilho", "Conte o seu tipo de pele no atendimento, para o cuidado ser o certo para você."),
          o("Aspereza e aparência opaca", "Rotina corrida cobra da pele. Um momento de atenção faz parte do autocuidado."),
          o("Espinhas", "Atenção: se a acne estiver muito inflamada ou houver feridas, avise antes. Pode ser melhor esperar."),
        ] },
        { title: "O que você já fez para tentar resolver?", options: [
          o("Espremi em casa", "Quase todo mundo já fez. Da próxima vez, segure a mão: a pele agradece."),
          o("Esfoliei com força", "Esfregar demais irrita. Antes da limpeza, evite esfoliação agressiva."),
          o("Testei produtos da internet", "Anote o que usa, principalmente ácidos, e informe antes do atendimento."),
          o("Ainda nada", "Começar com orientação é um ótimo caminho."),
        ] },
        { title: "Você se esconde atrás da maquiagem ou do filtro?", options: [
          o("Quase sempre", "Sentir-se bem sem precisar esconder faz diferença. Comece com um cuidado de cada vez."),
          o("Às vezes", "Tem dia que a pele pede socorro. Reserve um momento só para ela."),
          o("Não, mas quero melhorar", "Cuidar antes de incomodar é sempre uma boa escolha."),
        ] },
        { title: "Na rotina, você usa protetor solar?", options: [
          o("Todos os dias", "Perfeito! Ele é ainda mais importante depois da limpeza."),
          o("Só no sol forte", "Vale usar diariamente, FPS 30 ou mais, principalmente depois do procedimento."),
          o("Quase nunca", "Este é um bom momento para começar: FPS 30 ou mais, todo dia."),
        ] },
        { title: "Qual é o seu maior receio na limpeza de pele?", options: [
          o("Doer", "Vamos falar sobre isso."),
          o("Ficar vermelha depois", "Vamos falar sobre isso."),
          o("Piorar as espinhas", "Vamos falar sobre isso."),
          o("Não ter tempo", "Vamos falar sobre isso."),
        ] },
      ],
      results: [
        { title: "No seu tempo, com cuidado", text: "Pode haver algum desconforto em pontos mais sensíveis. Fale durante o atendimento: o ritmo respeita você." },
        { title: "Planeje o dia e fique tranquila", text: "Pode ficar alguma sensibilidade. Evite sol forte, calor e maquiagem nas primeiras horas, e não marque na véspera de um evento importante." },
        { title: "Segurança em primeiro lugar", text: "Informe acne inflamada, feridas, medicamentos e procedimentos recentes. Assim dá para avaliar o melhor momento." },
        { title: "Um horário só seu", text: f.facial ? `Reserve ${f.facial.duration} para você e escolha o dia pelo site.` : "Escolha o dia e o horário pelo site." },
      ],
      steps: ["Compareça de preferência sem maquiagem", "Informe tipo de pele, alergias, remédios e produtos", "Depois: não esprema e use protetor solar", "Evite ácidos e esfoliantes por 48 horas"],
      offer: [f.facial ? `Limpeza de Pele: ${f.facial.price}, com duração de ${f.facial.duration}.` : null, firstTime(f)].filter(Boolean).join(" ") || null,
      cta: "Agendar minha limpeza de pele",
    };
  if (slug === "combo")
    return {
      slug,
      eyebrow: "Combos",
      headline: "Depila uma área e a outra fica para depois?",
      lead: "Veja se um combo faz sentido para você: 4 perguntas e a resposta na hora.",
      start: "Quero resolver de uma vez",
      questions: [
        { title: "Já saiu de um atendimento lembrando de outra área?", options: [
          o("Sempre", "Aí vem outra ida, outro horário, outro trajeto. No combo, você resolve no mesmo horário."),
          o("Algumas vezes", "Vale pensar no conjunto antes de marcar."),
          o("Não, faço uma área só", "Tudo certo! O combo é para quando fizer sentido."),
        ] },
        { title: "Como está a sua agenda?", options: [
          o("Corrida", "Um horário só economiza o seu tempo."),
          o("Aperto e encaixo", "Escolha online o horário que cabe na sua semana."),
          o("Tranquila", "Ótimo! Então aproveite o momento de cuidado com calma."),
        ] },
        { title: "Quais áreas você costuma querer juntas?", options: [
          o("Axilas e virilha", "Essa dupla tem combo."),
          o("Virilha e bumbum", "Essa dupla também tem combo."),
          o("Várias áreas", "Dá para somar procedimentos no mesmo agendamento."),
        ] },
        { title: "O que mais pesa na sua decisão?", options: [
          o("Preço", "Vamos falar sobre isso."),
          o("Tempo", "Vamos falar sobre isso."),
          o("Ficar muito tempo em atendimento", "Vamos falar sobre isso."),
        ] },
      ],
      results: [
        { title: "Preço claro antes de confirmar", text: "No site você vê o valor de cada opção antes de agendar. Compare e escolha sem surpresa." },
        { title: "Uma ida, várias áreas", text: "Junte o que precisa em um só horário e saia com tudo em dia." },
        { title: "Você vê a duração antes", text: "Cada opção mostra o tempo previsto. E você pode pedir uma pausa quando quiser." },
      ],
      steps: ["Escolha o combo ou some os procedimentos", "Veja o valor e a duração antes de confirmar", "Escolha o dia e o horário", "Seja atendida com privacidade"],
      offer: [f.combos.length ? f.combos.map((c) => `${c.name}: ${c.price}`).join(" · ") + "." : null, firstTime(f)].filter(Boolean).join(" ") || null,
      cta: "Escolher meu combo",
    };
  if (slug === "fidelidade" && f.loyalty) {
    const l = f.loyalty;
    const start = l.startDate.split("-").reverse().join("/");
    const valid = l.validDays ? ` Depois de completar o cartão, o presente vale por ${l.validDays} dias.` : "";
    return {
      slug,
      eyebrow: "Cartão Fidelidade",
      headline: "Você cuida de todo mundo. Quando é que o cuidado volta para você?",
      lead: "4 perguntas para descobrir como a sua constância pode virar presente.",
      start: "Quero ganhar o meu",
      questions: [
        { title: "Quantas vezes você deixou o seu cuidado para o fim da lista?", options: [
          o("Muitas", "Você não está sozinha. Que tal colocar o seu horário na agenda como compromisso?"),
          o("Algumas", "A constância fica mais fácil quando existe um motivo a mais."),
          o("Quase nunca", "Então você já está no caminho do presente!"),
        ] },
        { title: "E cartãozinho de papel de fidelidade?", options: [
          o("Sempre perco", "Aqui não tem papel: os carimbos são contados automaticamente."),
          o("Esqueço em casa", "Sem problema: é automático, e você consulta pelo site."),
          o("Nem pego", "Desta vez não precisa fazer nada além de se cuidar."),
        ] },
        { title: "De quanto em quanto tempo você quer se cuidar?", options: [
          o("A cada 15 a 30 dias", "É o intervalo recomendado para a cera. Os carimbos vêm naturalmente."),
          o("Uma vez por mês", "Ótimo ritmo: cada atendimento concluído vale 1 carimbo."),
          o("Só quando lembro", "O site envia a confirmação e o lembrete, e o convite para voltar pode chegar por e-mail."),
        ] },
        { title: "O que te faria voltar?", options: [
          o("Ganhar um presente", "Vamos falar sobre isso."),
          o("Me sentir bem cuidada", "Vamos falar sobre isso."),
          o("Praticidade", "Vamos falar sobre isso."),
        ] },
      ],
      results: [
        { title: `A cada ${l.required} atendimentos, 1 ${l.reward} de presente`, text: `Você ganha o presente no ${l.required + 1}º.${valid}` },
        { title: "Cuidado que reconhece você", text: `O atendimento é acolhedor e exclusivo para mulheres, e a sua constância vale 1 ${l.reward} a cada ${l.required} atendimentos.${valid}` },
        { title: "Sem papel e sem complicação", text: `Os carimbos entram sozinhos a cada atendimento concluído.${valid}` },
      ],
      steps: [
        l.started ? "Cada atendimento concluído vale 1 carimbo" : `A partir de ${start}, cada atendimento concluído vale 1 carimbo`,
        "Vários procedimentos no mesmo dia contam como 1",
        `Com ${l.required} carimbos, o presente é seu: ${l.reward}`,
        "Acompanhe o seu cartão pelo site",
      ],
      offer: firstTime(f),
      cta: "Começar meu cartão",
    };
  }
  return null;
}

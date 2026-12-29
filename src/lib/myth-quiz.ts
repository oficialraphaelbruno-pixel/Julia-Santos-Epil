/** Quiz "Mito ou verdade?" (anúncios e Stories). As orientações seguem os cuidados cadastrados pelo studio. */
export interface MythQuestion {
  statement: string;
  truth: boolean;
  why: string;
}

export const MYTH_QUESTIONS: MythQuestion[] = [
  { statement: "Depilar com cera faz o pelo nascer mais grosso.", truth: false, why: "A cera tira o pelo pela raiz e não muda a espessura dele. O pelo novo nasce com a ponta fina e costuma parecer mais macio." },
  { statement: "Com cera, a pele fica lisa por mais tempo do que com lâmina.", truth: true, why: "A lâmina só corta o pelo na superfície. A cera remove pela raiz, por isso o resultado dura mais." },
  { statement: "Posso usar lâmina entre uma sessão e outra sem problema.", truth: false, why: "A lâmina atrapalha a sessão seguinte. Depois de usar, espere de 8 a 10 dias para a cera aderir bem." },
  { statement: "Passar creme ou óleo antes ajuda na depilação.", truth: false, why: "O ideal é chegar com a pele limpa e seca, sem creme, óleo ou desodorante na região." },
  { statement: "Sol e bronzeamento antes da sessão podem atrapalhar.", truth: true, why: "Pele exposta ao sol fica mais sensível. Evite sol e bronzeamento antes do procedimento." },
  { statement: "Toda sessão dói igual à primeira.", truth: false, why: "A sensibilidade varia de pessoa para pessoa, mas com regularidade a experiência costuma ficar mais confortável." },
  { statement: "É importante avisar sobre alergia, irritação ou pele sensível.", truth: true, why: "Essa informação ajuda a cuidar da sua pele com mais segurança. Conte antes do atendimento." },
];

export function mythResult(hits: number, total = MYTH_QUESTIONS.length) {
  if (hits >= total - 1) return { title: "Você manda muito bem! ✨", text: "Já sabe cuidar da pele. Agora é só reservar o seu momento." };
  if (hits >= Math.ceil(total / 2)) return { title: "Quase lá! 💛", text: "Alguns mitos ainda enganam muita gente. No studio você recebe orientação antes e depois do atendimento." };
  return { title: "Que bom que você veio! 🌷", text: "Muita coisa que se ouve por aí é mito. No studio você é orientada em cada etapa, sem pressa." };
}

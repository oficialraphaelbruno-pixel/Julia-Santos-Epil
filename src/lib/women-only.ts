/**
 * Atendimento exclusivo para mulheres: identifica nomes masculinos comuns no
 * agendamento online. Só nomes claramente masculinos entram na lista; nomes
 * usados por mulheres e homens (ex.: Alex, Ariel, Darci, Andrea) ficam de fora,
 * para não barrar clientes mulheres por engano.
 */

const MALE_FIRST_NAMES = new Set(
  `
abel abilio abner abraao adailton adalberto adao ademar ademir adilson adolfo adriano afonso agenor agostinho aguinaldo airton alan alberto albino alceu alcides aldo aldair alecio alessandro alexandre alexsandro alfredo alisson almir altair aluisio alvaro amadeu amaro americo anderson andre angelo anselmo antenor antonio arlindo armando arnaldo arthur artur assis augusto aurelio benedito benicio benjamin bento bernardo bruno caetano caio calebe camilo carlos cassiano cassio celio celso cesar cicero claudemir claudio clayton cleber cleiton cleberson cristiano cristovao daniel danilo davi david davidson denilson deivid diego diogo dirceu domingos donizete douglas edmilson edgar edilson edinaldo edivaldo edmundo edson eduardo elias eliseu elton emanuel emerson enzo erick erico ernesto esdras estevao eugenio euclides evandro everaldo everton expedito fabiano fabio fabricio felipe felix fernando filipe flavio francisco frederico gabriel gaspar geovane gerson gervasio gilberto gilmar gilson giovanni giovani gonzalo gregorio guilherme gustavo heitor helio henrique heraldo hercules hermes hugo humberto icaro igor inacio irineu isaac isaias ismael italo ivan ivanildo jaime jair jairo jardel jean jefferson jeferson jesse joao joaquim joel jonas jonatan jonathan jorge josafa jose josue juan juarez julio juliano junior juscelino kaio kaique kevin laercio lauro leandro leo leonardo leonel levi lincoln lindomar lorenzo luan lucas luciano lucio luis luiz manoel manuel marcelo marcio marco marcos mario marlon mateus matheus matias mauricio mauro max maximiliano micael miguel milton moacir moises murilo natan nathan nelson nestor newton nicolas nilson nilton noel norberto octavio olavo orlando osmar osvaldo oswaldo otavio otto pablo patrick paulo pedro pietro rafael raimundo ramon raul reginaldo reinaldo renan renato ricardo rivaldo roberto robson rodolfo rodrigo rogerio romario romeu ronaldo rubens ruan rui samuel sandro saulo sebastiao sergio severino silvio sidnei sidney thiago tiago tomas tomaz ubiratan valdemar valdir valmir vanderlei vicente victor vinicius virgilio vitor wagner waldir walter washington wellington wesley willian william wilson yago yuri zacarias zeca
`
    .trim()
    .split(/\s+/),
);

/** Primeiro nome sem acentos e em minúsculas. */
export function normalizedFirstName(fullName: string): string {
  return (fullName ?? "")
    .trim()
    .split(/\s+/)[0]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

/** true quando o primeiro nome é claramente masculino. */
export function looksMaleName(fullName: string): boolean {
  const first = normalizedFirstName(fullName);
  return first.length > 1 && MALE_FIRST_NAMES.has(first);
}

/**
 * Trecho dos Termos de Uso (cadastrados no painel) que fala do atendimento
 * exclusivo para mulheres. null = os termos não têm essa regra (recurso desligado).
 */
export function womenOnlyParagraph(terms: string | null | undefined): string | null {
  if (!terms) return null;
  const parts = terms
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.find((p) => /exclusiv[oa] para mulheres/i.test(p)) ?? null;
}

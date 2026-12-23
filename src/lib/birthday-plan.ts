/**
 * Datas da campanha de aniversário, todos os meses a partir de janeiro/2027:
 * aviso no começo do mês, lembrete na semana e reforço.
 */
const FIRST_MONTH = "2027-01";

export type BirthdayStep = "mes" | "semana" | "followup";

const toDate = (d: string) => new Date(`${d}T12:00:00Z`);
export const addDays = (d: string, n: number) => new Date(toDate(d).getTime() + n * 86400000).toISOString().slice(0, 10);

/** Semana (segunda a domingo) do aniversário no ano dado, como o cupom exige. */
export function birthdayWeek(birthday: string, year: number) {
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
  const md = birthday.slice(5) === "02-29" && !leap ? "02-28" : birthday.slice(5);
  const monday = addDays(`${year}-${md}`, -((toDate(`${year}-${md}`).getUTCDay() + 6) % 7));
  return { monday, sunday: addDays(monday, 6) };
}

export function birthdayPlan(birthday: string, year: number) {
  const month = `${year}-${birthday.slice(5, 7)}`;
  if (month < FIRST_MONTH) return [];
  const { monday, sunday } = birthdayWeek(birthday, year);
  // 01/01 é feriado: o primeiro aviso de janeiro sai na primeira segunda.
  const first = month === "2027-01" ? "2027-01-04" : `${month}-01`;
  return [
    // Quem se cadastra depois do dia 1º ainda recebe este aviso, até a véspera da semana.
    // Se a semana já começou no dia do aviso do mês, o e-mail da semana cobre os dois.
    ...(monday > first ? [{ step: "mes" as BirthdayStep, date: first, until: addDays(monday, -1) }] : []),
    { step: "semana" as BirthdayStep, date: monday, until: addDays(monday, 2) },
    { step: "followup" as BirthdayStep, date: addDays(monday, 3), until: addDays(monday, 5) },
  ].map((s) => ({ ...s, year, monday, sunday }));
}

/** Olha este ano e o próximo: aniversários do começo de janeiro caem na semana de dezembro. */
const around = (birthday: string, today: string) => {
  const year = Number(today.slice(0, 4));
  return [year, year + 1].flatMap((y) => birthdayPlan(birthday, y));
};

export const dueBirthdaySteps = (birthday: string, today: string) => around(birthday, today).filter((s) => today >= s.date && today <= s.until);

/** O que ainda vai sair nos próximos dias. */
export const nextBirthdaySteps = (birthday: string, today: string, days = 60) => around(birthday, today).filter((s) => s.date > today && s.date <= addDays(today, days));

/** Datas da campanha de aniversário: aviso do mês, lembrete na semana e reforço. */
export const BIRTHDAY_CAMPAIGN = { year: 2027, month: 1, monthDate: "2027-01-04" };

export type BirthdayStep = "mes" | "semana" | "followup";

const toDate = (d: string) => new Date(`${d}T12:00:00Z`);
export const addDays = (d: string, n: number) => new Date(toDate(d).getTime() + n * 86400000).toISOString().slice(0, 10);

/** Semana (segunda a domingo) do aniversário no ano da campanha, como o cupom exige. */
export function birthdayWeek(birthday: string, year = BIRTHDAY_CAMPAIGN.year) {
  const day = `${year}-${birthday.slice(5)}`;
  const monday = addDays(day, -((toDate(day).getUTCDay() + 6) % 7));
  return { monday, sunday: addDays(monday, 6) };
}

export function birthdayPlan(birthday: string): { step: BirthdayStep; date: string; until: string }[] {
  if (Number(birthday.slice(5, 7)) !== BIRTHDAY_CAMPAIGN.month) return [];
  const { monday, sunday } = birthdayWeek(birthday);
  const first = BIRTHDAY_CAMPAIGN.monthDate;
  return [
    { step: "mes" as const, date: first, until: addDays(first, 3) },
    { step: "semana" as const, date: monday, until: addDays(monday, 2) },
    { step: "followup" as const, date: addDays(monday, 3), until: addDays(monday, 5) },
    // nada depois que a semana passou, nem dois e-mails no mesmo dia
  ].filter((s) => sunday >= first && (s.step === "mes" || s.date > first));
}

export const dueBirthdaySteps = (birthday: string, today: string) => birthdayPlan(birthday).filter((s) => today >= s.date && today <= s.until).map((s) => s.step);

/**
 * Agendamento fora do horário: feito entre `start` e `end` (ex.: 21:00–07:00, passando da meia-noite)
 * para a manhã seguinte, antes de `until` (ex.: 12:00), precisa da confirmação do studio.
 */
export interface NightRule {
  enabled: boolean;
  start: string; // "HH:MM"
  end: string; // "HH:MM"
  until: string; // "HH:MM"
}

function localParts(iso: string | Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(typeof iso === "string" ? new Date(iso) : iso).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
function addDays(dateKey: string, n: number) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}
const hm = (t: string) => t.slice(0, 5);

export function needsNightConfirmation(now: Date | string, startsAt: string, tz: string, rule: NightRule | null | undefined) {
  if (!rule?.enabled) return false;
  const n = localParts(now, tz);
  const start = hm(rule.start);
  const end = hm(rule.end);
  const until = hm(rule.until);
  const wraps = start > end; // ex.: 21:00 → 07:00
  const isNight = wraps ? n.time >= start || n.time < end : n.time >= start && n.time < end;
  if (!isNight) return false;
  // "manhã seguinte": se for antes da meia-noite, é amanhã; se já for madrugada, é hoje.
  const morning = wraps && n.time >= start ? addDays(n.date, 1) : n.date;
  const a = localParts(startsAt, tz);
  return a.date === morning && a.time < until;
}

export function nightRuleText(rule: NightRule) {
  return `Agendamentos feitos entre ${hm(rule.start)} e ${hm(rule.end)} para a manhã seguinte (até ${hm(rule.until)}) precisam da confirmação do studio.`;
}

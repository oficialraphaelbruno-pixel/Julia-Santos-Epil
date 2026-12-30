/**
 * "Deveria ter no banco": último saldo conferido + o que entrou − o que saiu depois dele.
 * Dinheiro em espécie fica fora (não passa pela conta). Cartão entra já sem a taxa.
 */
export interface BankMark {
  id: string;
  kind: "saldo" | "saida" | "entrada";
  amount_cents: number;
  note: string | null;
  at: string;
}
export interface BankPayment {
  kind: string;
  method: string | null;
  amount_cents: number;
  fee_cents: number | null;
  paid_at: string;
  label: string;
}
export interface BankExpense {
  description: string;
  method: string | null;
  amount_cents: number;
  paid_at: string | null;
  updated_at: string;
}
export interface BankLine {
  id: string;
  date: string;
  label: string;
  cents: number;
  markId?: string;
}

const localDay = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

export function bankBalance(marks: BankMark[], payments: BankPayment[], expenses: BankExpense[], tz = "America/Sao_Paulo") {
  const base = [...marks].filter((m) => m.kind === "saldo").sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  if (!base) return null;
  const since = Date.parse(base.at);
  const baseDay = localDay(base.at, tz);
  const lines: BankLine[] = [];
  payments.forEach((p, i) => {
    if (p.method === "dinheiro" || Date.parse(p.paid_at) <= since || !p.amount_cents) return;
    const cents = p.kind === "estorno" ? -p.amount_cents : p.amount_cents - (p.fee_cents ?? 0);
    lines.push({ id: `p${i}`, date: localDay(p.paid_at, tz), label: p.label, cents });
  });
  expenses.forEach((e, i) => {
    if (!e.paid_at || e.method === "dinheiro") return;
    // A despesa só guarda o dia: no dia da conferência, vale o que foi registrado depois dela.
    if (e.paid_at < baseDay || (e.paid_at === baseDay && Date.parse(e.updated_at) <= since)) return;
    lines.push({ id: `e${i}`, date: e.paid_at, label: e.description, cents: -e.amount_cents });
  });
  for (const m of marks) {
    if (m.kind === "saldo" || Date.parse(m.at) <= since) continue;
    lines.push({ id: m.id, markId: m.id, date: localDay(m.at, tz), label: m.note || (m.kind === "saida" ? "Retirada" : "Entrada avulsa"), cents: m.kind === "saida" ? -m.amount_cents : m.amount_cents });
  }
  lines.sort((a, b) => b.date.localeCompare(a.date));
  return { base, lines, expectedCents: base.amount_cents + lines.reduce((t, l) => t + l.cents, 0) };
}

/** Cálculos da área de sócios (sem acesso a banco). */
export interface Partner {
  id: string;
  name: string;
  percent: number;
}
export interface Purchase {
  id: string;
  purchased_on: string;
  description: string;
  category: string;
  supplier: string | null;
  kind: "despesa" | "investimento";
  amount_cents: number;
  paid_by: string | null;
  method: string;
  account: string | null;
  installments: number;
  paid_installments: number;
  first_due: string;
  in_result: boolean;
  receipt_path: string | null;
  notes: string | null;
}
export interface Reimbursement {
  id: string;
  partner_id: string;
  paid_on: string;
  amount_cents: number;
  notes: string | null;
}

export const PURCHASE_METHOD_LABEL: Record<string, string> = {
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  pix: "Pix",
  dinheiro: "Dinheiro",
  boleto: "Boleto",
  transferencia: "Transferência",
};
export const PURCHASE_CATEGORIES = ["Material", "Equipamento", "Móveis e reforma", "Marketing", "Sistema e internet", "Aluguel e contas", "Impostos e taxas", "Curso", "Outros"];

function addMonths(key: string, months: number) {
  const [y, m, d] = key.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Parcelas de uma compra; os centavos que sobram entram na primeira. */
export function parcels(p: Pick<Purchase, "amount_cents" | "installments" | "paid_installments" | "first_due">) {
  const base = Math.floor(p.amount_cents / p.installments);
  return Array.from({ length: p.installments }, (_, i) => ({
    number: i + 1,
    due: addMonths(p.first_due, i),
    cents: base + (i === 0 ? p.amount_cents - base * p.installments : 0),
    paid: i < p.paid_installments,
  }));
}

export interface MonthInput {
  month: string; // AAAA-MM
  revenueCents: number;
  cardFeesCents: number;
  expensesCents: number;
  reservePercent: number;
  partners: Partner[];
  purchases: Purchase[];
}

/** Lucro do mês dividido entre reserva para investir e sócios. Prejuízo não gera partilha. */
export function monthResult(i: MonthInput) {
  const purchasesCents = i.purchases
    .filter((p) => p.kind === "despesa" && p.in_result)
    .flatMap(parcels)
    .filter((x) => x.due.startsWith(i.month))
    .reduce((t, x) => t + x.cents, 0);
  const profitCents = i.revenueCents - i.cardFeesCents - i.expensesCents - purchasesCents;
  const positive = Math.max(0, profitCents);
  const reserveCents = Math.floor((positive * i.reservePercent) / 100);
  // todas as porcentagens são sobre o lucro inteiro (reserva + sócios = até 100%)
  const shares = i.partners.map((p) => ({ id: p.id, name: p.name, percent: p.percent, cents: Math.floor((positive * p.percent) / 100) }));
  return {
    revenueCents: i.revenueCents,
    cardFeesCents: i.cardFeesCents,
    expensesCents: i.expensesCents,
    purchasesCents,
    profitCents,
    reserveCents,
    shares,
    leftCents: positive - reserveCents - shares.reduce((t, s) => t + s.cents, 0),
  };
}
export type MonthResult = ReturnType<typeof monthResult>;

/** Quanto cada sócio colocou do próprio bolso, o que já recebeu de volta e o que falta. */
export function partnerBalances(partners: Partner[], purchases: Purchase[], reimbursements: Reimbursement[]) {
  return partners.map((p) => {
    const investedCents = purchases.filter((x) => x.paid_by === p.id).reduce((t, x) => t + x.amount_cents, 0);
    const returnedCents = reimbursements.filter((x) => x.partner_id === p.id).reduce((t, x) => t + x.amount_cents, 0);
    return { id: p.id, name: p.name, investedCents, returnedCents, dueCents: investedCents - returnedCents };
  });
}

/** Reserva acumulada nos meses fechados menos os investimentos pagos pela empresa. */
export function reserveBalance(closings: { data: { reserveCents?: number } }[], purchases: Purchase[]) {
  const saved = closings.reduce((t, c) => t + (c.data.reserveCents ?? 0), 0);
  const spent = purchases.filter((p) => p.kind === "investimento" && !p.paid_by).reduce((t, p) => t + p.amount_cents, 0);
  return saved - spent;
}

/**
 * Taxas de cartão (InfinitePay). Sem dependências de servidor: usado no painel e nas Server Actions.
 * Fórmula da InfinitePay para repassar a taxa: valor cobrado = líquido desejado ÷ (1 − taxa).
 */

export type CardChannel = "link" | "tap";
export type CardBrand = "todas" | "visa" | "mastercard" | "elo" | "amex" | "hipercard";
export type CardMethod = "credito" | "debito";

export interface CardFeeRate {
  channel: CardChannel;
  brand: CardBrand;
  method: CardMethod;
  installments: number;
  rate: number;
}

export interface CardFeeSettings {
  provider: string;
  plan: CardPlan;
  pass_to_client: boolean;
}

export const CARD_PLANS = {
  na_hora: "Receba na hora",
  "1_dia_util": "1 dia útil",
  "14_dias": "14 dias",
  "30_dias": "30 dias",
  outro: "Outro",
} as const;
export type CardPlan = keyof typeof CARD_PLANS;

export const CARD_CHANNEL_LABEL: Record<CardChannel, string> = {
  link: "Link de pagamento / checkout online",
  tap: "InfiniteTap / maquininha (presencial)",
};

/** Bandeiras do InfiniteTap (o link usa uma taxa só, "todas"). */
export const TAP_BRANDS: { key: Exclude<CardBrand, "todas">; label: string }[] = [
  { key: "visa", label: "Visa" },
  { key: "mastercard", label: "Mastercard" },
  { key: "elo", label: "Elo" },
  { key: "amex", label: "American Express" },
  { key: "hipercard", label: "Hipercard" },
];

export const BRAND_LABEL: Record<CardBrand, string> = {
  todas: "Todas",
  visa: "Visa",
  mastercard: "Mastercard",
  elo: "Elo",
  amex: "American Express",
  hipercard: "Hipercard",
};

export const MAX_INSTALLMENTS = 12;

/** Taxa (%) cadastrada para a combinação, ou null se ainda não informada. */
export function findRate(
  rates: CardFeeRate[],
  channel: CardChannel,
  method: CardMethod,
  installments: number,
  brand?: CardBrand | null,
): number | null {
  const b: CardBrand = channel === "link" ? "todas" : (brand ?? "visa");
  const inst = method === "debito" ? 1 : installments;
  const r = rates.find((x) => x.channel === channel && x.brand === b && x.method === method && x.installments === inst);
  return r ? Number(r.rate) : null;
}

/** Taxa em centavos sobre o valor cobrado. */
export function feeCents(grossCents: number, ratePct: number): number {
  return Math.round((grossCents * ratePct) / 100);
}

/** Quanto cai na conta ao cobrar `grossCents`. */
export function netCents(grossCents: number, ratePct: number): number {
  return grossCents - feeCents(grossCents, ratePct);
}

/** Quanto cobrar da cliente para receber `desiredNetCents` líquido: líquido ÷ (1 − taxa). */
export function grossUpCents(desiredNetCents: number, ratePct: number): number {
  if (ratePct <= 0) return desiredNetCents;
  if (ratePct >= 100) return desiredNetCents;
  return Math.ceil(desiredNetCents / (1 - ratePct / 100));
}

/** "4,20%" */
export function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return "—";
  return `${Number(rate).toFixed(2).replace(".", ",")}%`;
}

/** Aceita "4,2", "4.20", "4,20%". Vazio = null. */
export function parseRate(input: string): number | null | "invalid" {
  const t = (input ?? "").replace("%", "").trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n >= 100) return "invalid";
  return Math.round(n * 100) / 100;
}

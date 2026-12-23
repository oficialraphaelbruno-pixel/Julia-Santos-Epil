import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { formatDateKey, formatMoney } from "@/lib/format";
import { PURCHASE_METHOD_LABEL, parcels, type MonthResult, type Partner, type Purchase, type Reimbursement } from "@/lib/partners";

const W = 595.28;
const H = 841.89;
const M = 40;
/** A fonte padrão do PDF não desenha emojis nem espaços especiais. */
const safe = (s: string) => s.replace(/\s/g, " ").replace(/[^\u0020-ÿ–—‘’“”•]/g, "");

export interface PartnersPdfInput {
  businessName: string;
  from: string;
  to: string;
  months: { month: string; closed: boolean; result: MonthResult }[];
  purchases: Purchase[];
  reimbursements: Reimbursement[];
  partners: Partner[];
}

export async function buildPartnersPdf(i: PartnersPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([W, H]);
  let y = H - M;

  function text(s: string, o: { size?: number; font?: PDFFont; right?: string; gap?: number } = {}) {
    const size = o.size ?? 9.5;
    const f = o.font ?? font;
    const right = o.right ? safe(o.right) : "";
    const max = W - M * 2 - (right ? f.widthOfTextAtSize(right, size) + 12 : 0);
    const lines: string[] = [];
    let cur = "";
    for (const word of safe(s).split(" ")) {
      let t = cur ? `${cur} ${word}` : word;
      if (f.widthOfTextAtSize(t, size) > max && cur) {
        lines.push(cur);
        t = word;
      }
      cur = t;
    }
    lines.push(cur);
    lines.forEach((line, n) => {
      if (y < M + size) {
        page = doc.addPage([W, H]);
        y = H - M;
      }
      page.drawText(line, { x: M, y, size, font: f, color: rgb(0.2, 0.16, 0.12) });
      if (n === 0 && right) page.drawText(right, { x: W - M - f.widthOfTextAtSize(right, size), y, size, font: f });
      y -= size + 4;
    });
    y -= o.gap ?? 0;
  }
  const title = (s: string) => {
    y -= 10;
    text(s, { size: 12.5, font: bold, gap: 4 });
  };
  const month = (m: string) => formatDateKey(`${m}-01`, "MM/yyyy");
  const day = (d: string) => formatDateKey(d, "dd/MM/yyyy");
  const who = (id: string | null) => i.partners.find((p) => p.id === id)?.name ?? "Empresa";

  text(`${i.businessName} — Relatório dos sócios`, { size: 15, font: bold });
  text(`Período: ${month(i.from)} a ${month(i.to)}. Documento de controle interno; não substitui a escrituração contábil.`);

  title("Balanço por mês");
  for (const m of i.months) {
    const r = m.result;
    text(`${month(m.month)}${m.closed ? " (fechado)" : " (em aberto)"}`, { font: bold, right: `Lucro: ${formatMoney(r.profitCents)}` });
    text(`Recebido ${formatMoney(r.revenueCents)} · taxas de cartão ${formatMoney(r.cardFeesCents)} · despesas ${formatMoney(r.expensesCents)} · compras ${formatMoney(r.purchasesCents)}`);
    text(`${r.shares.map((s) => `${s.name} (${s.percent}%): ${formatMoney(s.cents)}`).join(" · ")} · reserva: ${formatMoney(r.reserveCents)}`, { gap: 5 });
  }

  const inRange = (d: string) => d.slice(0, 7) >= i.from && d.slice(0, 7) <= i.to;
  const bought = i.purchases.filter((p) => inRange(p.purchased_on)).reverse();
  title("Compras e investimentos (pela data da compra)");
  if (!bought.length) text("Nenhuma compra no período.");
  for (const p of bought) {
    text(`${day(p.purchased_on)} · ${p.description}`, { font: bold, right: formatMoney(p.amount_cents) });
    const paid = parcels(p).filter((x) => x.paid).length;
    text(
      `${p.kind === "investimento" ? "Investimento" : "Despesa"} · ${p.category} · ${PURCHASE_METHOD_LABEL[p.method]}${p.account ? ` ${p.account}` : ""} · ${p.installments}x (${paid} paga(s)) · pago por ${who(p.paid_by)}${p.supplier ? ` · ${p.supplier}` : ""}${p.receipt_path ? " · nota anexada no painel" : ""}${p.notes ? ` · ${p.notes}` : ""}`,
      { gap: 4 },
    );
  }

  title("Total das compras por cartão ou conta");
  const totals = new Map<string, number>();
  for (const p of bought) {
    const k = `${PURCHASE_METHOD_LABEL[p.method]}${p.account ? ` ${p.account}` : ""}`;
    totals.set(k, (totals.get(k) ?? 0) + p.amount_cents);
  }
  for (const [k, v] of totals) text(k, { right: formatMoney(v) });

  title("Devoluções aos sócios");
  const back = i.reimbursements.filter((r) => inRange(r.paid_on)).reverse();
  if (!back.length) text("Nenhuma devolução no período.");
  for (const r of back) text(`${day(r.paid_on)} · ${who(r.partner_id)}${r.notes ? ` · ${r.notes}` : ""}`, { right: formatMoney(r.amount_cents) });

  return doc.save();
}

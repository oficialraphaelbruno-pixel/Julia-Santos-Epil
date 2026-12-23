import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { CloseMonthButton, PartnersSettings, PdfExport, PurchaseList, PurchaseDialog, Reimbursements } from "@/components/admin/partners-manager";
import { requireAdmin } from "@/lib/auth";
import { formatDateKey, formatMoney, todayKey } from "@/lib/format";
import { parcels, partnerBalances, reserveBalance } from "@/lib/partners";
import { computeMonth, loadPartnersData, shiftMonth } from "@/lib/partners-data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Sócios e pró-labore" };

export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const ctx = await requireAdmin({ platformAdmin: true });
  const today = todayKey(ctx.business.timezone);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(mes ?? "") ? mes! : today.slice(0, 7);
  const data = await loadPartnersData(ctx);
  const closed = data.closings.find((c) => c.month.startsWith(month));
  const r = closed ? closed.data : await computeMonth(ctx, month, data);
  const balances = partnerBalances(data.partners, data.purchases, data.reimbursements);
  const pending = data.purchases
    .filter((p) => !p.paid_by)
    .flatMap((p) => parcels(p).filter((x) => !x.paid).map((x) => ({ ...x, purchase: p })))
    .sort((a, b) => a.due.localeCompare(b.due));
  const pendingTotal = pending.reduce((t, x) => t + x.cents, 0);

  const lines: [string, number][] = [
    ["Recebido no mês (menos estornos)", r.revenueCents],
    ["Taxas de cartão", -r.cardFeesCents],
    ["Despesas pagas (Financeiro)", -r.expensesCents],
    ["Compras do mês (parcelas)", -r.purchasesCents],
  ];

  return (
    <>
      <PageHeader
        title="Sócios e pró-labore"
        description="Só o ADM Supremo vê esta área."
        actions={<PurchaseDialog today={today} partners={data.partners} />}
      />

      <div className="mb-5 flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Mês anterior">
          <Link href={`/admin/socios?mes=${shiftMonth(month, -1)}`}>
            <ChevronLeft />
          </Link>
        </Button>
        <Button asChild variant="ghost" size="icon" aria-label="Próximo mês">
          <Link href={`/admin/socios?mes=${shiftMonth(month, 1)}`}>
            <ChevronRight />
          </Link>
        </Button>
        <h2 className="font-display text-xl text-ink first-letter:uppercase">{formatDateKey(`${month}-01`, "MMMM 'de' yyyy")}</h2>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card-premium p-5" data-testid="resultado-socios">
          <h3 className="font-display text-lg text-ink">Balanço do mês {closed ? <span className="text-sm text-emerald-700">(fechado)</span> : null}</h3>
          <dl className="mt-3 space-y-2 text-sm">
            {lines.map(([label, cents]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted">{label}</dt>
                <dd className="tabular-nums" data-sensitive>{formatMoney(cents)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-line pt-2 font-medium">
              <dt>{r.profitCents >= 0 ? "Lucro" : "Prejuízo"}</dt>
              <dd className={cn("tabular-nums", r.profitCents < 0 && "text-rose-700")} data-sensitive>{formatMoney(r.profitCents)}</dd>
            </div>
          </dl>
        </section>

        <section className="card-premium p-5" data-testid="partilha-socios">
          <h3 className="font-display text-lg text-ink">Divisão do lucro</h3>
          <dl className="mt-3 space-y-3">
            {r.shares.map((s) => (
              <div key={s.id} className="flex items-baseline justify-between gap-3">
                <dt>
                  Pró-labore {s.name} <span className="text-sm text-muted">({s.percent}%)</span>
                </dt>
                <dd className="font-display text-2xl text-gold-deep" data-sensitive>{formatMoney(s.cents)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-line pt-2 text-sm">
              <dt className="text-muted">Separado para investir ({data.reservePercent}%)</dt>
              <dd className="tabular-nums" data-sensitive>{formatMoney(r.reserveCents)}</dd>
            </div>
            {r.leftCents > 0 ? (
              <div className="flex justify-between gap-3 text-sm">
                <dt className="text-muted">Fica no caixa (sem dono definido)</dt>
                <dd className="tabular-nums" data-sensitive>{formatMoney(r.leftCents)}</dd>
              </div>
            ) : null}
          </dl>
          <CloseMonthButton month={month} closed={Boolean(closed)} />
        </section>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Reserva para investir", reserveBalance(data.closings, data.purchases), "meses fechados menos o já investido"],
          ["Falta pagar (empresa)", pendingTotal, "parcelas e contas em aberto"],
          ...balances.map((b) => [`${b.name} investiu`, b.investedCents, `recebeu ${formatMoney(b.returnedCents)} · falta ${formatMoney(b.dueCents)}`] as [string, number, string]),
        ].map(([label, cents, hint]) => (
          <div key={label as string} className="rounded-2xl border border-line bg-white/70 p-4">
            <p className="text-[12px] text-muted">{label}</p>
            <p className="mt-1 font-display text-lg text-ink" data-sensitive>{formatMoney(cents as number)}</p>
            <p className="text-[11px] text-muted" data-sensitive>{hint}</p>
          </div>
        ))}
      </div>

      <PurchaseList purchases={data.purchases} partners={data.partners} pending={pending.slice(0, 30)} />
      <Reimbursements today={today} partners={data.partners} rows={data.reimbursements} />
      <PartnersSettings partners={data.partners} reservePercent={data.reservePercent} />
      <PdfExport today={today} />
    </>
  );
}

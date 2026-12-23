"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, Paperclip, Plus, Trash2 } from "lucide-react";
import {
  closeMonthAction,
  deletePartnerRowAction,
  payParcelAction,
  receiptLinkAction,
  savePartnersAction,
  savePurchaseAction,
  saveReimbursementAction,
} from "@/app/admin/actions/partners";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action";
import { formatDateKey, formatMoney } from "@/lib/format";
import { PURCHASE_CATEGORIES, PURCHASE_METHOD_LABEL, type Partner, type Purchase, type Reimbursement } from "@/lib/partners";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionResult>, done?: () => void) =>
    start(async () => {
      const r = await action();
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Salvo.");
      done?.();
      router.refresh();
    });
  return { pending, run };
}

const nameOf = (partners: Partner[], id: string | null) => partners.find((p) => p.id === id)?.name ?? "Empresa";

export function PurchaseDialog({ today, partners }: { today: string; partners: Partner[] }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState("cartao_credito");
  const { pending, run } = useRun();
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} data-testid="nova-compra">
        <Plus /> Nova compra
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Nova compra ou investimento">
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              run(() => savePurchaseAction(form), () => setOpen(false));
            }}
          >
            <Field label="O que foi comprado" className="sm:col-span-2">
              <Input name="description" required maxLength={160} />
            </Field>
            <Field label="Valor total (R$)">
              <Input name="amount" inputMode="decimal" required />
            </Field>
            <Field label="Data da compra">
              <Input name="purchasedOn" type="date" defaultValue={today} required />
            </Field>
            <Field label="Tipo" hint="Investimento sai da reserva, não do lucro do mês.">
              <Select name="kind" defaultValue="despesa">
                <option value="despesa">Despesa do negócio</option>
                <option value="investimento">Investimento</option>
              </Select>
            </Field>
            <Field label="Categoria">
              <Select name="category" defaultValue="Material">
                {PURCHASE_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Quem pagou">
              <Select name="paidBy" defaultValue="">
                <option value="">Empresa</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (do bolso)
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Forma de pagamento">
              <Select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(PURCHASE_METHOD_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={method.startsWith("cartao") ? "Qual cartão" : "Qual banco ou conta"} className="sm:col-span-2">
              <Input name="account" list="contas" maxLength={80} required={method.startsWith("cartao")} placeholder="Ex.: Banco do Brasil, Cartão PJ" />
              <datalist id="contas">
                <option value="Cartão PJ" />
                <option value="Banco do Brasil" />
                <option value="Conta PJ" />
              </datalist>
            </Field>
            <Field label="Parcelas">
              <Input name="installments" type="number" min={1} max={48} defaultValue={1} />
            </Field>
            <Field label="1º vencimento" hint="Vazio = data da compra.">
              <Input name="firstDue" type="date" />
            </Field>
            <Field label="Fornecedor ou loja">
              <Input name="supplier" maxLength={120} />
            </Field>
            <Field label="Nota ou comprovante">
              <Input name="receipt" type="file" accept="application/pdf,image/*" className="py-2" />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="paid" /> Já está tudo pago
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="alreadyInFinance" /> Já lancei nas Despesas do Financeiro (não descontar duas vezes)
            </label>
            <Field label="Observação" className="sm:col-span-2">
              <Textarea name="notes" maxLength={1000} />
            </Field>
            <Button type="submit" disabled={pending} className="sm:col-span-2">
              {pending ? <Loader2 className="animate-spin" /> : null} Salvar compra
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

type Pending = { number: number; due: string; cents: number; purchase: Purchase };

export function PurchaseList({ purchases, partners, pending: parcels }: { purchases: Purchase[]; partners: Partner[]; pending: Pending[] }) {
  const { pending, run } = useRun();
  return (
    <>
      <section className="card-premium mt-4 p-5">
        <h3 className="font-display text-lg text-ink">A pagar pela empresa</h3>
        {!parcels.length ? <p className="mt-2 text-sm text-muted">Nada em aberto.</p> : null}
        <ul className="mt-2 divide-y divide-line">
          {parcels.map((x) => (
            <li key={`${x.purchase.id}-${x.number}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span>
                {formatDateKey(x.due, "dd/MM/yyyy")} · {x.purchase.description}
                {x.purchase.installments > 1 ? ` (${x.number}/${x.purchase.installments})` : ""}
                <span className="text-muted"> · {x.purchase.account || PURCHASE_METHOD_LABEL[x.purchase.method]}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="tabular-nums" data-sensitive>{formatMoney(x.cents)}</span>
                {/* parcelas são quitadas em ordem */}
                {x.number === x.purchase.paid_installments + 1 ? (
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => payParcelAction(x.purchase.id, x.number))}>
                    Marcar paga
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card-premium mt-4 p-5" data-testid="compras">
        <h3 className="font-display text-lg text-ink">Tudo o que foi comprado</h3>
        {!purchases.length ? <p className="mt-2 text-sm text-muted">Nenhuma compra registrada ainda.</p> : null}
        <ul className="mt-2 divide-y divide-line">
          {purchases.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 py-3 text-sm">
              <div>
                <p className="text-ink">{p.description}</p>
                <p className="text-[12.5px] text-muted">
                  {formatDateKey(p.purchased_on, "dd/MM/yyyy")} · {p.kind === "investimento" ? "Investimento" : p.category} · {PURCHASE_METHOD_LABEL[p.method]}
                  {p.account ? ` ${p.account}` : ""} · {p.installments}x · pago por {nameOf(partners, p.paid_by)}
                  {p.supplier ? ` · ${p.supplier}` : ""}
                  {p.paid_installments ? ` · ${p.paid_installments}/${p.installments} paga(s)` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="tabular-nums" data-sensitive>{formatMoney(p.amount_cents)}</span>
                {p.receipt_path ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Ver nota"
                    onClick={async () => {
                      const r = await receiptLinkAction(p.id);
                      if (r.ok && r.data) window.location.assign(r.data.url);
                      else toast.error("Não foi possível abrir a nota.");
                    }}
                  >
                    <Paperclip />
                  </Button>
                ) : null}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Apagar"
                  disabled={pending}
                  onClick={() => confirm(`Apagar "${p.description}"?`) && run(() => deletePartnerRowAction("partner_purchases", p.id))}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function Reimbursements({ today, partners, rows }: { today: string; partners: Partner[]; rows: Reimbursement[] }) {
  const { pending, run } = useRun();
  return (
    <section className="card-premium mt-4 p-5">
      <h3 className="font-display text-lg text-ink">Devolver dinheiro a um sócio</h3>
      <p className="text-sm text-muted">Quando a empresa pagar de volta o que alguém colocou do bolso.</p>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-5"
        onSubmit={(e) => {
          e.preventDefault();
          const el = e.currentTarget;
          run(() => saveReimbursementAction(new FormData(el)), () => el.reset());
        }}
      >
        <Select name="partnerId" aria-label="Sócio">
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Input name="amount" inputMode="decimal" placeholder="Valor (R$)" required />
        <Input name="paidOn" type="date" defaultValue={today} aria-label="Data" required />
        <Input name="notes" placeholder="Observação" />
        <Button type="submit" variant="outline" disabled={pending}>
          Registrar
        </Button>
      </form>
      <ul className="mt-2 divide-y divide-line">
        {rows.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>
              {formatDateKey(x.paid_on, "dd/MM/yyyy")} · {nameOf(partners, x.partner_id)}
              {x.notes ? ` · ${x.notes}` : ""}
            </span>
            <span className="flex items-center gap-1">
              <span className="tabular-nums" data-sensitive>{formatMoney(x.amount_cents)}</span>
              <Button size="icon" variant="ghost" aria-label="Apagar" onClick={() => confirm("Apagar esta devolução?") && run(() => deletePartnerRowAction("partner_reimbursements", x.id))}>
                <Trash2 />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PartnersSettings({ partners, reservePercent }: { partners: Partner[]; reservePercent: number }) {
  const [rows, setRows] = useState(partners.map((p) => ({ id: p.id, name: p.name, percent: String(p.percent) })));
  const [reserve, setReserve] = useState(String(reservePercent));
  const { pending, run } = useRun();
  const set = (i: number, key: "name" | "percent", value: string) =>
    setRows((old) =>
      old.map((r, j) => {
        if (j === i) return { ...r, [key]: value };
        // com dois sócios, o outro fica com o que falta para 100% depois da reserva
        const n = Number(value);
        return key === "percent" && old.length === 2 && value !== "" && n >= 0 && n <= 100 - Number(reserve) ? { ...r, percent: String(Math.round((100 - Number(reserve) - n) * 100) / 100) } : r;
      }),
    );
  return (
    <section className="card-premium mt-4 p-5" data-testid="porcentagens">
      <h3 className="font-display text-lg text-ink">Porcentagens</h3>
      <p className="text-sm text-muted">As porcentagens são sobre o lucro inteiro: reserva e sócios somam até 100%. Meses já fechados não mudam.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {rows.map((r, i) => (
          <div key={r.id} className="grid grid-cols-[1fr_6rem] gap-2">
            <Field label="Sócio">
              <Input value={r.name} onChange={(e) => set(i, "name", e.target.value)} />
            </Field>
            <Field label="%">
              <Input type="number" min={0} max={100} step="0.01" value={r.percent} onChange={(e) => set(i, "percent", e.target.value)} />
            </Field>
          </div>
        ))}
        <Field label="Reserva para investir (%)">
          <Input type="number" min={0} max={100} step="0.01" value={reserve} onChange={(e) => setReserve(e.target.value)} />
        </Field>
      </div>
      <Button className="mt-3" disabled={pending} onClick={() => run(() => savePartnersAction({ reserve, partners: rows }))}>
        Salvar porcentagens
      </Button>
    </section>
  );
}

export function CloseMonthButton({ month, closed }: { month: string; closed: boolean }) {
  const { pending, run } = useRun();
  return (
    <Button
      size="sm"
      variant="outline"
      className="mt-4"
      disabled={pending}
      onClick={() => (closed ? confirm("Reabrir o mês e recalcular?") : true) && run(() => closeMonthAction(month, !closed))}
    >
      {closed ? "Reabrir mês" : "Fechar mês (guardar estes valores)"}
    </Button>
  );
}

export function PdfExport({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01`);
  const [to, setTo] = useState(today.slice(0, 7));
  return (
    <section className="card-premium mt-4 p-5">
      <h3 className="font-display text-lg text-ink">Exportar PDF para o contador</h3>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field label="De">
          <Input type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Até">
          <Input type="month" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button asChild variant="outline">
          <a href={`/admin/socios/pdf?de=${from}&ate=${to}`} data-testid="pdf-socios">
            <Download /> Baixar PDF
          </a>
        </Button>
      </div>
    </section>
  );
}

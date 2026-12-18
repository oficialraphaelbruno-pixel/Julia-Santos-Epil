"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Wallet } from "lucide-react";
import { deletePaymentAction, registerPaymentAction } from "@/app/admin/actions/appointments";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/lib/constants";
import { centsToInput, formatDateTime, formatMoney, parseMoneyToCents } from "@/lib/format";
import { BRAND_LABEL, TAP_BRANDS, feeCents, findRate, formatRate, type CardBrand, type CardFeeRate } from "@/lib/card-fees";

export interface PaymentRow {
  id: string;
  method: PaymentMethod;
  amount_cents: number;
  discount_cents: number;
  paid_at: string;
  kind: "pagamento" | "estorno";
  fee_cents?: number;
  card_channel?: "link" | "tap" | null;
  card_brand?: CardBrand | null;
  installments?: number | null;
  notes?: string | null;
}

export function PaymentPanel({
  appointmentId,
  priceCents,
  payments,
  tz,
  isOwner,
  feeRates = [],
}: {
  appointmentId: string;
  priceCents: number;
  payments: PaymentRow[];
  tz: string;
  isOwner: boolean;
  feeRates?: CardFeeRate[];
}) {
  const router = useRouter();
  const paid = payments.reduce((s, p) => s + (p.kind === "pagamento" ? p.amount_cents : -p.amount_cents), 0);
  const discount = payments.reduce((s, p) => s + p.discount_cents, 0);
  const remaining = Math.max(0, priceCents - paid - discount);
  // Sinal lançado duas vezes (ex.: marcado à mão e também pago pela InfinitePay).
  const signalRows = payments.filter((p) => p.kind === "pagamento" && /^(sinal|pagamento completo)/i.test(p.notes ?? ""));
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    amount: centsToInput(remaining),
    discount: "",
    method: "pix" as PaymentMethod,
    cardChannel: "tap" as "link" | "tap",
    cardBrand: "visa" as Exclude<CardBrand, "todas">,
    installments: 1,
  });
  const isCard = form.method === "cartao_credito" || form.method === "cartao_debito";
  const isDebit = form.method === "cartao_debito";
  const channel = isDebit ? "tap" : form.cardChannel;
  const previewRate = isCard
    ? findRate(feeRates, channel, isDebit ? "debito" : "credito", isDebit ? 1 : form.installments, channel === "tap" ? form.cardBrand : "todas")
    : null;
  const previewAmount = parseMoneyToCents(form.amount) ?? 0;
  const [pending, start] = useTransition();

  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="font-display text-lg">Pagamento</p>
        <span className={remaining === 0 && paid > 0 ? "text-sm font-medium text-emerald-700" : "text-sm text-muted"} data-sensitive>
          {paid === 0 ? "Não registrado" : remaining === 0 ? "Quitado" : `Restante ${formatMoney(remaining)}`}
        </span>
      </div>
      {signalRows.length > 1 ? (
        <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900" data-testid="sinal-duplicado">
          <b>Atenção:</b> este agendamento tem {signalRows.length} registros de sinal. Se a cliente pagou o sinal uma vez só, apague o registro
          a mais (lixeira ao lado dele) para o financeiro bater com a conta.
        </p>
      ) : null}
      <ul className="mt-3 space-y-2">
        {payments.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-xl bg-ivory px-3 py-2 text-sm">
            <Wallet className="size-4 text-gold" />
            <span className="flex-1" data-sensitive>
              {p.amount_cents === 0 && p.discount_cents ? (
                <>Restante dispensado · {formatMoney(p.discount_cents)} <span className="text-[12px] text-muted">(não entra no caixa)</span></>
              ) : (
                <>
                  {PAYMENT_METHOD_LABEL[p.method]} · {formatMoney(p.amount_cents)}
                  {p.discount_cents ? ` (+ desconto ${formatMoney(p.discount_cents)})` : ""}
                </>
              )}
              {p.card_channel ? (
                <span className="block text-[12px] text-muted">
                  {p.card_channel === "link" ? "Link/checkout" : `InfiniteTap${p.card_brand ? ` · ${BRAND_LABEL[p.card_brand]}` : ""}`}
                  {p.installments && p.installments > 1 ? ` · ${p.installments}x` : ""}
                  {p.fee_cents ? ` · taxa ${formatMoney(p.fee_cents)} · cai ${formatMoney(p.amount_cents - p.fee_cents)}` : ""}
                </span>
              ) : null}
              <span className="block text-[12px] text-muted">
                {formatDateTime(p.paid_at, tz)}
                {p.notes ? ` · ${p.notes}` : ""}
              </span>
            </span>
            {isOwner ? (
              <button
                className="rounded-full p-1.5 text-muted hover:bg-white"
                aria-label="Excluir pagamento"
                onClick={() =>
                  confirm("Excluir este registro de pagamento?") &&
                  start(async () => {
                    const r = await deletePaymentAction(p.id, appointmentId);
                    if (r.ok) router.refresh();
                    else toast.error(r.error);
                  })
                }
              >
                <Trash2 className="size-4" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {open ? (
        <div className="mt-3 space-y-3 rounded-2xl border border-line p-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valor recebido (entra no caixa)" htmlFor="pg-amount">
              <Input id="pg-amount" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </Field>
            <Field label="Desconto (não entra no caixa)" htmlFor="pg-disc">
              <Input id="pg-disc" inputMode="decimal" placeholder="0,00" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
            </Field>
          </div>
          <p className="-mt-1 text-[12px] text-muted">
            Se a cliente <b>não pagou</b> o restante e você dispensou, deixe o valor recebido em <b>0</b> e coloque o restante no desconto.
          </p>
          <Field label="Forma de pagamento" htmlFor="pg-method">
            <Select id="pg-method" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PaymentMethod })}>
              {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          {isCard ? (
            <div className="grid grid-cols-2 gap-3" data-testid="card-details">
              {!isDebit ? (
                <Field label="Onde" htmlFor="pg-channel">
                  <Select id="pg-channel" value={form.cardChannel} onChange={(e) => setForm({ ...form, cardChannel: e.target.value as "link" | "tap" })}>
                    <option value="tap">InfiniteTap / maquininha</option>
                    <option value="link">Link / checkout</option>
                  </Select>
                </Field>
              ) : null}
              {channel === "tap" ? (
                <Field label="Bandeira" htmlFor="pg-brand">
                  <Select id="pg-brand" value={form.cardBrand} onChange={(e) => setForm({ ...form, cardBrand: e.target.value as Exclude<CardBrand, "todas"> })}>
                    {TAP_BRANDS.map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              {!isDebit ? (
                <Field label="Parcelas" htmlFor="pg-inst">
                  <Select id="pg-inst" value={form.installments} onChange={(e) => setForm({ ...form, installments: Number(e.target.value) })}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((i) => (
                      <option key={i} value={i}>
                        {i}x
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <p className="col-span-2 rounded-xl bg-ivory px-3 py-2 text-[13px] text-ink/80" data-testid="card-fee-preview">
                {previewRate === null
                  ? "Taxa não cadastrada para essa opção (Financeiro → Taxas de cartão)."
                  : `Taxa ${formatRate(previewRate)} = ${formatMoney(feeCents(previewAmount, previewRate))} · cai na conta ${formatMoney(previewAmount - feeCents(previewAmount, previewRate))}`}
              </p>
            </div>
          ) : null}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" className="flex-1" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              className="flex-1"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await registerPaymentAction({ appointmentId, ...form });
                  if (r.ok) {
                    toast.success("Pagamento registrado.");
                    setOpen(false);
                    router.refresh();
                  } else toast.error(r.error);
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : null} Registrar
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="soft" className="mt-3" onClick={() => setOpen(true)}>
          <Plus /> Registrar pagamento
        </Button>
      )}
    </div>
  );
}

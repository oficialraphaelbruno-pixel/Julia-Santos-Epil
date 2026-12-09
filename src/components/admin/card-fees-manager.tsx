"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Calculator, CreditCard, Loader2, Save, Smartphone } from "lucide-react";
import { saveCardFeesAction } from "@/app/admin/actions/card-fees";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { formatMoney, parseMoneyToCents } from "@/lib/format";
import {
  BRAND_LABEL,
  CARD_PLANS,
  MAX_INSTALLMENTS,
  TAP_BRANDS,
  findRate,
  formatRate,
  grossUpCents,
  netCents,
  parseRate,
  type CardBrand,
  type CardChannel,
  type CardFeeRate,
  type CardFeeSettings,
  type CardMethod,
  type CardPlan,
} from "@/lib/card-fees";
import { cn } from "@/lib/utils";

const key = (c: CardChannel, b: CardBrand, m: CardMethod, i: number) => `${c}|${b}|${m}|${i}`;
const INSTALLMENTS = Array.from({ length: MAX_INSTALLMENTS }, (_, i) => i + 1);

export function CardFeesManager({ settings, rates, canEdit }: { settings: CardFeeSettings; rates: CardFeeRate[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [plan, setPlan] = useState<CardPlan>(settings.plan);
  const [passToClient, setPassToClient] = useState(settings.pass_to_client);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(rates.map((r) => [key(r.channel, r.brand, r.method, r.installments), String(Number(r.rate).toFixed(2)).replace(".", ",")])),
  );
  const [brand, setBrand] = useState<Exclude<CardBrand, "todas">>("visa");
  const [errors, setErrors] = useState<Record<string, boolean>>({});

  const currentRates: CardFeeRate[] = useMemo(
    () =>
      Object.entries(values).flatMap(([k, v]) => {
        const r = parseRate(v);
        if (r === null || r === "invalid") return [];
        const [channel, b, method, inst] = k.split("|");
        return [{ channel: channel as CardChannel, brand: b as CardBrand, method: method as CardMethod, installments: Number(inst), rate: r }];
      }),
    [values],
  );

  function input(c: CardChannel, b: CardBrand, m: CardMethod, i: number, label: string) {
    const k = key(c, b, m, i);
    return (
      <label key={k} className="block">
        <span className="mb-1 block text-[12px] text-muted">{label}</span>
        <div className="relative">
          <Input
            inputMode="decimal"
            value={values[k] ?? ""}
            placeholder="—"
            disabled={!canEdit}
            aria-label={`${c === "link" ? "Link" : `InfiniteTap ${BRAND_LABEL[b]}`} ${m === "debito" ? "débito" : `crédito ${i}x`}`}
            data-testid={`fee-${k}`}
            className={cn("h-10 pr-7 text-right tabular-nums", errors[k] && "border-rose-400")}
            onChange={(e) => setValues((cur) => ({ ...cur, [k]: e.target.value }))}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">%</span>
        </div>
      </label>
    );
  }

  function save() {
    const bad: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(values)) if (parseRate(v) === "invalid") bad[k] = true;
    setErrors(bad);
    if (Object.keys(bad).length) return toast.error("Há taxas inválidas (use números como 4,20).");
    start(async () => {
      const r = await saveCardFeesAction({ plan, passToClient, rates: currentRates });
      if (r.ok) {
        toast.success(r.message ?? "Salvo!");
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-5">
      <div className="card-premium grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Plano de recebimento (InfinitePay)" htmlFor="cf-plan" hint="Como está no app. As taxas abaixo devem ser as deste plano.">
          <Select id="cf-plan" value={plan} disabled={!canEdit} onChange={(e) => setPlan(e.target.value as CardPlan)}>
            {Object.entries(CARD_PLANS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center justify-between gap-4 rounded-2xl bg-ivory px-4 py-3">
          <span>
            <span className="block text-[15px] font-medium text-ink">Repassar a taxa para a cliente</span>
            <span className="block text-[13px] text-muted">Desligado: a taxa fica com o studio e só aparece como informação.</span>
          </span>
          <Switch checked={passToClient} onCheckedChange={setPassToClient} disabled={!canEdit} />
        </label>
      </div>

      <div className="card-premium p-5 sm:p-6" data-testid="fees-link">
        <p className="flex items-center gap-2 font-display text-lg">
          <CreditCard className="size-5 text-gold" /> Link de pagamento / checkout online
        </p>
        <p className="mt-1 text-[13px] text-muted">Crédito. Vale também para o sinal pago pelo site. Pix pelo checkout: 0%.</p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
          {INSTALLMENTS.map((i) => input("link", "todas", "credito", i, i === 1 ? "À vista (1x)" : `${i}x`))}
        </div>
      </div>

      <div className="card-premium p-5 sm:p-6" data-testid="fees-tap">
        <p className="flex items-center gap-2 font-display text-lg">
          <Smartphone className="size-5 text-gold" /> InfiniteTap / maquininha (presencial)
        </p>
        <p className="mt-1 text-[13px] text-muted">A taxa muda conforme a bandeira do cartão.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Bandeira">
          {TAP_BRANDS.map((b) => {
            return (
              <button
                key={b.key}
                type="button"
                role="tab"
                aria-selected={brand === b.key}
                onClick={() => setBrand(b.key)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm transition",
                  brand === b.key ? "border-gold bg-gold text-white" : "border-line bg-white hover:border-champagne",
                )}
              >
                {b.label}
              </button>
            );
          })}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
          {input("tap", brand, "debito", 1, "Débito")}
          {INSTALLMENTS.map((i) => input("tap", brand, "credito", i, i === 1 ? "Crédito 1x" : `Crédito ${i}x`))}
        </div>
      </div>

      {canEdit ? (
        <Button size="lg" onClick={save} disabled={pending} data-testid="save-fees">
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Salvar taxas
        </Button>
      ) : null}

      <FeeCalculator rates={currentRates} />
    </div>
  );
}

/** Calculadora: quanto cai na conta e quanto cobrar para receber um valor líquido. */
function FeeCalculator({ rates }: { rates: CardFeeRate[] }) {
  const [amount, setAmount] = useState("100,00");
  const [channel, setChannel] = useState<CardChannel>("tap");
  const [brand, setBrand] = useState<Exclude<CardBrand, "todas">>("visa");
  const [method, setMethod] = useState<CardMethod>("credito");
  const [inst, setInst] = useState(1);
  const cents = parseMoneyToCents(amount) ?? 0;
  const rate = findRate(rates, channel, method, inst, channel === "tap" ? brand : "todas");

  return (
    <div className="card-premium p-5 sm:p-6" data-testid="fee-calculator">
      <p className="flex items-center gap-2 font-display text-lg">
        <Calculator className="size-5 text-gold" /> Calculadora de taxas
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-5">
        <Field label="Valor (R$)" htmlFor="calc-amount">
          <Input id="calc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Onde" htmlFor="calc-channel">
          <Select
            id="calc-channel"
            value={channel}
            onChange={(e) => {
              const c = e.target.value as CardChannel;
              setChannel(c);
              if (c === "link") setMethod("credito");
            }}
          >
            <option value="tap">InfiniteTap</option>
            <option value="link">Link / checkout</option>
          </Select>
        </Field>
        {channel === "tap" ? (
          <Field label="Bandeira" htmlFor="calc-brand">
            <Select id="calc-brand" value={brand} onChange={(e) => setBrand(e.target.value as Exclude<CardBrand, "todas">)}>
              {TAP_BRANDS.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label="Tipo" htmlFor="calc-method">
          <Select id="calc-method" value={method} onChange={(e) => setMethod(e.target.value as CardMethod)}>
            <option value="credito">Crédito</option>
            {channel === "tap" ? <option value="debito">Débito</option> : null}
          </Select>
        </Field>
        {method === "credito" ? (
          <Field label="Parcelas" htmlFor="calc-inst">
            <Select id="calc-inst" value={inst} onChange={(e) => setInst(Number(e.target.value))}>
              {INSTALLMENTS.map((i) => (
                <option key={i} value={i}>
                  {i}x
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      {rate === null ? (
        <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Taxa ainda não cadastrada para essa opção.</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="calc-result">
          <div className="rounded-2xl bg-ivory p-4">
            <p className="text-[12.5px] text-muted">Cobrando {formatMoney(cents)} ({formatRate(rate)})</p>
            <p className="mt-1 font-display text-2xl text-ink">{formatMoney(netCents(cents, rate))}</p>
            <p className="text-[12px] text-muted">cai na conta · taxa de {formatMoney(cents - netCents(cents, rate))}</p>
          </div>
          <div className="rounded-2xl bg-emerald-50 p-4">
            <p className="text-[12.5px] text-emerald-900/80">Para receber {formatMoney(cents)} líquido, cobre</p>
            <p className="mt-1 font-display text-2xl text-emerald-900" data-testid="calc-gross">
              {formatMoney(grossUpCents(cents, rate))}
            </p>
            <p className="text-[12px] text-emerald-900/70">valor líquido ÷ (1 − {formatRate(rate)})</p>
          </div>
        </div>
      )}
    </div>
  );
}

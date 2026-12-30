"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Landmark, Trash2 } from "lucide-react";
import { deleteBankMarkAction, saveBankMarkAction } from "@/app/admin/actions/bank";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BankLine } from "@/lib/bank";
import { formatDateKey, formatMoney } from "@/lib/format";

const FORMS = {
  saldo: { open: "Conferi o saldo", title: "Saldo que aparece no banco agora", note: false },
  saida: { open: "Lançar retirada", title: "Saiu da conta (retirada, transferência, tarifa)", note: true },
  entrada: { open: "Entrada avulsa", title: "Entrou na conta sem ser atendimento", note: true },
} as const;

export function BankCard({ data }: { data: { expectedCents: number; baseCents: number; baseAt: string; lines: BankLine[] } | null }) {
  const router = useRouter();
  const [form, setForm] = useState<keyof typeof FORMS | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Não foi possível salvar.");
      setForm(null);
      setAmount("");
      setNote("");
      router.refresh();
    });

  return (
    <div className="card-premium mt-3 p-5 sm:p-6" data-testid="bank-card">
      <p className="flex items-center gap-2 font-display text-lg">
        <Landmark className="size-4 text-champagne" /> Deveria ter no banco
      </p>
      {data ? (
        <>
          <p className="mt-2 font-display text-3xl text-gold-deep" data-sensitive data-testid="bank-expected">
            {formatMoney(data.expectedCents)}
          </p>
          <p className="mt-1 text-[12px] text-muted" data-sensitive>
            Partindo de {formatMoney(data.baseCents)}, conferido em {data.baseAt}
          </p>
          {data.lines.length ? (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-gold-dark">Ver o que entrou e saiu ({data.lines.length})</summary>
              <ul className="mt-2 divide-y divide-line">
                {data.lines.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0" data-sensitive>
                      <span className="text-muted">{formatDateKey(l.date, "dd/MM")}</span> {l.label}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className={l.cents < 0 ? "text-rose-700" : "text-emerald-800"} data-sensitive>
                        {formatMoney(l.cents)}
                      </span>
                      {l.markId ? (
                        <button type="button" aria-label="Excluir" disabled={pending} onClick={() => confirm("Excluir este lançamento?") && run(() => deleteBankMarkAction(l.markId!))}>
                          <Trash2 className="size-4 text-muted" />
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="mt-3 text-sm text-muted">Nada entrou nem saiu depois dessa conferência.</p>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-muted">Informe o saldo que aparece no banco para o painel começar a acompanhar.</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {(Object.keys(FORMS) as (keyof typeof FORMS)[])
          .filter((k) => data || k === "saldo")
          .map((k) => (
            <Button key={k} type="button" size="sm" variant="outline" onClick={() => setForm(k)} data-testid={`bank-${k}`}>
              {FORMS[k].open}
            </Button>
          ))}
      </div>
      {form ? (
        <form
          className="mt-3 space-y-2 rounded-2xl bg-ivory p-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveBankMarkAction({ kind: form, amount, note }));
          }}
        >
          <p className="text-sm">{FORMS[form].title}</p>
          <Input aria-label="Valor" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          {FORMS[form].note ? <Input aria-label="Descrição" placeholder="Descrição" maxLength={160} value={note} onChange={(e) => setNote(e.target.value)} /> : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              Salvar
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setForm(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}
      <p className="mt-3 text-[12px] text-muted">
        Não conta dinheiro em espécie. Cartão entra sem a taxa e pode demorar a cair no banco. Despesa paga por fora desta conta: marque a forma &quot;Dinheiro&quot;.
      </p>
    </div>
  );
}

"use client";
import { useEffect, useRef, useState } from "react";
import { Gift, Loader2 } from "lucide-react";
import { giftCardPreviewAction } from "@/app/agendar/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";

export interface GiftApplied {
  code: string;
  balanceCents: number;
  label: string;
}

/** "Tem um vale-presente?" na revisão do agendamento. */
export function GiftCodeBox({
  slug,
  serviceIds,
  startsAt,
  blocked,
  initialCode,
  applied,
  discountCents,
  onApply,
}: {
  slug: string;
  serviceIds: string[];
  startsAt?: string;
  /** Há um cupom aplicado: vale e cupom não somam. */
  blocked?: boolean;
  initialCode?: string | null;
  applied: GiftApplied | null;
  discountCents: number;
  onApply: (g: GiftApplied | null) => void;
}) {
  const [code, setCode] = useState(initialCode ?? "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const auto = useRef(false);

  async function apply(c: string) {
    setLoading(true);
    const r = await giftCardPreviewAction(slug, c, serviceIds, startsAt);
    setLoading(false);
    if (r.ok) {
      setError(null);
      onApply({ code: r.code, balanceCents: r.balanceCents, label: r.label });
    } else setError(r.error);
  }

  useEffect(() => {
    if (auto.current || !initialCode || applied) return;
    auto.current = true;
    void apply(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aplica o código do link uma única vez
  }, []);

  if (blocked && !applied) {
    return (
      <p className="mt-3 rounded-2xl border border-dashed border-champagne/70 p-4 text-[13px] text-muted" data-testid="gift-blocked">
        O vale-presente não soma com cupom. Para usar um vale, remova o cupom.
      </p>
    );
  }
  if (applied) {
    return (
      <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-800" data-testid="gift-applied">
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
          <Gift className="size-4 shrink-0" /> Vale <b className="font-mono">{applied.code}</b>
          <span className="whitespace-nowrap">aplicado: −{formatMoney(discountCents)}</span>
          {applied.balanceCents > discountCents ? <span className="text-[12px] text-emerald-700">(sobra {formatMoney(applied.balanceCents - discountCents)} no vale)</span> : null}
        </span>
        <button type="button" className="text-[13px] text-gold-dark underline" onClick={() => onApply(null)}>
          Remover
        </button>
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-2xl border border-dashed border-champagne/70 p-4" data-testid="gift-box">
      <label htmlFor="gift-code" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-ink/80">
        <Gift className="size-4 text-gold" /> Tem um vale-presente?
      </label>
      <div className="flex gap-2">
        <Input
          id="gift-code"
          className="font-mono uppercase"
          placeholder="VP-XXXX-XXXX"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setError(null);
          }}
          data-testid="gift-code-input"
        />
        <Button type="button" variant="outline" className="h-11" disabled={!code.trim() || loading} onClick={() => void apply(code)} data-testid="gift-code-apply">
          {loading ? <Loader2 className="animate-spin" /> : null} Usar
        </Button>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-[13px] text-rose-600" data-testid="gift-code-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

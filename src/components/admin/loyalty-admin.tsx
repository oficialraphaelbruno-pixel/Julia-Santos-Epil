"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Gift, Loader2, Minus, Plus, Undo2 } from "lucide-react";
import { adjustLoyaltyAction, applyLoyaltyAction, unapplyLoyaltyAction } from "@/app/admin/actions/loyalty";
import { LoyaltyStamps } from "@/components/site/loyalty-stamps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, formatMoney } from "@/lib/format";

export interface LoyaltyCardData {
  required: number;
  cardStamps: number;
  stampsTotal: number;
  rewardsAvailable: number;
  rewardExpiresAt: string | null;
  rewardsUsed: number;
  rewardName: string;
}

/** Ficha da cliente: cartão de carimbos + ajuste manual com motivo. */
export function LoyaltyClientCard({
  clientId,
  card,
  adjustments,
  canEdit,
  tz,
}: {
  clientId: string;
  card: LoyaltyCardData;
  adjustments: { delta: number; reason: string; created_at: string }[];
  canEdit: boolean;
  tz: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [delta, setDelta] = useState(1);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const left = card.required - card.cardStamps;
  return (
    <div className="space-y-3" data-testid="loyalty-client-card">
      <LoyaltyStamps required={card.required} stamps={card.cardStamps} rewardReady={card.rewardsAvailable > 0} size="sm" />
      <p className="text-[13.5px] text-ink/80">
        {card.rewardsAvailable > 0 ? (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
            🎁 {card.rewardName} de presente disponível{card.rewardExpiresAt ? ` até ${formatDate(card.rewardExpiresAt, tz)}` : ""}
          </span>
        ) : (
          <>
            {card.cardStamps} de {card.required} carimbos · falta{left === 1 ? "" : "m"} {left} para o presente
          </>
        )}
        {card.rewardsUsed ? <span className="text-muted"> · {card.rewardsUsed} presente(s) já usado(s)</span> : null}
      </p>
      {adjustments.length ? (
        <ul className="space-y-0.5 text-[12.5px] text-muted">
          {adjustments.map((a, i) => (
            <li key={i}>
              {formatDate(a.created_at, tz)}: {a.delta > 0 ? `+${a.delta}` : a.delta} carimbo(s) — {a.reason}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit ? (
        open ? (
          <form
            className="space-y-2 rounded-2xl bg-ivory p-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const r = await adjustLoyaltyAction({ clientId, delta, reason });
                if (r.ok) {
                  toast.success(r.message ?? "Ajustado.");
                  setOpen(false);
                  setReason("");
                  router.refresh();
                } else toast.error(r.error);
              });
            }}
          >
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setDelta((d) => Math.max(-20, d - 1 === 0 ? -1 : d - 1))} aria-label="Menos">
                <Minus />
              </Button>
              <span className="min-w-20 text-center font-medium" data-testid="loyalty-delta">
                {delta > 0 ? `+${delta}` : delta} carimbo{Math.abs(delta) === 1 ? "" : "s"}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => setDelta((d) => Math.min(20, d + 1 === 0 ? 1 : d + 1))} aria-label="Mais">
                <Plus />
              </Button>
            </div>
            <Input placeholder="Motivo (ex.: atendimento antes do sistema)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} data-testid="loyalty-reason" />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending} data-testid="loyalty-adjust-save">
                {pending ? <Loader2 className="animate-spin" /> : null} Salvar ajuste
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        ) : (
          <button type="button" className="text-[13px] text-gold-dark underline" onClick={() => setOpen(true)} data-testid="loyalty-adjust">
            Ajustar carimbos
          </button>
        )
      ) : null}
    </div>
  );
}

/** Agendamento: usar ou remover o presente de fidelidade. */
export function LoyaltyAppointmentBox({
  appointmentId,
  applied,
  discountCents,
  available,
  rewardName,
  expiresAt,
  tz,
}: {
  appointmentId: string;
  applied: boolean;
  discountCents: number;
  available: boolean;
  rewardName: string;
  expiresAt: string | null;
  tz: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  function run(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? "Pronto.");
        router.refresh();
      } else toast.error(r.error ?? "Erro.");
    });
  }
  if (applied) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 p-4 text-[14px] text-emerald-900" data-testid="loyalty-applied">
        <span className="flex items-center gap-2">
          <Gift className="size-4" /> Presente de fidelidade usado: {rewardName} (− {formatMoney(discountCents)})
        </span>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => unapplyLoyaltyAction(appointmentId))} data-testid="loyalty-unapply">
          {pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Remover presente
        </Button>
      </div>
    );
  }
  if (!available) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-[14px] text-emerald-900" data-testid="loyalty-available">
      <span className="flex items-center gap-2">
        <Gift className="size-4 shrink-0" /> A cliente tem uma {rewardName} de presente{expiresAt ? ` (até ${formatDate(expiresAt, tz)})` : ""}.
      </span>
      <Button size="sm" disabled={pending} onClick={() => run(() => applyLoyaltyAction(appointmentId))} data-testid="loyalty-apply">
        {pending ? <Loader2 className="animate-spin" /> : <Gift />} Usar presente neste agendamento
      </Button>
    </div>
  );
}

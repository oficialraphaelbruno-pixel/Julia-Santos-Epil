"use client";
import { Gift, Plus } from "lucide-react";
import { LoyaltyStamps } from "@/components/site/loyalty-stamps";
import { formatDate, formatMoney } from "@/lib/format";
import type { LoyaltyPreview } from "@/app/agendar/actions";

/** Faixa do Programa de Fidelidade no agendamento (dados + revisão). */
export function LoyaltyBanner({
  loyalty,
  qualifies,
  couponApplied,
  canInclude,
  onInclude,
  compact = false,
}: {
  loyalty: LoyaltyPreview;
  qualifies: boolean;
  couponApplied: boolean;
  canInclude: boolean;
  onInclude: () => void;
  compact?: boolean;
}) {
  const left = Math.max(0, loyalty.required - loyalty.cardStamps);
  const until = loyalty.rewardExpiresAt ? formatDate(loyalty.rewardExpiresAt, "America/Sao_Paulo") : null;

  if (!loyalty.rewardAvailable) {
    if (compact) return null;
    return (
      <div className="space-y-2 rounded-2xl border border-champagne/60 bg-cream/60 p-4" data-testid="loyalty-banner" data-state="progress">
        <p className="text-[14px] text-ink">
          💮 {loyalty.firstName ? `${loyalty.firstName}, você` : "Você"} está no nosso <b>Programa de Fidelidade</b>: {loyalty.cardStamps} de {loyalty.required}{" "}
          carimbos. {left === 0 ? "" : `Falta${left === 1 ? "" : "m"} ${left} para ganhar ${loyalty.rewardName} de presente!`}
        </p>
        <LoyaltyStamps required={loyalty.required} stamps={loyalty.cardStamps} size="sm" />
        <p className="text-[12px] text-muted">Cada atendimento concluído vale 1 carimbo.</p>
      </div>
    );
  }

  if (couponApplied) {
    return (
      <p className="rounded-2xl bg-cream px-3 py-2 text-[12.5px] text-ink/80" data-testid="loyalty-banner" data-state="coupon">
        🎁 Seu presente de fidelidade ({loyalty.rewardName}) não junta com cupom e fica guardado para o próximo agendamento{until ? ` (válido até ${until})` : ""}.
      </p>
    );
  }

  if (qualifies) {
    return (
      <div className="space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-4" data-testid="loyalty-banner" data-state="applied">
        <p className="flex items-start gap-2 text-[14px] text-emerald-900">
          <Gift className="mt-0.5 size-4 shrink-0" />
          <span>
            <b>Parabéns{loyalty.firstName ? `, ${loyalty.firstName}` : ""}!</b> Você completou seu Cartão Fidelidade: a <b>{loyalty.rewardName}</b> deste
            agendamento é presente nosso (− {formatMoney(loyalty.rewardValueCents)}). 💛
          </span>
        </p>
        {!compact ? <LoyaltyStamps required={loyalty.required} stamps={loyalty.required} rewardReady size="sm" /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4" data-testid="loyalty-banner" data-state="available">
      <p className="flex items-start gap-2 text-[14px] text-emerald-900">
        <Gift className="mt-0.5 size-4 shrink-0" />
        <span>
          <b>Você ganhou uma {loyalty.rewardName} de presente</b> no nosso Programa de Fidelidade! 🎁 Ela vale para um agendamento que inclua a{" "}
          {loyalty.rewardName}
          {until ? ` (até ${until})` : ""}.
        </span>
      </p>
      {canInclude && loyalty.rewardBookableOnline ? (
        <button
          type="button"
          onClick={onInclude}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-emerald-700 px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-emerald-800"
          data-testid="loyalty-include"
        >
          <Plus className="size-4" /> Incluir minha {loyalty.rewardName} de presente
        </button>
      ) : null}
      <p className="text-[12px] text-emerald-900/80">Se preferir, o presente fica guardado para outro agendamento.</p>
    </div>
  );
}

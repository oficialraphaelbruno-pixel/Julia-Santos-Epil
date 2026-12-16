"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { CalendarHeart, Gift, Loader2, Stamp } from "lucide-react";
import { loyaltyCardAction } from "@/app/fidelidade/actions";
import { LoyaltyStamps } from "@/components/site/loyalty-stamps";
import { formatDate, formatMoney } from "@/lib/format";
import type { LoyaltyCard } from "@/lib/loyalty";

/** Consulta do Cartão Fidelidade (WhatsApp + e-mail do cadastro). Usado na página /fidelidade e na Mel. */
export function LoyaltyCardLookup({ slug, bookingHref, compact = false }: { slug: string; bookingHref: string | null; compact?: boolean }) {
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [pending, start] = useTransition();

  if (card) {
    const left = card.required - card.cardStamps;
    const ready = card.rewardsAvailable > 0;
    return (
      <div className={compact ? "space-y-3 rounded-2xl bg-white p-3 shadow-soft" : "space-y-4 rounded-3xl border border-champagne/60 bg-white p-6 shadow-soft"} data-testid="loyalty-card">
        <p className={compact ? "text-[13.5px] text-ink" : "font-display text-2xl text-ink"}>
          {card.firstName ? `${card.firstName}, este` : "Este"} é o seu Cartão Fidelidade 💛
        </p>
        <LoyaltyStamps required={card.required} stamps={card.cardStamps} rewardReady={ready} size={compact ? "sm" : "md"} />
        {ready ? (
          <p className="flex items-start gap-2 rounded-2xl bg-emerald-50 p-3 text-[14px] text-emerald-900" data-testid="loyalty-card-reward">
            <Gift className="mt-0.5 size-4 shrink-0" />
            <span>
              <b>Parabéns!</b> Você ganhou uma <b>{card.rewardName}</b> de presente ({formatMoney(card.rewardValueCents)})
              {card.rewardExpiresAt ? `, válida até ${formatDate(card.rewardExpiresAt, "America/Sao_Paulo")}` : ""}. É só agendar incluindo a {card.rewardName} com o
              mesmo WhatsApp e e-mail: o presente entra sozinho no resumo.
            </span>
          </p>
        ) : (
          <p className="text-[14px] text-ink/80" data-testid="loyalty-card-progress">
            Você tem <b>{card.cardStamps}</b> de <b>{card.required}</b> carimbos. Falta{left === 1 ? "" : "m"} <b>{left}</b> atendimento{left === 1 ? "" : "s"} para
            ganhar uma <b>{card.rewardName}</b> de presente!
          </p>
        )}
        {card.rewardsUsed ? <p className="text-[12.5px] text-muted">Você já ganhou {card.rewardsUsed} presente(s) com a gente. Obrigada pela confiança!</p> : null}
        {bookingHref ? (
          <Link
            href={bookingHref}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gold-dark px-4 py-2.5 text-[14px] font-medium text-white"
          >
            <CalendarHeart className="size-4" /> {ready ? "Agendar com meu presente" : "Agendar meu próximo horário"}
          </Link>
        ) : null}
      </div>
    );
  }

  const inputCls =
    "h-11 w-full rounded-full border border-line bg-ivory px-4 text-[14px] outline-none focus:border-champagne focus:ring-4 focus:ring-champagne/15";
  return (
    <form
      className={compact ? "space-y-2 rounded-2xl bg-white p-3 shadow-soft" : "space-y-3 rounded-3xl border border-line bg-white p-6 shadow-soft"}
      data-testid="loyalty-lookup"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await loyaltyCardAction({ slug, phone, email });
          if (r.ok) setCard(r.card);
          else setError(r.error);
        });
      }}
    >
      <p className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
        <Stamp className="size-4 text-gold" /> Ver meu Cartão Fidelidade
      </p>
      <input type="tel" inputMode="tel" autoComplete="tel" required placeholder="WhatsApp com DDD" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} aria-label="WhatsApp com DDD" data-testid="loyalty-phone" />
      <input type="email" inputMode="email" autoComplete="email" required placeholder="E-mail do cadastro" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} aria-label="E-mail do cadastro" data-testid="loyalty-email" />
      <button type="submit" disabled={pending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gold-dark text-[14px] font-medium text-white disabled:opacity-60" data-testid="loyalty-lookup-submit">
        {pending ? <Loader2 className="size-4 animate-spin" /> : null} Ver meus carimbos
      </button>
      {error ? (
        <p className="text-[12.5px] text-rose-600" role="alert" data-testid="loyalty-lookup-error">
          {error}
        </p>
      ) : (
        <p className="text-[12px] text-muted">Use o mesmo WhatsApp e e-mail do seu agendamento. Seus dados não aparecem para outras pessoas.</p>
      )}
    </form>
  );
}

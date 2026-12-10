"use client";
import { useState } from "react";
import { ChevronDown, Gift, MessageCircleHeart, TicketPercent } from "lucide-react";
import { NewsletterForm } from "@/components/site/newsletter-form";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * "Quero saber sobre desconto" (página Dúvidas): explica como os cupons funcionam,
 * oferece tirar dúvidas com a Mel e inscreve o e-mail com a etiqueta "desconto".
 */
export function DiscountExplainer({
  slug,
  facts,
  referral,
  melAvailable,
  bookingHref,
}: {
  slug: string;
  facts: string[];
  referral: { rewardLabel: string; friendLabel: string | null } | null;
  melAvailable: boolean;
  bookingHref: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section id="descontos" className="mt-8 scroll-mt-6 rounded-3xl border-2 border-champagne/60 bg-white p-5 shadow-soft sm:p-6" data-testid="faq-desconto">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left"
        data-testid="faq-desconto-abrir"
      >
        <span className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-cream text-gold">
            <TicketPercent className="size-5" />
          </span>
          <span>
            <span className="block font-display text-xl text-ink sm:text-2xl">Quero saber sobre desconto 🏷️</span>
            <span className="block text-[13.5px] text-muted">Como funcionam os cupons e como receber os próximos</span>
          </span>
        </span>
        <ChevronDown className={cn("size-5 shrink-0 text-gold transition", open && "rotate-180")} aria-hidden />
      </button>

      {open ? (
        <div className="mt-5 space-y-5" data-testid="faq-desconto-conteudo">
          <div className="rounded-2xl bg-ivory p-4">
            <p className="mb-2 text-sm font-semibold text-ink">Como funcionam os cupons</p>
            <ul className="space-y-1.5 text-[14px] leading-relaxed text-ink/80">
              {facts.map((f) => (
                <li key={f}>{f.replace(/^-\s*/, "• ")}</li>
              ))}
            </ul>
          </div>

          {referral ? (
            <p className="flex items-start gap-2 rounded-2xl border border-line px-4 py-3 text-[14px] text-ink/80" data-testid="faq-desconto-indicacao">
              <Gift className="mt-0.5 size-4 shrink-0 text-gold" />
              <span>
                <b>Indique uma amiga:</b> quando ela for atendida, você ganha {referral.rewardLabel} no próximo agendamento
                {referral.friendLabel ? ` e ela ganha ${referral.friendLabel} no primeiro` : ""}. Não acumula com cupom.
              </span>
            </p>
          ) : null}

          <div className="rounded-2xl border border-champagne/60 p-4">
            <p className="mb-1 text-sm font-semibold text-ink">Receba os cupons no seu e-mail</p>
            <p className="mb-3 text-[13px] text-muted">Avisamos você quando tiver desconto. Dá para sair da lista quando quiser.</p>
            <NewsletterForm slug={slug} source="faq" interest="desconto" />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            {melAvailable ? (
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                data-testid="faq-desconto-mel"
                onClick={() => window.dispatchEvent(new CustomEvent("mel:ask", { detail: { question: "Quero saber sobre descontos e cupons. Como funciona?" } }))}
              >
                <MessageCircleHeart /> Tirar dúvidas com a Mel
              </Button>
            ) : null}
            {bookingHref ? (
              <Button asChild className="flex-1">
                <a href={bookingHref}>Já tenho um cupom: agendar</a>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

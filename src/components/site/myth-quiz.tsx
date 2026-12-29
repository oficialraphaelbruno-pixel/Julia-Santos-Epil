"use client";
import Link from "next/link";
import { useState } from "react";
import { CalendarHeart, Check, X } from "lucide-react";
import { WhatsAppIcon } from "@/components/site/icons";
import { MYTH_QUESTIONS, mythResult } from "@/lib/myth-quiz";

const GOLD = "bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_50%,#92702e_100%)] text-white shadow-[0_8px_20px_-8px_rgba(146,112,46,0.65)]";
const CTA = `flex min-h-13 w-full items-center justify-center gap-2 rounded-full px-6 text-[15px] font-medium ${GOLD}`;

export function MythQuiz({ bookingHref, whatsappHref, offer, benefits }: { bookingHref: string | null; whatsappHref: string | null; offer: string | null; benefits: string[] }) {
  const [index, setIndex] = useState(-1);
  const [picked, setPicked] = useState<boolean | null>(null);
  const [hits, setHits] = useState(0);
  const total = MYTH_QUESTIONS.length;
  const q = MYTH_QUESTIONS[index];

  const book = bookingHref ? (
    <Link href={bookingHref} className={CTA} data-testid="mitos-agendar">
      <CalendarHeart className="size-5" /> Agendar meu horário
    </Link>
  ) : null;

  if (index < 0) {
    return (
      <div className="card-premium animate-fade-up p-6 text-center sm:p-10">
        <h1 className="text-3xl leading-tight text-ink sm:text-4xl">Depilação com cera: mito ou verdade?</h1>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-muted">{total} afirmações rápidas para separar o que é boato do que ajuda de verdade.</p>
        <button type="button" onClick={() => setIndex(0)} className={`mt-8 ${CTA}`} data-testid="mitos-comecar">
          Começar
        </button>
      </div>
    );
  }

  if (!q) {
    const r = mythResult(hits);
    return (
      <div className="card-premium animate-fade-up p-6 sm:p-10" data-testid="mitos-resultado">
        <p className="text-center text-sm text-muted">
          Você acertou {hits} de {total}
        </p>
        <h2 className="mt-2 text-center font-display text-3xl text-ink">{r.title}</h2>
        <p className="mt-3 text-center text-[15px] leading-relaxed text-ink/85">{r.text}</p>
        <ul className="mt-6 space-y-3 rounded-3xl bg-ivory p-5 text-[15px] text-ink">
          {benefits.map((b) => (
            <li key={b} className="flex gap-3">
              <Check className="mt-0.5 size-5 shrink-0 text-gold" /> {b}
            </li>
          ))}
        </ul>
        {offer ? <p className="mt-5 text-center font-display text-lg text-gold-dark">{offer}</p> : null}
        <div className="mt-5 space-y-3">
          {book}
          {whatsappHref ? (
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1f9d55] text-[15px] font-medium text-white">
              <WhatsAppIcon className="size-5" /> Tirar dúvida no WhatsApp
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  const right = picked === q.truth;
  return (
    <div className="card-premium p-6 sm:p-10">
      <p className="text-[13px] text-muted">
        {index + 1} de {total}
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-cream">
        <div className="h-full rounded-full bg-gold transition-all duration-500" style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>
      <h2 className="mt-8 font-display text-2xl leading-snug text-ink">{q.statement}</h2>
      <div className="mt-6 grid grid-cols-2 gap-3">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            disabled={picked !== null}
            onClick={() => {
              setPicked(v);
              if (v === q.truth) setHits((h) => h + 1);
            }}
            className={`min-h-14 rounded-2xl border text-[16px] font-medium transition ${picked === v ? "border-gold bg-cream" : "border-line bg-white hover:border-champagne"}`}
            data-testid={v ? "mitos-verdade" : "mitos-mito"}
          >
            {v ? "Verdade" : "Mito"}
          </button>
        ))}
      </div>
      {picked !== null ? (
        <div className="mt-6 animate-fade-up" aria-live="polite">
          <p className={`flex items-center gap-2 font-medium ${right ? "text-emerald-700" : "text-rose-700"}`}>
            {right ? <Check className="size-5" /> : <X className="size-5" />}
            {right ? "Acertou!" : "Não foi dessa vez."} É {q.truth ? "verdade" : "mito"}.
          </p>
          <p className="mt-2 text-[15px] leading-relaxed text-ink/85">{q.why}</p>
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              setIndex(index + 1);
            }}
            className={`mt-6 ${CTA}`}
            data-testid="mitos-proxima"
          >
            {index < total - 1 ? "Próxima" : "Ver resultado"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

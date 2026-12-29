"use client";
import Link from "next/link";
import { useState } from "react";
import { CalendarHeart, Check, ChevronRight, Heart } from "lucide-react";
import { WhatsAppIcon } from "@/components/site/icons";
import { pixelTrack } from "@/lib/pixel";
import type { PainQuiz } from "@/lib/pain-quiz";

const CTA =
  "flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_50%,#92702e_100%)] px-6 text-[15px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(146,112,46,0.65)]";

export function PainQuizView({ quiz, photoUrl, bookingHref, whatsappHref }: { quiz: PainQuiz; photoUrl: string | null; bookingHref: string | null; whatsappHref: string | null }) {
  const [index, setIndex] = useState(-1);
  const [picked, setPicked] = useState<number | null>(null);
  const [last, setLast] = useState(0);
  const total = quiz.questions.length;
  const q = quiz.questions[index];

  const photo = photoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photoUrl} alt="Julia Santos" className="mx-auto size-28 rounded-full border-4 border-champagne/50 object-cover object-top shadow-lift" />
  ) : null;

  if (index < 0) {
    return (
      <div className="card-premium animate-fade-up p-6 text-center sm:p-10" data-testid="pq-inicio">
        {photo}
        <p className="mt-6 text-[12px] uppercase tracking-[0.25em] text-gold-dark">{quiz.eyebrow}</p>
        <h1 className="mt-3 text-3xl leading-tight text-ink sm:text-4xl">{quiz.headline}</h1>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-muted">{quiz.lead}</p>
        <button type="button" onClick={() => setIndex(0)} className={`mt-8 ${CTA}`} data-testid="pq-comecar">
          {quiz.start}
        </button>
        <p className="mt-4 text-[12.5px] text-muted">Leva 1 minuto. Suas respostas não são guardadas.</p>
      </div>
    );
  }

  if (!q) {
    const r = quiz.results[last] ?? quiz.results[0];
    return (
      <div className="card-premium animate-fade-up p-6 sm:p-10" data-testid="pq-resultado">
        {photo}
        <h2 className="mt-5 text-center font-display text-3xl leading-snug text-ink">{r.title}</h2>
        <p className="mt-3 text-center text-[15px] leading-relaxed text-ink/85">{r.text}</p>
        <p className="mt-7 font-display text-lg text-gold-dark">Como funciona</p>
        <ul className="mt-3 space-y-3 rounded-3xl bg-ivory p-5 text-[15px] text-ink">
          {quiz.steps.map((s) => (
            <li key={s} className="flex gap-3">
              <Check className="mt-0.5 size-5 shrink-0 text-gold" /> {s}
            </li>
          ))}
        </ul>
        {quiz.offer ? <p className="mt-5 rounded-2xl border border-champagne/70 p-4 text-center text-[15px] text-gold-dark">{quiz.offer}</p> : null}
        <div className="mt-5 space-y-3">
          {bookingHref ? (
            <Link href={bookingHref} className={CTA} data-testid="pq-agendar">
              <CalendarHeart className="size-5" /> {quiz.cta}
            </Link>
          ) : null}
          {whatsappHref ? (
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1f9d55] text-[15px] font-medium text-white">
              <WhatsAppIcon className="size-5" /> Ainda com receio? Fale no WhatsApp
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  const lastQuestion = index === total - 1;
  return (
    <div className="card-premium p-6 sm:p-10">
      <p className="text-[13px] text-muted">
        Pergunta {index + 1} de {total}
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-cream">
        <div className="h-full rounded-full bg-gold transition-all duration-500" style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>
      <h2 className="mt-7 font-display text-2xl leading-snug text-ink">{q.title}</h2>
      <div className="mt-5 space-y-3">
        {q.options.map((o, i) => (
          <button
            key={o.label}
            type="button"
            disabled={picked !== null}
            onClick={() => {
              // Na última pergunta a escolha já define o resultado.
              if (lastQuestion) {
                setLast(i);
                setIndex(total);
                pixelTrack("QuizConcluido", true);
                window.scrollTo({ top: 0, behavior: "smooth" });
              } else setPicked(i);
            }}
            className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left text-[15px] text-ink transition ${picked === i ? "border-gold bg-cream" : "border-line bg-white hover:border-champagne"}`}
            data-testid="pq-opcao"
          >
            {o.label} <ChevronRight className="size-5 shrink-0 text-muted" />
          </button>
        ))}
      </div>
      {picked !== null ? (
        <div className="mt-6 animate-fade-up" aria-live="polite">
          <p className="flex gap-3 rounded-2xl bg-ivory p-4 text-[15px] leading-relaxed text-ink">
            <Heart className="mt-1 size-4 shrink-0 text-gold" /> {q.options[picked].reply}
          </p>
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              setIndex(index + 1);
            }}
            className={`mt-5 ${CTA}`}
            data-testid="pq-proxima"
          >
            Continuar
          </button>
        </div>
      ) : null}
    </div>
  );
}

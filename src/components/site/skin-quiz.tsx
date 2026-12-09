"use client";
import Image from "next/image";
import Link from "next/link";
import { useState, useTransition } from "react";
import { CalendarHeart, ChevronRight, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { saveQuizResultAction } from "@/app/quiz/actions";
import { NewsletterForm } from "@/components/site/newsletter-form";
import { InstagramIcon, WhatsAppIcon } from "@/components/site/icons";
import { QUIZ_QUESTIONS, QUIZ_RESULTS, scoreQuiz, type QuizResult } from "@/lib/skin-quiz";
import { cn } from "@/lib/utils";

export function SkinQuiz({
  slug,
  photoUrl,
  bookingHref,
  whatsappHref,
  instagramHref,
  instagramHandle,
  source,
}: {
  slug: string;
  photoUrl: string | null;
  bookingHref: string | null;
  whatsappHref: string | null;
  instagramHref: string | null;
  instagramHandle: string | null;
  source: string | null;
}) {
  const [stage, setStage] = useState<"welcome" | "questions" | "result">("welcome");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<QuizResult>("evolving");
  const [pending, start] = useTransition();
  const total = QUIZ_QUESTIONS.length;
  const q = QUIZ_QUESTIONS[index];

  function answer(option: number) {
    if (picked !== null) return;
    setPicked(option);
    setTimeout(() => {
      const next = [...answers, option];
      setAnswers(next);
      setPicked(null);
      if (index < total - 1) {
        setIndex(index + 1);
        return;
      }
      const local = scoreQuiz(next);
      if (local) setResult(local.result);
      start(async () => {
        const r = await saveQuizResultAction({ slug, answers: next, source }).catch(() => ({ ok: false as const }));
        if (r.ok) setResult(r.result);
        setStage("result");
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }, 350);
  }

  function restart() {
    setStage("welcome");
    setIndex(0);
    setAnswers([]);
    setPicked(null);
  }

  const photo = photoUrl ? (
    <span className="relative mx-auto block size-28 overflow-hidden rounded-full border-4 border-champagne/50 shadow-lift">
      <Image src={photoUrl} alt="Julia Santos" fill sizes="112px" className="object-cover object-top" />
    </span>
  ) : null;

  if (stage === "welcome") {
    return (
      <div className="card-premium animate-fade-up p-6 text-center sm:p-10" data-testid="quiz-inicio">
        {photo}
        <h1 className="mt-6 text-3xl leading-tight text-ink sm:text-4xl">
          Descubra se sua pele está pronta para a epilação <span aria-hidden>✨</span>
        </h1>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-muted">
          Responda este quiz rápido e entenda como cuidar da sua pele antes, durante e depois da epilação com segurança e conforto.
        </p>
        <button
          type="button"
          onClick={() => setStage("questions")}
          className="mt-8 inline-flex h-13 items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_50%,#92702e_100%)] px-8 text-[15px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(146,112,46,0.65)] transition hover:brightness-[1.06]"
          data-testid="quiz-comecar"
        >
          👉 Começar quiz
        </button>
        <p className="mt-4 text-[12.5px] text-muted">São só {total} perguntas rápidas.</p>
      </div>
    );
  }

  if (stage === "questions") {
    const percent = Math.round(((index + 1) / total) * 100);
    return (
      <div className="card-premium p-6 sm:p-10" data-testid="quiz-pergunta">
        <div className="flex items-center justify-between text-[13px] text-muted">
          <span>
            Pergunta {index + 1} de {total}
          </span>
          <span>{percent}%</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-cream">
          <div className="h-full rounded-full bg-gold transition-all duration-500" style={{ width: `${percent}%` }} />
        </div>
        <h2 key={q.id} className="mt-8 animate-fade-up font-display text-2xl leading-snug text-ink">
          {q.question}
        </h2>
        <div className="mt-6 space-y-3">
          {q.options.map((o, i) => (
            <button
              key={o}
              type="button"
              disabled={picked !== null || pending}
              onClick={() => answer(i)}
              className={cn(
                "group flex w-full items-center justify-between rounded-2xl border bg-white px-5 py-4 text-left text-[15px] text-ink transition",
                picked === i ? "border-gold bg-cream" : "border-line hover:border-champagne hover:bg-ivory",
              )}
              data-testid="quiz-opcao"
            >
              <span>{o}</span>
              <ChevronRight className={cn("size-5 text-muted transition group-hover:translate-x-0.5 group-hover:text-gold", picked === i && "text-gold")} />
            </button>
          ))}
        </div>
        {pending ? (
          <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" /> Calculando seu resultado…
          </p>
        ) : null}
      </div>
    );
  }

  const r = QUIZ_RESULTS[result];
  return (
    <div className="space-y-6" data-testid="quiz-resultado" data-result={result}>
      <div className="card-premium animate-fade-up p-6 sm:p-10">
        <p className="flex items-center justify-center gap-2 font-display text-lg text-gold-dark">
          <Sparkles className="size-5" /> Seu resultado <Sparkles className="size-5" />
        </p>
        <div className="mt-5 rounded-3xl bg-[linear-gradient(135deg,#fbf6ec,#f3e7cf)] p-6 text-center">
          {photo}
          <h1 className="mt-5 font-display text-2xl text-ink sm:text-3xl">{r.label}</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink/85">{r.description}</p>
          <p className="mt-4 font-display italic text-gold-dark">👉 {r.highlight}</p>
        </div>

        <div className="mt-6 space-y-3">
          {bookingHref ? (
            <Link
              href={bookingHref}
              className="flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_50%,#92702e_100%)] text-[15px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(146,112,46,0.65)]"
              data-testid="quiz-agendar"
            >
              <CalendarHeart className="size-5" /> Agendar meu horário agora
            </Link>
          ) : null}
          {whatsappHref ? (
            <div>
              <p className="mb-2 text-center text-[13px] text-muted">Ficou com alguma dúvida?</p>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1f9d55] text-[15px] font-medium text-white"
                data-testid="quiz-whatsapp"
              >
                <WhatsAppIcon className="size-5" /> Falar com a Julia no WhatsApp
              </a>
            </div>
          ) : null}
          <Link href="/duvidas#pre" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-champagne/70 bg-white px-5 py-2 text-center text-[14px] font-medium text-gold-dark" data-testid="quiz-cuidados">
            <Sparkles className="size-4 shrink-0" /> Cuidados antes e depois de cada procedimento
          </Link>
        </div>

        {instagramHref ? (
          <div className="mt-6 border-t border-line pt-6 text-center">
            <p className="mb-3 text-[13px] leading-relaxed text-muted">Quer ver resultados reais, orientações e bastidores do cuidado com a pele?</p>
            <a
              href={instagramHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 w-full flex-wrap items-center justify-center gap-x-2 rounded-full border border-champagne/70 bg-white px-5 py-2 text-[14px] text-ink"
              data-testid="quiz-instagram"
            >
              <InstagramIcon className="size-4 text-gold" /> Siga no Instagram <span className="font-medium text-gold-dark">{instagramHandle}</span>
            </a>
          </div>
        ) : null}
      </div>

      <div className="rounded-3xl bg-ink p-6 text-white sm:p-8">
        <p className="ornament !justify-start !text-champagne before:hidden">Fique por dentro</p>
        <h2 className="mt-3 font-display text-2xl">Receba promoções e cupons de desconto</h2>
        <div className="mt-4 rounded-2xl bg-white p-4">
          <NewsletterForm slug={slug} source="quiz" />
        </div>
      </div>

      <button type="button" onClick={restart} className="mx-auto flex items-center gap-1.5 text-sm text-muted underline underline-offset-4">
        <RotateCcw className="size-3.5" /> Refazer o quiz
      </button>
    </div>
  );
}

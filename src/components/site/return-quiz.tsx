"use client";
import Image from "next/image";
import Link from "next/link";
import { useState, useTransition } from "react";
import { CalendarHeart, Check, ChevronRight, Gift, HeartHandshake, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { saveReturnQuizAction, unsubscribeReturnAction } from "@/app/retorno/actions";
import { WhatsAppIcon } from "@/components/site/icons";
import { RETURN_QUIZ, type ReturnResult } from "@/lib/return-quiz";
import { cn } from "@/lib/utils";

const GOLD_BTN =
  "flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_50%,#92702e_100%)] px-6 text-[15px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(146,112,46,0.65)] transition hover:brightness-[1.06]";

export function ReturnQuiz({
  token,
  firstName,
  service,
  photoUrl,
  bookingHref,
  bookingSameHref,
  whatsappHref,
  alreadyAnswered,
}: {
  token: string;
  firstName: string;
  service: string;
  photoUrl: string | null;
  bookingHref: string;
  bookingSameHref: string;
  whatsappHref: string | null;
  alreadyAnswered: boolean;
}) {
  const [stage, setStage] = useState<"welcome" | "questions" | "result">("welcome");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<ReturnResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const total = RETURN_QUIZ.length;
  const q = RETURN_QUIZ[index];

  const photo = photoUrl ? (
    <span className="relative mx-auto block size-24 overflow-hidden rounded-full border-4 border-champagne/50 shadow-lift">
      <Image src={photoUrl} alt="Julia Santos" fill sizes="96px" className="object-cover object-top" />
    </span>
  ) : null;

  function answer(value: string) {
    if (picked !== null) return;
    setPicked(value);
    setTimeout(() => {
      const next = [...answers, value];
      setAnswers(next);
      setPicked(null);
      if (index < total - 1) {
        setIndex(index + 1);
        return;
      }
      start(async () => {
        const r = await saveReturnQuizAction({ token, answers: next }).catch(() => ({ ok: false as const, error: "Falha de conexão." }));
        if (r.ok) {
          setResult(r.result);
          setStage("result");
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else setError(r.error);
      });
    }, 320);
  }

  if (stage === "welcome") {
    return (
      <div className="card-premium animate-fade-up p-6 text-center sm:p-10" data-testid="retorno-inicio">
        {photo}
        <p className="ornament mt-6">Quiz de retorno</p>
        <h1 className="mt-3 text-3xl leading-tight text-ink sm:text-4xl">
          {firstName ? `Oi, ${firstName}!` : "Oi!"} Como você está desde o último atendimento? <span aria-hidden>💛</span>
        </h1>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-muted">
          São {total} perguntas rapidinhas sobre a sua pele e o seu último procedimento (<b className="text-ink">{service}</b>). No final, você já vê o melhor jeito de garantir o
          seu próximo horário.
        </p>
        <button type="button" onClick={() => setStage("questions")} className={cn(GOLD_BTN, "mx-auto mt-8 w-auto px-8")} data-testid="retorno-comecar">
          <Sparkles className="size-5" /> {alreadyAnswered ? "Responder de novo" : "Começar (1 minuto)"}
        </button>
        <Link href={bookingSameHref} className="mt-4 inline-block text-sm text-gold-dark underline underline-offset-4" data-testid="retorno-pular">
          Prefiro já agendar
        </Link>
      </div>
    );
  }

  if (stage === "questions") {
    const percent = Math.round(((index + 1) / total) * 100);
    return (
      <div className="card-premium p-6 sm:p-10" data-testid="retorno-pergunta">
        <div className="flex items-center justify-between text-[13px] text-muted">
          <span>
            Pergunta {index + 1} de {total}
          </span>
          <span>{percent}%</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-cream">
          <div className="h-full rounded-full bg-gold transition-all duration-500" style={{ width: `${percent}%` }} />
        </div>
        <h2 key={q.key} className="mt-8 animate-fade-up font-display text-2xl leading-snug text-ink">
          {q.question(service)}
        </h2>
        <div className="mt-6 space-y-3">
          {q.options.map((o) => (
            <button
              key={o.value}
              type="button"
              disabled={picked !== null || pending}
              onClick={() => answer(o.value)}
              className={cn(
                "group flex w-full items-center gap-3 rounded-2xl border bg-white px-5 py-4 text-left text-[15px] text-ink transition",
                picked === o.value ? "border-gold bg-cream" : "border-line hover:border-champagne hover:bg-ivory",
              )}
              data-testid="retorno-opcao"
            >
              <span className="text-xl" aria-hidden>
                {o.emoji}
              </span>
              <span className="flex-1">{o.label(service)}</span>
              {picked === o.value ? <Check className="size-5 text-gold" /> : <ChevronRight className="size-5 text-muted transition group-hover:translate-x-0.5 group-hover:text-gold" />}
            </button>
          ))}
        </div>
        {pending ? (
          <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" /> Preparando a sua recomendação…
          </p>
        ) : null}
        {error ? <p className="mt-6 text-center text-sm text-rose-700">{error}</p> : null}
      </div>
    );
  }

  const r = result!;
  const primaryWa = r.primary === "whatsapp" && whatsappHref;
  return (
    <div className="space-y-6" data-testid="retorno-resultado" data-primary={r.primary}>
      <div className="card-premium animate-fade-up p-6 sm:p-10">
        <p className="flex items-center justify-center gap-2 font-display text-lg text-gold-dark">
          <Sparkles className="size-5" /> Sua recomendação <Sparkles className="size-5" />
        </p>
        <div className="mt-5 rounded-3xl bg-[linear-gradient(135deg,#fbf6ec,#f3e7cf)] p-6 text-center">
          {photo}
          <h1 className="mt-5 font-display text-2xl text-ink sm:text-3xl" data-testid="retorno-titulo">
            {r.title}
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink/85" data-testid="retorno-texto">
            {r.text}
          </p>
        </div>

        {r.showReferral ? (
          <p className="mt-5 flex items-start gap-2 rounded-2xl border border-champagne/60 bg-white px-4 py-3 text-[14px] text-ink/80">
            <Gift className="mt-0.5 size-4 shrink-0 text-gold" /> Peça o seu link de indicação para a Mel, a assistente do site, ou para a Julia pelo WhatsApp.
          </p>
        ) : null}

        <div className="mt-6 space-y-3">
          {primaryWa ? (
            <a href={whatsappHref!} target="_blank" rel="noopener noreferrer" className="flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[#1f9d55] text-[15px] font-medium text-white" data-testid="retorno-whatsapp">
              <WhatsAppIcon className="size-5" /> Falar com a Julia no WhatsApp
            </a>
          ) : null}
          <Link href={r.primary === "agendar_mesmo" ? bookingSameHref : bookingHref} className={primaryWa ? "flex h-12 w-full items-center justify-center gap-2 rounded-full border border-champagne/70 bg-white text-[15px] font-medium text-gold-dark" : GOLD_BTN} data-testid="retorno-agendar">
            <CalendarHeart className="size-5" /> {r.primary === "agendar_mesmo" ? `Agendar ${service}` : "Ver horários livres"}
          </Link>
          {!primaryWa && whatsappHref ? (
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line bg-white text-[14px] text-ink">
              <HeartHandshake className="size-4 text-gold" /> Prefiro falar com a Julia
            </a>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          setStage("welcome");
          setIndex(0);
          setAnswers([]);
        }}
        className="mx-auto flex items-center gap-1.5 text-sm text-muted underline underline-offset-4"
      >
        <RotateCcw className="size-3.5" /> Refazer o quiz
      </button>
    </div>
  );
}

export function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const [pending, start] = useTransition();
  if (state === "done") {
    return (
      <p className="mt-6 rounded-2xl bg-emerald-50 px-4 py-3 text-[15px] text-emerald-800" data-testid="sair-ok">
        Pronto! Você não vai mais receber nossos e-mails de novidades e lembretes. Se mudar de ideia, é só se inscrever de novo no site. 💛
      </p>
    );
  }
  return (
    <div className="mt-6">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await unsubscribeReturnAction(token).catch(() => ({ ok: false }));
            setState(r.ok ? "done" : "error");
          })
        }
        className="inline-flex h-12 items-center gap-2 rounded-full border border-line bg-white px-6 text-[15px] font-medium text-ink hover:bg-ivory"
        data-testid="sair-confirmar"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : null} Sair da lista
      </button>
      {state === "error" ? <p className="mt-3 text-sm text-rose-700">Link inválido ou expirado. Responda o e-mail que a gente tira você da lista.</p> : null}
    </div>
  );
}

"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Check, Copy, HeartHandshake, Loader2 } from "lucide-react";
import { melReferralLinkAction } from "@/app/mel/actions";
import { WhatsAppIcon } from "@/components/site/icons";

/** Gera o link pessoal de indicação (WhatsApp + e-mail do cadastro) com botões copiar e WhatsApp. */
export function ReferralLinkBox({
  slug,
  visitorName,
  whatsappHref,
  bookingHref,
  friendLabel,
}: {
  slug: string;
  visitorName: string | null;
  whatsappHref: string | null;
  bookingHref: string | null;
  friendLabel: string | null;
}) {
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [result, setResult] = useState<{ link: string; firstName: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  if (result) {
    const share = `Amiga, agenda pelo meu link! ✨${friendLabel ? ` Você ganha ${friendLabel} no primeiro horário.` : ""} ${result.link}`;
    return (
      <div className="space-y-2 rounded-2xl bg-white p-3 shadow-soft" data-testid="mel-indicacao-link">
        <p className="text-[13.5px] text-ink">Prontinho{result.firstName ? `, ${result.firstName}` : ""}! 💛 Este é o seu link pessoal. Copie e envie para a sua amiga:</p>
        <p className="break-all rounded-xl bg-ivory p-2.5 font-mono text-[12.5px] text-gold-deep" data-testid="mel-indicacao-url">
          {result.link}
        </p>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-gold-dark px-4 py-2 text-[13px] font-medium text-white"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(result.link);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                /* o link continua visível para copiar à mão */
              }
            }}
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Link copiado!" : "Copiar meu link"}
          </button>
          <a
            href={`https://api.whatsapp.com/send?text=${encodeURIComponent(share)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1f9d55] px-4 py-2 text-[13px] font-medium text-white"
          >
            <WhatsAppIcon className="size-4" /> Enviar pelo WhatsApp
          </a>
        </div>
        <p className="text-[12px] text-muted">
          Quando ela agendar por esse link, a indicação fica registrada. Depois que ela for atendida, o seu desconto entra sozinho no seu próximo agendamento.
        </p>
      </div>
    );
  }

  return (
    <form
      className="space-y-2 rounded-2xl bg-white p-3 shadow-soft"
      data-testid="mel-indicacao-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await melReferralLinkAction({ slug, phone, email });
          if (r.ok) setResult({ link: r.link, firstName: r.firstName || visitorName || "" });
          else {
            setError(r.error);
            setNotFound(Boolean(r.notFound));
          }
        });
      }}
    >
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
        <HeartHandshake className="size-4 text-gold" /> Gerar meu link de indicação
      </p>
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        required
        placeholder="WhatsApp com DDD"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        className="h-11 w-full rounded-full border border-line bg-ivory px-4 text-[14px] outline-none focus:border-champagne focus:ring-4 focus:ring-champagne/15"
        aria-label="WhatsApp com DDD"
      />
      <input
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        placeholder="E-mail do cadastro"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="h-11 w-full rounded-full border border-line bg-ivory px-4 text-[14px] outline-none focus:border-champagne focus:ring-4 focus:ring-champagne/15"
        aria-label="E-mail do cadastro"
      />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gold-dark text-[14px] font-medium text-white disabled:opacity-60"
        data-testid="mel-indicacao-gerar"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : null} Gerar meu link
      </button>
      {error ? (
        <div className="space-y-2 text-[12.5px] text-rose-600" role="alert">
          <p>{error}</p>
          {notFound ? (
            <p className="text-muted">
              O programa é para quem já tem cadastro.{" "}
              {bookingHref ? (
                <Link href={bookingHref} className="text-gold-dark underline">
                  Agende seu primeiro horário
                </Link>
              ) : null}
              {whatsappHref ? (
                <>
                  {bookingHref ? " ou " : ""}
                  <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="text-gold-dark underline">
                    fale com a gente no WhatsApp
                  </a>
                </>
              ) : null}
              .
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}


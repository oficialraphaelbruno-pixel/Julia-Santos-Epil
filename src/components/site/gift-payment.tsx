"use client";
import { useState, useTransition } from "react";
import { BellRing, Check, CreditCard, Loader2, QrCode, ShieldCheck } from "lucide-react";
import { informGiftPixAction } from "@/app/vale-presente/actions";
import { CopyButton } from "@/components/ui/copy-button";
import { formatMoney } from "@/lib/format";

/** Pagamento do vale: cartão (InfinitePay, automático) e Pix na chave do studio (a equipe confirma). */
export function GiftPayment({
  id,
  amountCents,
  checkoutUrl,
  checkoutPix,
  pix,
  informed,
}: {
  id: string;
  amountCents: number;
  checkoutUrl: string | null;
  checkoutPix: boolean;
  pix: { payload: string | null; qrSvg: string | null; keyDisplay: string; keyValue: string | null; holder: string | null; bank: string | null } | null;
  informed: boolean;
}) {
  const [msg, setMsg] = useState<string | null>(informed ? "Recebemos seu aviso! Assim que o studio conferir o Pix, o vale é enviado por e-mail. 💛" : null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const showPix = pix && (pix.payload || pix.keyValue) && !(checkoutUrl && checkoutPix);
  return (
    <div className="space-y-5" data-testid="gift-payment">
      {checkoutUrl ? (
        <div className="rounded-3xl border border-line bg-white p-5 shadow-soft">
          <p className="mb-3 flex items-center gap-2 font-medium text-ink">
            <CreditCard className="size-5 text-gold" /> {checkoutPix ? "Pagar com Pix ou cartão" : "Pagar com cartão"}
          </p>
          <a
            href={checkoutUrl}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gold-dark text-[15px] font-medium text-white"
            data-testid="gift-pay-card"
          >
            <CreditCard className="size-4" /> {checkoutPix ? "Pagar agora" : "Pagar com cartão"} · {formatMoney(amountCents)}
          </a>
          <p className="mt-2 flex items-start justify-center gap-1.5 text-center text-[12.5px] text-muted">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" /> Pagamento seguro pela InfinitePay. O vale é liberado e enviado por e-mail na hora.
            No cartão, a taxa da InfinitePay é acrescentada no valor final.
          </p>
        </div>
      ) : null}
      {showPix && pix ? (
        <div className="rounded-3xl border border-line bg-white p-5 shadow-soft" data-testid="gift-pix">
          <p className="mb-3 flex items-center gap-2 font-medium text-ink">
            <QrCode className="size-5 text-gold" /> Pagar com Pix (sem taxa)
          </p>
          {pix.payload ? (
            <>
              <p className="mb-1.5 text-[13px] font-medium text-ink/80">Pix Copia e Cola</p>
              <p className="break-all rounded-xl bg-ivory p-3 font-mono text-[11px] leading-relaxed text-ink/70">{pix.payload}</p>
              <CopyButton value={pix.payload} label="Copiar código Pix" successMessage="Código Pix copiado!" className="mt-2 w-full" />
            </>
          ) : null}
          {pix.qrSvg ? (
            <div className="mt-4 flex justify-center">
              <div className="size-48 rounded-2xl border border-line bg-white p-2 [&_svg]:h-full [&_svg]:w-full" role="img" aria-label="QR code do Pix" dangerouslySetInnerHTML={{ __html: pix.qrSvg }} />
            </div>
          ) : null}
          <dl className="mt-4 space-y-1.5 border-t border-line/70 pt-3 text-[13.5px]">
            {pix.keyDisplay ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Chave Pix</dt>
                <dd className="font-medium">{pix.keyDisplay}</dd>
              </div>
            ) : null}
            {pix.holder ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Favorecida</dt>
                <dd className="text-right font-medium">{pix.holder}</dd>
              </div>
            ) : null}
            {pix.bank ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Banco</dt>
                <dd className="font-medium">{pix.bank}</dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Valor</dt>
              <dd className="font-medium">{formatMoney(amountCents)}</dd>
            </div>
          </dl>
          {msg ? (
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-[13.5px] text-emerald-800" data-testid="gift-pix-informed">
              <Check className="mt-0.5 size-4 shrink-0" /> {msg}
            </p>
          ) : (
            <button
              type="button"
              disabled={pending}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-champagne bg-white text-[14px] font-medium text-gold-dark"
              data-testid="gift-pix-inform"
              onClick={() =>
                start(async () => {
                  setErr(null);
                  const r = await informGiftPixAction(id);
                  if (r.ok) setMsg(r.message ?? "Recebemos seu aviso.");
                  else setErr(r.error);
                })
              }
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : <BellRing className="size-4" />} Já fiz o Pix
            </button>
          )}
          {err ? <p className="mt-2 text-center text-[12.5px] text-rose-600">{err}</p> : null}
          <p className="mt-2 text-center text-[12px] text-muted">No Pix, o vale é liberado assim que o studio confirmar o pagamento.</p>
        </div>
      ) : null}
    </div>
  );
}

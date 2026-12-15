"use client";
import { useState, useTransition } from "react";
import { BellRing, Check, CreditCard, Landmark, Loader2, QrCode, ShieldCheck, Timer } from "lucide-react";
import { informDepositPaidAction } from "@/app/agendamento/actions";
import { CopyButton } from "@/components/ui/copy-button";
import { Button } from "@/components/ui/button";
import { WhatsAppIcon } from "@/components/site/icons";
import { formatDateTime, formatMoney } from "@/lib/format";
import { PIX_KEY_TYPE_LABEL } from "@/lib/pix";
import { whatsappLink } from "@/lib/whatsapp";
import type { DepositInfo } from "@/lib/pix-server";

/** Instruções para pagamento do sinal via Pix (passo a passo + copia e cola + QR code + chave). */
export function DepositCard({
  deposit,
  tz,
  reference,
  whatsapp,
  informToken = null,
}: {
  deposit: DepositInfo;
  tz: string;
  reference: string;
  whatsapp: string | null;
  /** Link pessoal do agendamento: permite avisar o studio que o Pix foi feito. */
  informToken?: string | null;
}) {
  const amount = formatMoney(deposit.amountCents);
  const full = Boolean(deposit.full);
  const what = full ? "o pagamento" : "o sinal";
  const keyLabel = PIX_KEY_TYPE_LABEL[deposit.keyType ?? ""] ?? "chave";
  // Link da InfinitePay sem Pix ativo (sem chave cadastrada lá): Pix direto na chave aberto + cartão pelo link.
  const cardOnly = Boolean(deposit.checkoutUrl) && !deposit.checkoutPix;
  const checkout = deposit.checkoutUrl ? (
    <div className={cardOnly ? "mt-6 border-t border-line/70 pt-5" : "mt-5"} data-testid="deposit-checkout">
      {cardOnly ? <p className="mb-2 text-sm font-semibold text-ink">Prefere pagar no cartão?</p> : null}
      <Button asChild size="lg" className="w-full" variant={cardOnly ? "outline" : undefined}>
        <a href={deposit.checkoutUrl} data-testid="pay-deposit-link">
          <CreditCard />{" "}
          {cardOnly
            ? full
              ? "Pagar com cartão"
              : "Pagar sinal com cartão"
            : full
              ? "Pagar agora (Pix ou cartão)"
              : "Pagar sinal agora (Pix ou cartão)"}
        </a>
      </Button>
      <p className="mt-2 flex items-start justify-center gap-1.5 text-center text-[12.5px] text-muted">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" /> Pagamento seguro pela InfinitePay. Seu horário é confirmado
        automaticamente, sem precisar enviar comprovante.
      </p>
      <p className="mt-2 rounded-lg bg-cream px-3 py-2 text-center text-[12.5px] text-muted" data-testid="deposit-fee-note">
        {cardOnly ? null : (
          <>
            <b className="text-ink">Pix:</b> você paga exatamente o valor {full ? "do procedimento" : "do sinal"}.{" "}
          </>
        )}
        <b className="text-ink">Cartão</b> (à vista ou parcelado): a taxa da InfinitePay é acrescentada e fica por conta da cliente. O valor
        final aparece na tela de pagamento antes de você confirmar.
      </p>
    </div>
  ) : null;
  return (
    <div className="rounded-3xl border-2 border-champagne/70 bg-white p-6 text-left shadow-soft" data-testid="deposit-card">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold-dark">{full ? "Pagamento completo para confirmar o horário" : "Sinal para confirmar o horário"}</p>
          <p className="mt-1 font-display text-3xl text-ink" data-testid="deposit-amount">
            {amount}
          </p>
          <p className="text-[13px] text-muted">
            {deposit.checkoutUrl ? "Pix ou cartão" : "Pagamento via Pix"} · {full ? "procedimento já pago: no dia é só aproveitar" : "o valor é descontado do total no dia do atendimento"}
          </p>
        </div>
        <span className="grid size-11 place-items-center rounded-full bg-cream text-gold">
          <QrCode className="size-5" />
        </span>
      </div>

      {deposit.dueAt ? (
        <p className="mt-4 flex items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <Timer className="size-4 shrink-0" /> Envie {what} até {formatDateTime(deposit.dueAt, tz)} para manter a reserva.
        </p>
      ) : null}

      {deposit.checkoutUrl && !cardOnly ? checkout : null}

      <ManualPix collapsed={!!deposit.checkoutUrl && !cardOnly} titled={cardOnly}>
      <div className="mt-5 rounded-2xl bg-ivory p-4" data-testid="deposit-steps">
        <p className="mb-2 text-sm font-semibold text-ink">{full ? "Como pagar" : "Como pagar o sinal"}</p>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-ink/80">
          <li>Abra o aplicativo do seu banco e entre na área <b>Pix</b>.</li>
          <li>
            Escolha uma das opções:
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>
                <b>Pix Copia e Cola</b> (mais fácil no celular): toque em &ldquo;Copiar código Pix&rdquo; abaixo e cole no app do banco. O valor
                já vem preenchido.
              </li>
              <li>
                <b>Ler QR Code</b>: se estiver no computador, aponte a câmera do celular para o QR Code abaixo.
              </li>
              {deposit.keyDisplay ? (
                <li>
                  <b>Pagar com chave</b>: use a chave {keyLabel.toLowerCase()} <b>{deposit.keyDisplay}</b> e digite o valor de {amount}.
                </li>
              ) : null}
            </ul>
          </li>
          <li>
            Antes de confirmar, confira o valor ({amount})
            {deposit.holder ? (
              <>
                {" "}
                e o nome da favorecida: <b>{deposit.holder}</b>
              </>
            ) : null}
            .
          </li>
          <li>Envie o comprovante pelo WhatsApp (botão no final), informando a referência {reference}.</li>
          <li>Pronto! Assim que o studio identificar o pagamento, seu horário é confirmado e você recebe a confirmação por e-mail.</li>
        </ol>
      </div>

      {deposit.payload ? (
        <div className="mt-5">
          <p className="mb-1.5 text-[13px] font-medium text-ink/80">Pix Copia e Cola</p>
          <p className="break-all rounded-xl bg-ivory p-3 font-mono text-[11px] leading-relaxed text-ink/70" data-testid="pix-payload">
            {deposit.payload}
          </p>
          <CopyButton value={deposit.payload} label="Copiar código Pix" className="mt-2 w-full" />
        </div>
      ) : null}

      {deposit.qrSvg ? (
        <div className="mt-5 flex flex-col items-center gap-2">
          <p className="text-[13px] font-medium text-ink/80">QR Code do Pix</p>
          <div
            className="size-52 rounded-2xl border border-line bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
            aria-label="QR code do Pix"
            role="img"
            dangerouslySetInnerHTML={{ __html: deposit.qrSvg }}
          />
        </div>
      ) : null}

      <dl className="mt-5 space-y-2 border-t border-line/70 pt-4 text-sm">
        {deposit.keyDisplay ? (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">Chave Pix ({keyLabel})</dt>
            <dd className="flex items-center gap-2 font-medium">
              {deposit.keyDisplay}
              {deposit.keyValue ? <CopyButton value={deposit.keyValue} label="Copiar" size="sm" variant="soft" /> : null}
            </dd>
          </div>
        ) : null}
        {deposit.holder ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Favorecida</dt>
            <dd className="text-right font-medium">{deposit.holder}</dd>
          </div>
        ) : null}
        {deposit.bank ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Banco</dt>
            <dd className="flex items-center gap-1.5 text-right font-medium">
              <Landmark className="size-3.5 text-gold" /> {deposit.bank}
            </dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Valor</dt>
          <dd className="font-medium">{amount}</dd>
        </div>
      </dl>
      {deposit.instructions ? <p className="mt-4 whitespace-pre-line text-[13px] text-ink/75">{deposit.instructions}</p> : null}
      {informToken ? <InformDepositButton token={informToken} /> : null}
      {whatsapp ? (
        <Button asChild variant="whatsapp" className="mt-5 w-full">
          <a
            href={whatsappLink(whatsapp, `Olá! Segue o comprovante do ${full ? "pagamento" : "sinal"} do meu agendamento ${reference} (${amount}). ✨`)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <WhatsAppIcon /> Enviar comprovante pelo WhatsApp
          </a>
        </Button>
      ) : null}
      </ManualPix>
      {cardOnly ? checkout : null}
    </div>
  );
}

/** Com a InfinitePay ligada, o Pix manual fica recolhido como alternativa. */
function ManualPix({ collapsed, titled = false, children }: { collapsed: boolean; titled?: boolean; children: React.ReactNode }) {
  if (titled) {
    return (
      <div data-testid="pix-direto">
        <p className="mt-5 flex items-center gap-2 text-sm font-semibold text-ink">
          <QrCode className="size-4 text-gold" /> Pagar com Pix (sem taxa)
        </p>
        {children}
      </div>
    );
  }
  if (!collapsed) return <>{children}</>;
  return (
    <details className="mt-5 rounded-2xl border border-line/70 px-4 py-3" data-testid="manual-pix">
      <summary className="cursor-pointer text-[13.5px] font-medium text-ink/80">Prefere fazer o Pix direto para a chave? (precisa enviar o comprovante)</summary>
      {children}
    </details>
  );
}

/** "Já fiz o Pix do sinal": avisa o studio (notificação no painel) para conferir e confirmar o horário. */
function InformDepositButton({ token }: { token: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (message) {
    return (
      <p className="mt-5 flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-[13.5px] text-emerald-800" data-testid="sinal-informado">
        <Check className="mt-0.5 size-4 shrink-0" /> {message}
      </p>
    );
  }
  return (
    <div className="mt-5">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={pending}
        data-testid="informar-sinal"
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await informDepositPaidAction(token);
            if (r.ok) setMessage(r.message ?? "Recebemos seu aviso.");
            else setError(r.error);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <BellRing />} Já fiz o Pix do sinal
      </Button>
      <p className="mt-1.5 text-center text-[12px] text-muted">Avisamos o studio na hora para conferir o pagamento.</p>
      {error ? (
        <p className="mt-1 text-center text-[12.5px] text-rose-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

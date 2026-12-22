"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Gift, Loader2 } from "lucide-react";
import { createGiftOrderAction } from "@/app/vale-presente/actions";
import { GiftCardArt } from "@/components/site/gift-card-art";
import { formatMoney, parseMoneyToCents } from "@/lib/format";
import { GIFT_CUSTOM_MAX_CENTS, GIFT_CUSTOM_MIN_CENTS, giftTheme } from "@/lib/gift-themes";
import { cn } from "@/lib/utils";
import type { GiftCampaign } from "@/lib/gift-cards";

export function GiftOrderForm({
  slug,
  amounts,
  services,
  campaigns,
  validDays,
}: {
  slug: string;
  amounts: number[];
  services: { id: string; name: string; price_cents: number }[];
  campaigns: GiftCampaign[];
  validDays: number;
}) {
  const router = useRouter();
  const [campaignId, setCampaignId] = useState<string | null>(campaigns[0]?.id ?? null);
  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const [kind, setKind] = useState<"valor" | "procedimento">(amounts.length ? "valor" : "procedimento");
  const [amount, setAmount] = useState<number | null>(amounts[0] ?? null);
  const [custom, setCustom] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const customCents = parseMoneyToCents(customValue) ?? 0;
  const customOk = customCents >= GIFT_CUSTOM_MIN_CENTS && customCents <= GIFT_CUSTOM_MAX_CENTS;
  const amountCents = custom ? (customOk ? customCents : 0) : (amount ?? 0);
  const [serviceId, setServiceId] = useState<string | null>(services[0]?.id ?? null);
  const [buyerName, setBuyerName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [message, setMessage] = useState(campaign?.default_message ?? "");
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const price = kind === "valor" ? amountCents : (services.find((s) => s.id === serviceId)?.price_cents ?? 0);
  const label = kind === "valor" ? (amountCents ? `Vale de ${formatMoney(amountCents)}` : "") : (services.find((s) => s.id === serviceId)?.name ?? "");

  const input = "h-12 w-full rounded-2xl border border-line bg-white px-4 text-[15px] outline-none focus:border-champagne focus:ring-4 focus:ring-champagne/15";
  const chip = (on: boolean) =>
    cn("rounded-full border px-4 py-2.5 text-[14.5px] transition", on ? "border-gold-dark bg-gold-dark text-white shadow-soft" : "border-line bg-white text-ink hover:border-champagne");

  return (
    <form
      className="space-y-8"
      data-testid="gift-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await createGiftOrderAction({
            slug,
            campaignId,
            kind,
            amountCents: amountCents || undefined,
            serviceId,
            buyerName,
            buyerEmail,
            buyerPhone,
            recipientName,
            recipientEmail,
            message,
            terms: terms as true,
          });
          if (r.ok && r.data) router.push(`/vale-presente/pedido/${r.data.id}`);
          else if (!r.ok) setError(r.error);
        });
      }}
    >
      {campaigns.length > 1 ? (
        <section>
          <p className="mb-3 font-medium text-ink">Ocasião</p>
          <div className="flex flex-wrap gap-2">
            {campaigns.map((c) => (
              <button
                key={c.id}
                type="button"
                className={chip(c.id === campaignId)}
                onClick={() => {
                  setCampaignId(c.id);
                  if (!message || campaigns.some((x) => x.default_message === message)) setMessage(c.default_message);
                }}
              >
                {giftTheme(c.theme).emoji} {c.name}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <p className="mb-3 font-medium text-ink">O que você quer presentear?</p>
        {amounts.length && services.length ? (
          <div className="mb-3 flex gap-2">
            <button type="button" className={chip(kind === "valor")} onClick={() => setKind("valor")} data-testid="gift-kind-valor">
              Um valor
            </button>
            <button type="button" className={chip(kind === "procedimento")} onClick={() => setKind("procedimento")} data-testid="gift-kind-procedimento">
              Um procedimento
            </button>
          </div>
        ) : null}
        {kind === "valor" ? (
          <div data-testid="gift-amounts">
            <div className="flex flex-wrap gap-2">
              {amounts.map((a) => (
                <button key={a} type="button" className={chip(!custom && a === amount)} onClick={() => (setAmount(a), setCustom(false))}>
                  {formatMoney(a)}
                </button>
              ))}
              <button type="button" className={chip(custom)} onClick={() => setCustom(true)} data-testid="gift-custom">
                Outro valor
              </button>
            </div>
            {custom ? (
              <div className="mt-3">
                <input className={`${input} max-w-60`} inputMode="decimal" placeholder="Ex.: 80,00" aria-label="Valor do vale em reais" value={customValue} onChange={(e) => setCustomValue(e.target.value)} autoFocus data-testid="gift-custom-value" />
                <p className="mt-1 text-[13px] text-muted">
                  Você escolhe: de {formatMoney(GIFT_CUSTOM_MIN_CENTS)} a {formatMoney(GIFT_CUSTOM_MAX_CENTS)}.
                </p>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2" data-testid="gift-services">
            {services.map((s) => (
              <button key={s.id} type="button" className={cn(chip(s.id === serviceId), "flex items-center justify-between gap-3 rounded-2xl text-left")} onClick={() => setServiceId(s.id)}>
                <span>{s.name}</span>
                <span className="shrink-0 text-[13px] opacity-80">{formatMoney(s.price_cents)}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <p className="font-medium text-ink sm:col-span-2">Para quem é o presente?</p>
        <input className={input} placeholder="Nome de quem vai ganhar *" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} required data-testid="gift-recipient-name" />
        <input className={input} type="email" placeholder="E-mail dela (opcional: enviamos o vale direto)" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} data-testid="gift-recipient-email" />
        <textarea
          className={`${input} h-28 py-3 sm:col-span-2`}
          placeholder="Mensagem para ela (opcional)"
          maxLength={400}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          data-testid="gift-message"
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <p className="font-medium text-ink sm:col-span-2">Seus dados</p>
        <input className={input} placeholder="Seu nome *" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} required autoComplete="name" data-testid="gift-buyer-name" />
        <input className={input} type="tel" placeholder="Seu WhatsApp *" value={buyerPhone} onChange={(e) => setBuyerPhone(e.target.value)} required autoComplete="tel" data-testid="gift-buyer-phone" />
        <input className={`${input} sm:col-span-2`} type="email" placeholder="Seu e-mail * (o vale chega aqui também)" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} required autoComplete="email" data-testid="gift-buyer-email" />
      </section>

      <GiftCardArt theme={campaign?.theme} label={label || "—"} to={recipientName || "…"} from={buyerName || "…"} message={message} testId="gift-preview" />

      <label className="flex items-start gap-3 text-[13.5px] leading-relaxed text-ink/80">
        <input type="checkbox" className="mt-1 size-4 accent-[#b68d40]" checked={terms} onChange={(e) => setTerms(e.target.checked)} data-testid="gift-terms" />
        <span>
          Entendi que o vale-presente tem validade de {validDays} dias depois do pagamento, é usado no agendamento pelo código, não é trocado por dinheiro e, se for de
          valor, o saldo que sobrar continua no vale até a validade.
        </span>
      </label>

      {error ? (
        <p className="rounded-2xl bg-rose-50 px-4 py-3 text-[14px] text-rose-700" role="alert" data-testid="gift-error">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || !price}
        className="inline-flex h-13 w-full items-center justify-center gap-2 rounded-full bg-gold-dark py-3.5 text-[16px] font-medium text-white shadow-soft disabled:opacity-60"
        data-testid="gift-submit"
      >
        {pending ? <Loader2 className="size-5 animate-spin" /> : <Gift className="size-5" />} Continuar para o pagamento · {formatMoney(price)}
      </button>
    </form>
  );
}

"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Gift, Loader2 } from "lucide-react";
import { createGiftOrderAction } from "@/app/vale-presente/actions";
import { GiftCardArt } from "@/components/site/gift-card-art";
import { formatDuration, formatMoney } from "@/lib/format";
import { GIFT_MAX_MINUTES, giftTheme } from "@/lib/gift-themes";
import { cn } from "@/lib/utils";
import type { GiftCampaign } from "@/lib/gift-cards";

export function GiftOrderForm({
  slug,
  services,
  campaigns,
  validDays,
}: {
  slug: string;
  services: { id: string; name: string; price_cents: number; duration_minutes: number }[];
  campaigns: GiftCampaign[];
  validDays: number;
}) {
  const router = useRouter();
  const [campaignId, setCampaignId] = useState<string | null>(campaigns[0]?.id ?? null);
  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const [picked, setPicked] = useState<string[]>([]);
  const chosen = services.filter((s) => picked.includes(s.id));
  const minutes = chosen.reduce((n, s) => n + s.duration_minutes, 0);
  const [buyerName, setBuyerName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [message, setMessage] = useState(campaign?.default_message ?? "");
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const price = chosen.reduce((n, s) => n + s.price_cents, 0);
  const label = chosen.map((s) => s.name).join(" + ");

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
            serviceIds: chosen.map((s) => s.id),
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
        <p className="font-medium text-ink">Quais procedimentos você quer presentear?</p>
        <p className="mb-3 text-[13px] text-muted">Pode escolher mais de um, até {GIFT_MAX_MINUTES / 60} horas no total.</p>
        <div className="grid gap-2 sm:grid-cols-2" data-testid="gift-services">
          {services.map((s) => {
            const on = picked.includes(s.id);
            const full = !on && minutes + s.duration_minutes > GIFT_MAX_MINUTES;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                disabled={full}
                className={cn(chip(on), "flex items-center justify-between gap-3 rounded-2xl text-left disabled:opacity-40")}
                onClick={() => setPicked((cur) => (on ? cur.filter((x) => x !== s.id) : [...cur, s.id]))}
              >
                <span>
                  <span className="block">{s.name}</span>
                  <span className="block text-[12px] opacity-75">{formatDuration(s.duration_minutes)}</span>
                </span>
                <span className="shrink-0 text-[13px] opacity-80">{formatMoney(s.price_cents)}</span>
              </button>
            );
          })}
        </div>
        {chosen.length ? (
          <p className="mt-3 rounded-2xl bg-white px-4 py-3 text-[14px] text-ink" data-testid="gift-total">
            {chosen.length} {chosen.length === 1 ? "procedimento" : "procedimentos"} · {formatDuration(minutes)} · <b>{formatMoney(price)}</b>
          </p>
        ) : null}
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
          Entendi que o vale-presente tem validade de {validDays} dias depois do pagamento, é usado no agendamento pelo código, não é trocado por dinheiro. Os procedimentos
          podem ser feitos no mesmo dia ou separados, até a validade.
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

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { GiftPayment } from "@/components/site/gift-payment";
import { getPublicBookingData, getPublicBusiness } from "@/lib/public-data";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getGiftCard, giftCheckoutUrl, giftLabel } from "@/lib/gift-cards";
import { giftTheme } from "@/lib/gift-themes";
import { buildDepositInfo } from "@/lib/pix-server";
import { formatDate, formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Meu vale-presente", robots: { index: false, follow: false } };

export default async function GiftOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await getGiftCard(id);
  if (!g) notFound();
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business || business.id !== g.business_id) notFound();
  const t = giftTheme(g.theme);
  const waiting = g.status === "aguardando";
  const { settings } = await getPublicBookingData(business.id);
  const checkoutUrl = waiting ? await giftCheckoutUrl(g) : null;
  const pix =
    waiting && settings
      ? await buildDepositInfo({ amountCents: g.amount_cents, status: "aguardando", dueAt: null, reference: g.code.replace(/-/g, ""), settings, fallbackCity: business.address_city })
      : null;

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-10">
        <p className="ornament">Vale-presente</p>
        <h1 className="mt-4 text-3xl leading-tight text-ink sm:text-4xl" data-testid="gift-order-title">
          {waiting ? "Falta só o pagamento" : "Vale-presente pronto! 🎁"}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          {waiting
            ? "Assim que o pagamento for confirmado, enviamos o vale por e-mail (para você e, se informado, para quem vai ganhar)."
            : `Enviamos o vale para ${g.recipient_email ? "o e-mail de quem vai ganhar e para o seu" : "o seu e-mail"}. Ele vale até ${g.expires_at ? formatDate(g.expires_at, business.timezone) : "—"}.`}
        </p>

        <div className="mt-6 rounded-3xl p-6 text-center shadow-soft" style={{ background: t.soft, border: `2px solid ${t.accent}` }}>
          <p className="text-3xl">{t.emoji}</p>
          <p className="mt-1 text-xs uppercase tracking-[0.25em]" style={{ color: t.accent }}>
            Vale-presente
          </p>
          <p className="mt-2 font-display text-2xl text-ink">{giftLabel(g)}</p>
          <p className="mt-2 text-[14px] text-ink/80">
            Para <b>{g.recipient_name}</b> · de <b>{g.buyer_name}</b>
          </p>
          {g.message ? <p className="mx-auto mt-3 max-w-md font-display text-[16px] italic text-ink/80">“{g.message}”</p> : null}
          {!waiting ? (
            <p className="mt-4 inline-block rounded-xl border border-dashed bg-white px-4 py-2 font-mono text-xl tracking-widest" style={{ borderColor: t.accent, color: t.accent }} data-testid="gift-code">
              {g.code}
            </p>
          ) : (
            <p className="mt-4 text-[13px] text-muted">Valor: {formatMoney(g.amount_cents)}</p>
          )}
        </div>

        <div className="mt-6">
          {waiting ? (
            <GiftPayment
              id={g.id}
              amountCents={g.amount_cents}
              checkoutUrl={checkoutUrl}
              checkoutPix={Boolean(settings?.infinitepay_pix)}
              pix={pix ? { payload: pix.payload, qrSvg: pix.qrSvg, keyDisplay: pix.keyDisplay, keyValue: pix.keyValue, holder: pix.holder, bank: pix.bank } : null}
              informed={Boolean(g.pix_informed_at)}
            />
          ) : (
            <div className="flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-[14px] text-emerald-800" data-testid="gift-paid">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> Pagamento confirmado. Para usar, é só agendar pelo site e digitar o código na revisão do agendamento.
            </div>
          )}
        </div>
        {!waiting ? (
          <Link href={`/agendar/${business.slug}?vale=${g.code}`} className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-gold-dark py-3 text-[15px] font-medium text-white">
            Agendar com o vale
          </Link>
        ) : null}
      </main>
      <SiteFooter business={business} />
    </div>
  );
}

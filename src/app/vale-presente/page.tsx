import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { GiftOrderForm } from "@/components/site/gift-order-form";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { getGiftSettings } from "@/lib/gift-cards";
import { giftTheme } from "@/lib/gift-themes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Vale-presente",
  description: "Presenteie com um momento de cuidado: vale-presente digital, enviado por e-mail.",
};

export default async function GiftPage() {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const settings = await getGiftSettings(business.id, business.timezone);
  const campaign = settings?.campaigns[0] ?? null;
  const t = giftTheme(campaign?.theme);

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-2xl px-5 py-12">
        <p className="ornament">{business.name}</p>
        <h1 className="mt-4 text-4xl leading-tight text-ink sm:text-5xl" data-testid="gift-title">
          {campaign?.headline || "Vale-presente"} {t.emoji}
        </h1>
        {settings && settings.services.length ? (
          <>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
              Presenteie alguém especial com um momento de cuidado. O vale chega por e-mail na hora em que o pagamento é confirmado, com o código para agendar pelo site.
            </p>
            <ul className="mt-5 space-y-2 rounded-2xl border border-champagne/60 bg-white p-4 text-[14px] text-ink/80" data-testid="gift-rules">
              <li><b>Quem compra pode ser qualquer pessoa. Quem usa precisa ser mulher</b>, como nos Termos de Uso.</li>
              <li>Vale por {settings.validDays} dias depois do pagamento. O atendimento precisa acontecer dentro desse prazo.</li>
              <li>Não soma com cupom e não vira dinheiro.</li>
            </ul>
            <div className="mt-10">
              <GiftOrderForm
                slug={business.slug}
                services={settings.services}
                campaigns={settings.campaigns}
                validDays={settings.validDays}
              />
            </div>
          </>
        ) : (
          <p className="mt-4 max-w-xl text-[15px] text-muted" data-testid="gift-off">
            O vale-presente não está disponível no momento. Fale com o studio pelo WhatsApp. 💛
          </p>
        )}
      </main>
      <SiteFooter business={business} />
    </div>
  );
}

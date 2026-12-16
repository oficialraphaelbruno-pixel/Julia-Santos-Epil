import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarHeart, Gift } from "lucide-react";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { LoyaltyCardLookup } from "@/components/site/loyalty-card-lookup";
import { LoyaltyStamps } from "@/components/site/loyalty-stamps";
import { MelWidget } from "@/components/site/mel-widget";
import { Button } from "@/components/ui/button";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { getFaqData, getPublicAssistant } from "@/lib/faq-data";
import { instagramHandle } from "@/lib/faq-content";
import { getLoyaltyRules } from "@/lib/loyalty";
import { loyaltyRuleLines } from "@/lib/loyalty-text";
import { whatsappLink } from "@/lib/whatsapp";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Cartão Fidelidade",
  description: "Acompanhe seus carimbos e o seu presente no Programa de Fidelidade.",
};

export default async function LoyaltyPublicPage() {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const [rules, { settings }, assistant] = await Promise.all([getLoyaltyRules(business.id), getFaqData(business.id), getPublicAssistant(business.id)]);
  const bookingHref = settings?.online_enabled ? `/agendar/${business.slug}` : null;
  const wa = business.whatsapp_phone ? whatsappLink(business.whatsapp_phone, `Olá! Tenho uma dúvida sobre o Cartão Fidelidade da ${business.name}. 💛`) : null;

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-3xl px-5 py-12">
        <p className="ornament">{business.name}</p>
        <h1 className="mt-4 text-4xl leading-tight text-ink sm:text-5xl" data-testid="fidelidade-titulo">
          Cartão Fidelidade 💮
        </h1>
        {rules ? (
          <>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
              Cuidar de você com a gente vale presente: a cada <b className="text-ink">{rules.required} atendimentos</b>, você ganha uma{" "}
              <b className="text-ink">{rules.rewardName}</b> ({formatMoney(rules.rewardValueCents)}) de presente no {rules.required + 1}º.
            </p>
            <div className="mt-6 rounded-3xl border border-champagne/60 bg-cream/50 p-5">
              <LoyaltyStamps required={rules.required} stamps={0} />
              <p className="mt-2 text-[13px] text-muted">Cada atendimento concluído vale 1 carimbo. Completou, ganhou! 🎁</p>
            </div>

            <section className="mt-8" id="meu-cartao">
              <LoyaltyCardLookup slug={business.slug} bookingHref={bookingHref} />
            </section>

            <section className="mt-10" data-testid="fidelidade-regras">
              <h2 className="flex items-center gap-2 font-display text-2xl text-ink">
                <Gift className="size-6 text-gold" /> Como funciona
              </h2>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-[14.5px] leading-relaxed text-ink/80">
                {loyaltyRuleLines(rules).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
              <p className="mt-4 text-[13px] text-muted">
                As regras completas estão nos{" "}
                <Link href="/termos" className="underline">
                  Termos de Uso
                </Link>
                .
              </p>
            </section>
          </>
        ) : (
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted" data-testid="fidelidade-inativo">
            O Programa de Fidelidade não está ativo no momento. Fique de olho nas novidades! 💛
          </p>
        )}
        {bookingHref ? (
          <Button asChild size="lg" className="mt-10">
            <Link href={bookingHref}>
              <CalendarHeart /> Agendar meu horário
            </Link>
          </Button>
        ) : null}
      </main>
      <SiteFooter business={business} />
      {assistant ? (
        <MelWidget
          slug={business.slug}
          name={assistant.name}
          welcome={assistant.welcome}
          services={assistant.services}
          referral={assistant.referral}
          loyalty={assistant.loyalty}
          ownerName={business.name.split(" ")[0]}
          bookingHref={bookingHref}
          whatsappHref={wa}
          instagramHref={business.instagram_url}
          instagramHandle={instagramHandle(business.instagram_url)}
        />
      ) : null}
    </div>
  );
}

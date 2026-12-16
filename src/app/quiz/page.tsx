import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { SkinQuiz } from "@/components/site/skin-quiz";
import { MelWidget } from "@/components/site/mel-widget";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { getFaqData, getPublicAssistant } from "@/lib/faq-data";
import { instagramHandle } from "@/lib/faq-content";
import { cleanSource } from "@/lib/skin-quiz";
import { whatsappLink } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Sua pele está pronta para a epilação?",
  description: "Responda um quiz rápido e entenda como cuidar da sua pele antes, durante e depois da epilação com segurança e conforto.",
};

export default async function QuizPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const sp = await searchParams;
  const [{ settings }, assistant] = await Promise.all([getFaqData(business.id), getPublicAssistant(business.id)]);
  const wa = business.whatsapp_phone
    ? whatsappLink(business.whatsapp_phone, "Olá Julia, gostaria de tirar dúvida referente ao processo de epilação")
    : null;
  const bookingHref = settings?.online_enabled ? `/agendar/${business.slug}` : null;
  const ig = instagramHandle(business.instagram_url);

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-10 sm:py-14">
        <SkinQuiz
          slug={business.slug}
          photoUrl={business.photo_url}
          bookingHref={bookingHref}
          whatsappHref={wa}
          instagramHref={business.instagram_url}
          instagramHandle={ig}
          source={cleanSource(sp.origem) ?? cleanSource(sp.utm_source)}
        />
        <p className="mt-8 text-center text-sm text-muted">Especialista em Epilação & Cuidados com a Pele</p>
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
          instagramHandle={ig}
        />
      ) : null}
    </div>
  );
}

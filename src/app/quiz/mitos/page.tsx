import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MythQuiz } from "@/components/site/myth-quiz";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getFaqData } from "@/lib/faq-data";
import { getPublicBusiness, getPublicCouponsToday } from "@/lib/public-data";
import { whatsappLink } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Depilação com cera: mito ou verdade?",
  description: "Responda ao quiz, descubra o que é mito e agende o seu momento de cuidado.",
};

export default async function MythQuizPage() {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const [{ settings }, coupons] = await Promise.all([getFaqData(business.id), getPublicCouponsToday(business.id, business.timezone)]);
  // Oferta de primeira vez lida do painel: some sozinha se o cupom for desligado.
  const welcome = coupons.find((c) => c.firstBookingOnly);
  const booking = settings?.online_enabled ? `/agendar/${business.slug}${welcome ? `?cupom=${welcome.code}` : ""}` : null;
  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-10 sm:py-14">
        <MythQuiz
          bookingHref={booking}
          whatsappHref={business.whatsapp_phone ? whatsappLink(business.whatsapp_phone, "Olá Julia, fiz o quiz de mitos e fiquei com uma dúvida") : null}
          offer={welcome ? `Primeira vez? Use ${welcome.code}: ${welcome.label}.` : null}
          benefits={[
            "Atendimento exclusivo para mulheres, com privacidade",
            "Espaço acolhedor, para você se sentir confortável e respeitada",
            "Orientações de cuidado antes e depois do atendimento",
            "Agendamento online: você escolhe o dia e o horário",
          ]}
        />
      </main>
      <SiteFooter business={business} />
    </div>
  );
}

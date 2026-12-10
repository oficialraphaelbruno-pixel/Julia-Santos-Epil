import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { ReturnQuiz } from "@/components/site/return-quiz";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { createServiceClient } from "@/lib/supabase/admin";
import { parseReturnAnswers } from "@/lib/return-quiz";
import { whatsappLink } from "@/lib/whatsapp";
import { findJourney } from "../data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Como está a sua pele?", robots: { index: false, follow: false } };

export default async function ReturnQuizPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const j = await findJourney(token);
  const bookingHref = `/agendar/${business.slug}`;

  if (!j || j.business_id !== business.id) {
    return (
      <div className="grain min-h-dvh">
        <SimpleHeader logo={business.logo_url} name={business.name} />
        <main className="mx-auto max-w-xl px-5 py-14 text-center">
          <h1 className="text-3xl text-ink">Este link não está mais disponível</h1>
          <p className="mt-3 text-muted">Mas a agenda continua aberta para você 💛</p>
          <Link href={bookingHref} className="mt-6 inline-flex h-12 items-center rounded-full bg-gold-dark px-6 font-medium text-white">
            Agendar meu horário
          </Link>
        </main>
        <SiteFooter business={business} />
      </div>
    );
  }

  await createServiceClient().from("return_followups").update({ quiz_opened_at: new Date().toISOString() }).eq("id", j.id).is("quiz_opened_at", null);
  const wa = business.whatsapp_phone
    ? whatsappLink(business.whatsapp_phone, `Oi, Julia! Respondi o quiz de retorno e queria falar sobre o meu próximo atendimento (${j.service}). 💛`)
    : null;

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-10 sm:py-14">
        <ReturnQuiz
          token={token}
          firstName={j.firstName}
          service={j.service}
          photoUrl={business.photo_url}
          bookingHref={bookingHref}
          bookingSameHref={j.serviceId ? `${bookingHref}?servico=${j.serviceId}` : bookingHref}
          whatsappHref={wa}
          alreadyAnswered={Boolean(j.quiz && parseReturnAnswers(j.quiz.respostas))}
        />
      </main>
      <SiteFooter business={business} />
    </div>
  );
}

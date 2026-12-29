import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PainQuizView } from "@/components/site/pain-quiz";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getFaqData } from "@/lib/faq-data";
import { formatDuration, formatMoney, todayKey } from "@/lib/format";
import { getLoyaltyRules } from "@/lib/loyalty";
import { buildPainQuiz, type QuizFacts } from "@/lib/pain-quiz";
import { getPublicBusiness, getPublicCouponsToday } from "@/lib/public-data";
import { createServiceClient } from "@/lib/supabase/admin";
import { whatsappLink } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

async function load(tema: string) {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) return null;
  const [{ settings }, coupons, loyalty, { data: services }] = await Promise.all([
    getFaqData(business.id),
    getPublicCouponsToday(business.id, business.timezone),
    getLoyaltyRules(business.id),
    createServiceClient().from("services").select("name, price_cents, duration_minutes, is_combo").eq("business_id", business.id).eq("status", "active").eq("show_online", true).order("name"),
  ]);
  const welcome = coupons.find((c) => c.firstBookingOnly);
  const facial = (services ?? []).find((s) => (s.name as string).toLowerCase().startsWith("limpeza de pele"));
  const facts: QuizFacts = {
    welcome: welcome ? { code: welcome.code, label: welcome.label } : null,
    facial: facial ? { price: formatMoney(facial.price_cents as number), duration: formatDuration(facial.duration_minutes as number) } : null,
    combos: (services ?? []).filter((s) => s.is_combo).map((s) => ({ name: s.name as string, price: formatMoney(s.price_cents as number) })),
    loyalty: loyalty
      ? { required: loyalty.required, reward: loyalty.rewardName, validDays: loyalty.validDays, startDate: loyalty.startDate, started: todayKey(business.timezone) >= loyalty.startDate }
      : null,
  };
  const quiz = buildPainQuiz(tema, facts);
  if (!quiz) return null;
  const booking = settings?.online_enabled ? `/agendar/${business.slug}${welcome ? `?cupom=${welcome.code}` : ""}` : null;
  const wa = business.whatsapp_phone ? whatsappLink(business.whatsapp_phone, `Olá Julia, fiz o quiz de ${quiz.eyebrow.toLowerCase()} e fiquei com uma dúvida`) : null;
  return { business, quiz, booking, wa };
}

export async function generateMetadata({ params }: { params: Promise<{ tema: string }> }): Promise<Metadata> {
  const data = await load((await params).tema);
  return data ? { title: data.quiz.headline, description: data.quiz.lead } : {};
}

export default async function PainQuizPage({ params }: { params: Promise<{ tema: string }> }) {
  const data = await load((await params).tema);
  if (!data) notFound();
  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={data.business.logo_url} name={data.business.name} />
      <main className="mx-auto max-w-xl px-5 py-10 sm:py-14">
        <PainQuizView quiz={data.quiz} photoUrl={data.business.photo_url} bookingHref={data.booking} whatsappHref={data.wa} />
      </main>
      <SiteFooter business={data.business} />
    </div>
  );
}

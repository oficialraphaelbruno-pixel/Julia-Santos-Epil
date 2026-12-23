import { notFound } from "next/navigation";
import { BusinessSite } from "@/components/site/business-site";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBookingData, getPublicBusiness } from "@/lib/public-data";
import { getPublicAssistant } from "@/lib/faq-data";
import { getGiftSettings } from "@/lib/gift-cards";
import { highlightFor } from "@/lib/home-highlights";
import { todayKey } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const [{ services, categories, settings }, assistant, giftSettings] = await Promise.all([
    getPublicBookingData(business.id),
    getPublicAssistant(business.id),
    getGiftSettings(business.id, business.timezone),
  ]);
  const gift = Boolean(giftSettings?.services.length);
  return (
    <BusinessSite business={business} services={services} categories={categories} onlineEnabled={settings?.online_enabled ?? false} assistant={assistant} gift={gift} highlight={gift ? highlightFor(todayKey(business.timezone)) : null} />
  );
}

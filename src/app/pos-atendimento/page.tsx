import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarHeart, ChevronDown, HeartHandshake, Sparkles, Star } from "lucide-react";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { NewsletterForm } from "@/components/site/newsletter-form";
import { ReferralLinkBox } from "@/components/site/referral-link-box";
import { MelWidget } from "@/components/site/mel-widget";
import { InstagramIcon, WhatsAppIcon } from "@/components/site/icons";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { getFaqData, getPublicAssistant } from "@/lib/faq-data";
import { careByService, instagramHandle } from "@/lib/faq-content";
import { cleanVisitorName } from "@/lib/mel-prompt";
import { whatsappLink } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Cuidados depois do seu atendimento",
  description: "Orientações de cuidados depois da epilação, próximo agendamento e programa de indicação.",
  robots: { index: false },
};

export default async function PostCarePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const sp = await searchParams;
  const name = cleanVisitorName(typeof sp.nome === "string" ? sp.nome : null);
  const wanted = typeof sp.servico === "string" ? sp.servico.trim().toLowerCase() : "";
  const [{ services, settings, referral }, assistant] = await Promise.all([getFaqData(business.id), getPublicAssistant(business.id)]);
  const care = careByService(services, "pos").sort((a, b) => Number(b.name.toLowerCase() === wanted) - Number(a.name.toLowerCase() === wanted));
  const bookingHref = settings?.online_enabled ? `/agendar/${business.slug}` : null;
  const wa = business.whatsapp_phone ? whatsappLink(business.whatsapp_phone, `Olá! Fiz meu atendimento na ${business.name} e fiquei com uma dúvida sobre os cuidados. 💛`) : null;
  const ig = instagramHandle(business.instagram_url);

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-3xl px-5 py-12">
        <p className="ornament">{business.name}</p>
        <h1 className="mt-4 text-4xl leading-tight text-ink sm:text-5xl" data-testid="pos-titulo">
          {name ? `Obrigada por vir, ${name}!` : "Obrigada por cuidar de você com a gente!"} 💛
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
          Aqui estão os cuidados para os próximos dias, o atalho para agendar a próxima sessão e um presente para você indicar as amigas.
        </p>

        {care.length ? (
          <section className="mt-10" id="cuidados" data-testid="pos-cuidados">
            <h2 className="flex items-center gap-2 font-display text-2xl text-ink sm:text-3xl">
              <Sparkles className="size-6 text-gold" /> Cuidados depois da epilação
            </h2>
            <p className="mt-2 text-sm text-muted">Toque no procedimento que você fez:</p>
            <div className="mt-5 space-y-3">
              {care.map((c, i) => (
                <details
                  key={c.name}
                  open={Boolean(wanted) && i === 0 && c.name.toLowerCase() === wanted}
                  className="group rounded-2xl border border-line bg-white shadow-soft open:shadow-lift"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-medium text-ink [&::-webkit-details-marker]:hidden">
                    <span>{c.name}</span>
                    <ChevronDown className="size-4 shrink-0 text-gold transition group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="whitespace-pre-line px-5 pb-5 text-[15px] leading-relaxed text-ink/80">{c.text}</div>
                </details>
              ))}
            </div>
            {wa ? (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-[#1f9d55] hover:underline">
                <WhatsAppIcon className="size-4" /> Ficou com dúvida ou sentiu algo diferente? Fale com a gente
              </a>
            ) : null}
          </section>
        ) : null}

        {bookingHref ? (
          <section className="mt-12 rounded-3xl border border-champagne/50 bg-white p-6 text-center shadow-soft sm:p-10">
            <h2 className="font-display text-2xl text-ink sm:text-3xl">Já garanta sua próxima sessão</h2>
            <p className="mt-2 text-[15px] text-muted">Escolha o melhor dia e horário direto pelo site, em poucos toques.</p>
            <Link
              href={bookingHref}
              className="mt-6 inline-flex h-13 items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_50%,#92702e_100%)] px-8 text-[15px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(146,112,46,0.65)]"
              data-testid="pos-agendar"
            >
              <CalendarHeart className="size-5" /> Agendar meu próximo horário
            </Link>
          </section>
        ) : null}

        {referral ? (
          <section className="mt-8 rounded-3xl border border-champagne/50 bg-[linear-gradient(135deg,#fbf6ec,#f3e7cf)] p-6 sm:p-10" data-testid="pos-indicacao">
            <h2 className="flex items-center gap-2 font-display text-2xl text-ink sm:text-3xl">
              <HeartHandshake className="size-6 text-gold" /> Indique uma amiga e ganhe desconto
            </h2>
            <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-[15px] text-ink/85">
              <li>Gere o seu link pessoal abaixo e envie para uma amiga que ainda não é cliente.{referral.friendLabel ? ` Ela ganha ${referral.friendLabel} no primeiro agendamento.` : ""}</li>
              <li>Quando ela agendar pelo seu link, a indicação fica registrada.</li>
              <li>
                Depois que ela for atendida, você ganha {referral.rewardLabel} no seu próximo agendamento{referral.validDays ? ` (válido por ${referral.validDays} dias)` : ""}. O desconto entra sozinho quando você agendar pelo site com o mesmo WhatsApp e e-mail do seu cadastro.
              </li>
            </ol>
            <div className="mt-5 max-w-md">
              <ReferralLinkBox slug={business.slug} visitorName={name} whatsappHref={wa} bookingHref={bookingHref} friendLabel={referral.friendLabel} />
            </div>
          </section>
        ) : null}

        {business.instagram_url && ig ? (
          <section className="mt-8 rounded-3xl border border-line bg-white p-6 text-center shadow-soft">
            <p className="text-[15px] text-ink">Quer ver resultados reais, orientações e bastidores do cuidado com a pele?</p>
            <a
              href={business.instagram_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex h-12 items-center justify-center gap-2 rounded-full border border-champagne/70 px-6 text-[15px] text-ink"
              data-testid="pos-instagram"
            >
              <InstagramIcon className="size-4 text-gold" /> Siga <span className="font-medium text-gold-dark">{ig}</span>
            </a>
          </section>
        ) : null}

        {business.google_review_url ? (
          <section className="mt-8 rounded-3xl border border-champagne/60 bg-white p-6 text-center shadow-soft sm:p-8" data-testid="pos-google">
            <p className="flex items-center justify-center gap-1 text-gold">
              {[0, 1, 2, 3, 4].map((i) => (
                <Star key={i} className="size-6 fill-current" />
              ))}
            </p>
            <h2 className="mt-3 font-display text-2xl text-ink sm:text-3xl">Gostou do seu atendimento?</h2>
            <p className="mx-auto mt-2 max-w-md text-[14.5px] text-muted">
              Sua avaliação no Google ajuda outras mulheres a conhecerem o studio e leva menos de 1 minuto. Obrigada! 💛
            </p>
            <a
              href={business.google_review_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-gold-dark px-6 py-3 text-[15px] font-medium text-white"
            >
              <Star className="size-4" /> Avaliar no Google
            </a>
          </section>
        ) : null}

        <section className="mt-8 rounded-3xl bg-ink p-6 text-white sm:p-10">
          <p className="ornament !justify-start !text-champagne before:hidden">Fique por dentro</p>
          <h2 className="mt-3 font-display text-2xl sm:text-3xl">Promoções e cupons em primeira mão</h2>
          <div className="mt-5 rounded-2xl bg-white p-4 sm:p-5">
            <NewsletterForm slug={business.slug} source="pos" />
          </div>
        </section>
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

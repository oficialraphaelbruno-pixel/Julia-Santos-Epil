import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { UnsubscribeButton } from "@/components/site/return-quiz";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sair da lista", robots: { index: false, follow: false } };

/** Confirmação com botão (um clique): evita que leitores de e-mail descadastrem sozinhos ao abrir o link. */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-14">
        <div className="card-premium p-6 text-center sm:p-10">
          <h1 className="text-3xl text-ink">Não quer mais receber nossos e-mails?</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Toque no botão para sair da lista de novidades e lembretes do {business.name}. Os e-mails do seu agendamento (confirmação e lembrete) continuam chegando normalmente.
          </p>
          <UnsubscribeButton token={token} />
        </div>
      </main>
      <SiteFooter business={business} />
    </div>
  );
}

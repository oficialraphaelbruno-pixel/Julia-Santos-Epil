import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { readOptOutToken } from "@/lib/optout";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Receber novidades", robots: { index: false, follow: false } };

/** Confirmação com botão: leitores de e-mail que abrem o link sozinhos não autorizam por ninguém. */
export default async function OptInPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { token } = await params;
  const done = (await searchParams).ok === "1";
  const clientId = readOptOutToken(decodeURIComponent(token));
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business || !clientId) notFound();

  async function join() {
    "use server";
    const id = readOptOutToken(decodeURIComponent(token));
    if (!id) return;
    const { error } = await createServiceClient().from("clients").update({ marketing_consent: true, marketing_consent_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error("Não foi possível ativar agora.");
    redirect(`/novidades/entrar/${token}?ok=1`);
  }

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-14">
        <div className="card-premium p-6 text-center sm:p-10">
          {done ? (
            <h1 className="text-2xl text-ink" data-testid="optin-done">
              Prontinho, novidades ativadas! 💛
            </h1>
          ) : (
            <>
              <h1 className="text-3xl text-ink">Quer receber as novidades?</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">
                Você passa a receber por e-mail as novidades e promoções do {business.name}.
              </p>
              <form action={join}>
                <button type="submit" className="mt-6 rounded-full bg-gold-dark px-6 py-3 text-[15px] font-medium text-white" data-testid="optin-button">
                  Quero receber
                </button>
              </form>
            </>
          )}
        </div>
      </main>
      <SiteFooter business={business} />
    </div>
  );
}

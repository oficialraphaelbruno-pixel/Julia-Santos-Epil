import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SimpleHeader } from "@/components/site/simple-header";
import { SiteFooter } from "@/components/site/site-footer";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { getPublicBusiness } from "@/lib/public-data";
import { readOptOutToken } from "@/lib/optout";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sair da lista", robots: { index: false, follow: false } };

/** Confirmação com botão: leitores de e-mail que abrem o link sozinhos não descadastram ninguém. */
export default async function OptOutPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { token } = await params;
  const done = (await searchParams).ok === "1";
  const clientId = readOptOutToken(decodeURIComponent(token));
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business || !clientId) notFound();

  async function leave() {
    "use server";
    const id = readOptOutToken(decodeURIComponent(token));
    if (!id) return;
    const db = createServiceClient();
    const { data } = await db.from("clients").update({ marketing_consent: false }).eq("id", id).select("email, business_id").maybeSingle();
    if (data?.email) {
      await db
        .from("newsletter_subscribers")
        .update({ unsubscribed_at: new Date().toISOString() })
        .eq("business_id", data.business_id)
        .ilike("email", data.email.replace(/[\\%_]/g, "\\$&"));
    }
    redirect(`/novidades/sair/${token}?ok=1`);
  }

  return (
    <div className="grain min-h-dvh">
      <SimpleHeader logo={business.logo_url} name={business.name} />
      <main className="mx-auto max-w-xl px-5 py-14">
        <div className="card-premium p-6 text-center sm:p-10">
          {done ? (
            <h1 className="text-2xl text-ink" data-testid="optout-done">
              Pronto, você saiu da lista. 💛
            </h1>
          ) : (
            <>
              <h1 className="text-3xl text-ink">Não quer mais receber nossos e-mails?</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">
                Você sai da lista de novidades do {business.name}. Os e-mails do seu agendamento (confirmação e lembrete) continuam chegando.
              </p>
              <form action={leave}>
                <button type="submit" className="mt-6 rounded-full bg-gold-dark px-6 py-3 text-[15px] font-medium text-white" data-testid="optout-button">
                  Sair da lista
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

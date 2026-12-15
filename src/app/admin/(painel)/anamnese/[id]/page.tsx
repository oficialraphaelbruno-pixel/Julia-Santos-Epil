import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { AnamneseFull } from "@/components/admin/anamnese-view";
import { PrivacyToggle } from "@/components/admin/privacy-toggle";
import { formatPhone } from "@/lib/phone";
import type { AnamneseAnswers } from "@/lib/anamnese";

export const metadata: Metadata = { title: "Ficha de anamnese", robots: { index: false, follow: false } };

/** Ficha de anamnese completa — somente leitura, só para a equipe (RLS). */
export default async function AnamnesePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireAdmin();
  const { data } = await ctx.supabase
    .from("anamneses")
    .select("id, answers, signed_name, signed_at, appointment_id, client:clients(id, full_name, phone, email)")
    .eq("id", id)
    .eq("business_id", ctx.business.id)
    .maybeSingle();
  if (!data) notFound();
  const c = data.client as unknown as { id: string; full_name: string; phone: string; email: string | null };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={data.appointment_id ? `/admin/agenda/${data.appointment_id}` : `/admin/clientes/${c.id}`}
          className="inline-flex items-center gap-1.5 text-sm text-gold-dark hover:underline"
        >
          <ArrowLeft className="size-4" /> Voltar
        </Link>
        <PrivacyToggle />
      </div>
      <h1 className="mb-1 text-3xl text-ink">Ficha de anamnese</h1>
      <p className="mb-6 text-[15px] text-muted" data-sensitive>
        {c.full_name}
      </p>
      <AnamneseFull
        answers={data.answers as AnamneseAnswers}
        clientName={c.full_name}
        phone={formatPhone(c.phone)}
        email={c.email}
        signedName={data.signed_name}
        signedAt={data.signed_at}
        tz={ctx.business.timezone}
        businessName={ctx.business.name}
      />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { AreaLockedNotice } from "@/components/admin/area-locked-notice";
import { CardFeesManager } from "@/components/admin/card-fees-manager";
import { AREA_LABEL } from "@/lib/permissions";
import { requireAdmin } from "@/lib/auth";
import type { CardFeeRate, CardFeeSettings } from "@/lib/card-fees";

export const metadata: Metadata = { title: "Taxas de cartão" };

export default async function CardFeesPage() {
  const ctx = await requireAdmin();
  if (!ctx.canEdit("financeiro")) {
    return (
      <>
        <PageHeader title="Taxas de cartão" />
        <AreaLockedNotice labels={[AREA_LABEL.financeiro]} />
      </>
    );
  }
  const [{ data: settings }, { data: rates }] = await Promise.all([
    ctx.supabase.from("card_fee_settings").select("provider, plan, pass_to_client").eq("business_id", ctx.business.id).maybeSingle(),
    ctx.supabase.from("card_fee_rates").select("channel, brand, method, installments, rate").eq("business_id", ctx.business.id),
  ]);
  return (
    <>
      <Link href="/admin/financeiro" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gold-dark hover:underline">
        <ArrowLeft className="size-4" /> Financeiro
      </Link>
      <PageHeader
        title="Taxas de cartão"
        description="Taxas da InfinitePay usadas para mostrar quanto realmente cai na conta em cada pagamento com cartão."
      />
      <CardFeesManager
        canEdit
        settings={(settings as CardFeeSettings | null) ?? { provider: "InfinitePay", plan: "1_dia_util", pass_to_client: false }}
        rates={((rates ?? []) as CardFeeRate[]).map((r) => ({ ...r, rate: Number(r.rate) }))}
      />
    </>
  );
}

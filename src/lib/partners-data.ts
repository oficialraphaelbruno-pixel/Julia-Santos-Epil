import "server-only";
import type { AdminContext } from "@/lib/auth";
import { localToUtcIso } from "@/lib/format";
import { monthResult, type Partner, type Purchase, type Reimbursement } from "@/lib/partners";

export function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** Tudo da área de sócios. A RLS só devolve linhas para o administrador geral. */
export async function loadPartnersData(ctx: AdminContext) {
  const db = ctx.supabase;
  const id = ctx.business.id;
  const [partners, settings, purchases, reimbursements, closings] = await Promise.all([
    db.from("partners").select("id, name, percent").eq("business_id", id).order("position"),
    db.from("partner_settings").select("reserve_percent").eq("business_id", id).maybeSingle(),
    db.from("partner_purchases").select("*").eq("business_id", id).order("purchased_on", { ascending: false }).limit(1000),
    db.from("partner_reimbursements").select("*").eq("business_id", id).order("paid_on", { ascending: false }).limit(1000),
    db.from("partner_closings").select("month, data, closed_at").eq("business_id", id).order("month", { ascending: false }),
  ]);
  const error = partners.error ?? settings.error ?? purchases.error ?? reimbursements.error ?? closings.error;
  if (error) throw new Error("Não foi possível carregar a área de sócios.");
  return {
    partners: (partners.data ?? []).map((p) => ({ ...p, percent: Number(p.percent) })) as Partner[],
    reservePercent: Number(settings.data?.reserve_percent ?? 0),
    purchases: (purchases.data ?? []) as Purchase[],
    reimbursements: (reimbursements.data ?? []) as Reimbursement[],
    closings: (closings.data ?? []) as { month: string; data: ReturnType<typeof monthResult>; closed_at: string }[],
  };
}
export type PartnersData = Awaited<ReturnType<typeof loadPartnersData>>;

/** Resultado do mês com os números do Financeiro. */
export async function computeMonth(ctx: AdminContext, month: string, data: PartnersData) {
  const tz = ctx.business.timezone;
  const [{ data: summary, error }, { data: payments }] = await Promise.all([
    ctx.supabase.rpc("admin_finance_summary", { p_business_id: ctx.business.id, p_month: `${month}-01` }),
    ctx.supabase
      .from("payments")
      .select("fee_cents")
      .eq("business_id", ctx.business.id)
      .eq("kind", "pagamento")
      .gte("paid_at", localToUtcIso(`${month}-01`, "00:00", tz))
      .lt("paid_at", localToUtcIso(`${shiftMonth(month, 1)}-01`, "00:00", tz)),
  ]);
  if (error) throw new Error("Não foi possível calcular o mês.");
  const s = summary as { recebido_cents: number; estornos_cents: number; despesas_pagas_cents: number };
  return monthResult({
    month,
    revenueCents: s.recebido_cents - s.estornos_cents,
    cardFeesCents: (payments ?? []).reduce((t, p) => t + ((p.fee_cents as number | null) ?? 0), 0),
    expensesCents: s.despesas_pagas_cents,
    reservePercent: data.reservePercent,
    partners: data.partners,
    purchases: data.purchases,
  });
}

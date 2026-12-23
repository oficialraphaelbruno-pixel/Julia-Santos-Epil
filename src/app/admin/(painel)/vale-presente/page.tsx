import type { Metadata } from "next";
import Link from "next/link";
import { Gift } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { GiftCampaigns, GiftSettingsForm, type CampaignRow } from "@/components/admin/gift-admin";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty";
import { requireAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/admin";
import { formatDateTime, formatMoney, todayKey } from "@/lib/format";
import { giftDisplayStatus, giftLabel, GIFT_COLUMNS, type GiftCardRow } from "@/lib/gift-cards";
import { giftTheme } from "@/lib/gift-themes";
import { SITE_URL } from "@/lib/env";

export const metadata: Metadata = { title: "Vale-presente" };

const GIFT_STATUS: Record<string, [string, string]> = {
  aguardando: ["Aguardando pagamento", "bg-amber-50 text-amber-800"],
  ativo: ["Ativo", "bg-emerald-50 text-emerald-800"],
  usado: ["Usado", "bg-zinc-100 text-zinc-600"],
  cancelado: ["Cancelado", "bg-zinc-100 text-zinc-600"],
  vencido: ["Vencido", "bg-rose-50 text-rose-700"],
  devolvido: ["Devolvido", "bg-zinc-100 text-zinc-600"],
};

/** Configuração e vendas do vale-presente — só o administrador geral (ADM Supremo). */
export default async function GiftAdminPage() {
  const ctx = await requireAdmin({ platformAdmin: true });
  const db = createServiceClient();
  const today = todayKey(ctx.business.timezone);
  const [{ data: s }, { data: services }, { data: camps }, { data: cards }] = await Promise.all([
    db.from("gift_card_settings").select("enabled, service_ids, valid_days").eq("business_id", ctx.business.id).maybeSingle(),
    db.from("services").select("id, name, price_cents").eq("business_id", ctx.business.id).eq("status", "active").order("sort_order").order("name"),
    db.from("gift_card_campaigns").select("id, name, theme, headline, default_message, starts_on, ends_on, active").eq("business_id", ctx.business.id).order("sort_order").order("created_at"),
    db.from("gift_cards").select(GIFT_COLUMNS).eq("business_id", ctx.business.id).order("created_at", { ascending: false }).limit(300),
  ]);
  const list = (cards ?? []) as GiftCardRow[];
  const paid = list.filter((g) => g.status === "ativo" || g.status === "usado");
  const url = `${SITE_URL}/vale-presente`;

  return (
    <>
      <PageHeader title="Vale-presente" description="Venda de vale-presente digital pelo site: procedimentos, campanhas e pedidos. Esta aba é só do administrador geral." />
      <GiftSettingsForm
        settings={(s as { enabled: boolean; service_ids: string[]; valid_days: number } | null) ?? { enabled: false, service_ids: [], valid_days: 365 }}
        services={(services ?? []) as { id: string; name: string; price_cents: number }[]}
      />
      <div className="mt-6">
        <GiftCampaigns campaigns={(camps ?? []) as CampaignRow[]} today={today} />
      </div>
      <div className="card-premium mt-6 flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium text-ink">Link de compra</p>
          <p className="font-mono text-[13px] text-gold-dark">{url}</p>
        </div>
        <CopyButton value={url} label="Copiar link" variant="soft" size="sm" />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Vendidos", paid.length],
          ["Total vendido", formatMoney(paid.reduce((t, g) => t + g.amount_cents, 0))],
          ["Saldo em aberto", formatMoney(list.filter((g) => g.status === "ativo").reduce((t, g) => t + g.balance_cents, 0))],
          ["Aguardando pagamento", list.filter((g) => g.status === "aguardando").length],
        ].map(([label, value]) => (
          <div key={label as string} className="card-premium p-4">
            <p className="text-[12.5px] text-muted">{label}</p>
            <p className="font-display text-2xl text-ink">{value}</p>
          </div>
        ))}
      </div>

      <h2 className="mb-3 mt-8 font-display text-xl">Pedidos</h2>
      {list.length === 0 ? (
        <EmptyState icon={<Gift />} title="Nenhum vale vendido ainda" description="Os pedidos aparecem aqui assim que alguém comprar pelo site." />
      ) : (
        <div className="card-premium divide-y divide-line/70 overflow-hidden" data-testid="gift-orders">
          {list.map((g) => (
            <Link key={g.id} href={`/admin/vale-presente/${g.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm hover:bg-ivory sm:px-6" data-testid="gift-order-row">
              <div className="min-w-0">
                <p className="font-medium text-ink" data-sensitive>
                  {giftTheme(g.theme).emoji} {g.buyer_name} → {g.recipient_name}
                </p>
                <p className="text-[12.5px] text-muted">
                  <span className="font-mono">{g.code}</span> · {giftLabel(g)} · {formatDateTime(g.created_at, ctx.business.timezone)}
                </p>
              </div>
              <div className="flex items-center gap-2 text-[13px]">
                {g.status === "ativo" && g.balance_cents < g.amount_cents ? <span className="text-muted">saldo {formatMoney(g.balance_cents)}</span> : null}
                <span className={`rounded-full px-2.5 py-0.5 ${GIFT_STATUS[giftDisplayStatus(g)][1]}`}>{GIFT_STATUS[giftDisplayStatus(g)][0]}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

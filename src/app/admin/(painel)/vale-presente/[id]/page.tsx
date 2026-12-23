import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { GiftOrderActions } from "@/components/admin/gift-admin";
import { Card, CardContent } from "@/components/ui/card";
import { WhatsAppIcon } from "@/components/site/icons";
import { requireAdmin } from "@/lib/auth";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";
import { giftDisplayStatus, giftLabel, GIFT_COLUMNS, type GiftCardRow } from "@/lib/gift-cards";
import { giftTheme } from "@/lib/gift-themes";

export const metadata: Metadata = { title: "Vale-presente" };

const STATUS: Record<string, [string, string]> = {
  aguardando: ["Aguardando pagamento", "bg-amber-50 text-amber-800"],
  ativo: ["Ativo", "bg-emerald-50 text-emerald-800"],
  usado: ["Usado", "bg-zinc-100 text-zinc-600"],
  cancelado: ["Cancelado", "bg-zinc-100 text-zinc-600"],
  vencido: ["Vencido", "bg-rose-50 text-rose-700"],
  devolvido: ["Devolvido", "bg-zinc-100 text-zinc-600"],
};

/** Pedido de vale-presente: a equipe confere o Pix e libera o vale. */
export default async function GiftOrderAdminPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireAdmin();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data } = await ctx.supabase.from("gift_cards").select(GIFT_COLUMNS).eq("id", id).maybeSingle();
  const g = data as GiftCardRow | null;
  if (!g) notFound();
  const tz = ctx.business.timezone;
  const { data: uses } = await ctx.supabase
    .from("gift_card_redemptions")
    .select("amount_cents, reversed_at, created_at, appointment:appointments(id, reference_code, starts_at)")
    .eq("gift_card_id", g.id)
    .order("created_at");
  const t = giftTheme(g.theme);
  const rows: [string, string][] = [
    ["Código", g.code],
    ["Vale", giftLabel(g)],
    ["Valor", formatMoney(g.amount_cents)],
    ["Saldo", formatMoney(g.balance_cents)],
    ["Quem comprou", `${g.buyer_name} · ${formatPhone(g.buyer_phone)} · ${g.buyer_email}`],
    ["Para", `${g.recipient_name}${g.recipient_email ? ` · ${g.recipient_email}` : ""}`],
    ["Pedido em", formatDateTime(g.created_at, tz)],
    ...(g.pix_informed_at ? ([["Pix informado em", formatDateTime(g.pix_informed_at, tz)]] as [string, string][]) : []),
    ...(g.paid_at ? ([["Pago em", `${formatDateTime(g.paid_at, tz)}${g.payment_method === "cartao_credito" ? " (cartão)" : g.payment_method === "pix" ? " (Pix)" : ""}`]] as [string, string][]) : []),
    ...(g.expires_at ? ([["Válido até", formatDate(g.expires_at, tz)]] as [string, string][]) : []),
    ...(g.refunded_at ? ([["Devolvido", `${formatMoney(g.refund_cents ?? 0)} em ${formatDate(g.refunded_at, tz)}`]] as [string, string][]) : []),
  ];
  return (
    <>
      <Link href="/admin" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Voltar
      </Link>
      <PageHeader title={`Vale-presente ${t.emoji}`} description={g.status === "aguardando" ? "Confira se o Pix caiu na conta e libere o vale. Pagamentos no cartão são liberados sozinhos." : "Detalhes do vale-presente."} />
      <Card>
        <CardContent className="space-y-4">
          <span className={`inline-block rounded-full px-3 py-1 text-[13px] ${STATUS[giftDisplayStatus(g)][1]}`} data-testid="gift-status">
            {STATUS[giftDisplayStatus(g)][0]}
          </span>
          <dl className="space-y-2 text-[14px]" data-sensitive>
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b border-line/50 pb-2">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {g.message ? <p className="rounded-2xl bg-ivory p-3 font-display italic text-ink/80">“{g.message}”</p> : null}
          <GiftOrderActions id={g.id} status={giftDisplayStatus(g)} />
          <a
            href={whatsappLink(g.buyer_phone, `Oi, ${g.buyer_name.split(" ")[0]}! Aqui é da ${ctx.business.name} 💛 Sobre o seu vale-presente ${g.code}:`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1f9d55] px-3 py-1.5 text-[12.5px] font-medium text-white"
          >
            <WhatsAppIcon className="size-3.5" /> Falar com quem comprou
          </a>
          {(uses ?? []).length ? (
            <div>
              <p className="mb-1 text-sm font-medium text-ink">Usos</p>
              <ul className="space-y-1 text-[13px] text-ink/80">
                {(uses as unknown as { amount_cents: number; reversed_at: string | null; created_at: string; appointment: { id: string; reference_code: string } | null }[]).map((u, i) => (
                  <li key={i}>
                    {formatDate(u.created_at, tz)}: − {formatMoney(u.amount_cents)}{" "}
                    {u.appointment ? (
                      <Link href={`/admin/agenda/${u.appointment.id}`} className="text-gold-dark underline">
                        {u.appointment.reference_code}
                      </Link>
                    ) : null}
                    {u.reversed_at ? " (devolvido)" : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}

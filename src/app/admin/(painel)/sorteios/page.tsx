import type { Metadata } from "next";
import Link from "next/link";
import { Gift, Lock } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { NewGiveawayForm } from "@/components/admin/giveaway/giveaway-manager";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { AREA_LOCKED_MESSAGE, requireAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Sorteios" };

export default async function SorteiosPage() {
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone ?? "America/Sao_Paulo";
  const canEdit = ctx.canEdit("sorteios");
  const { data } = await ctx.supabase
    .from("giveaways")
    .select("id, title, prize, art_url, draw_at, drawn_at, winners_count, giveaway_participants(count)")
    .eq("business_id", ctx.business.id)
    .order("created_at", { ascending: false });
  const list = data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader
        title="Sorteios"
        description="Monte o sorteio com regras, arte oficial e lista de participantes. Na hora, abra a tela do sorteio: a animação revela a ganhadora escolhida por um gerador aleatório seguro."
      />
      <Card>
        <CardContent>
          <p className="mb-3 font-display text-lg">Novo sorteio</p>
          {canEdit ? <NewGiveawayForm /> : <p className="flex items-center gap-2 text-sm text-muted"><Lock className="size-4" /> {AREA_LOCKED_MESSAGE}</p>}
        </CardContent>
      </Card>
      {list.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="sorteios-lista">
          {list.map((g) => {
            const count = (g.giveaway_participants as unknown as { count: number }[])?.[0]?.count ?? 0;
            return (
              <Link key={g.id} href={`/admin/sorteios/${g.id}`} className="group overflow-hidden rounded-3xl border border-line bg-white shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
                <div className="relative aspect-[16/10] bg-ivory">
                  {g.art_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.art_url as string} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full place-items-center text-gold/60"><Gift className="size-10" /></div>
                  )}
                  <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-medium ${g.drawn_at ? "bg-emerald-600 text-white" : "bg-white/90 text-gold-deep"}`}>
                    {g.drawn_at ? "Sorteado" : "Em preparação"}
                  </span>
                </div>
                <div className="p-4">
                  <p className="font-display text-[18px] leading-tight">{g.title as string}</p>
                  {g.prize ? <p className="mt-1 line-clamp-2 text-[13px] text-ink/70">{g.prize as string}</p> : null}
                  <p className="mt-2 text-[12px] text-muted">
                    {count} participante{count === 1 ? "" : "s"}
                    {g.draw_at ? ` · ${formatDateTime(g.draw_at as string, tz)}` : ""}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={<Gift />} title="Nenhum sorteio ainda" description="Crie o primeiro sorteio acima." />
      )}
    </div>
  );
}

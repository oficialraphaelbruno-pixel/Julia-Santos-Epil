import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { formatMoney } from "@/lib/format";
import { loadAdReport } from "@/lib/meta-ads";
import { adNumbers } from "@/lib/meta-ads-metrics";

export const metadata: Metadata = { title: "Anúncios" };

const PERIODS = { last_7d: "Últimos 7 dias", last_30d: "Últimos 30 dias", this_month: "Este mês", last_month: "Mês passado" } as const;
const int = (n: number) => n.toLocaleString("pt-BR");
const money = (c: number | null) => (c === null ? "—" : formatMoney(c));

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  // Proprietária vê o resumo; o administrador geral vê também campanhas e anúncios.
  const { isPlatformAdmin: full } = await requireAdmin({ owner: true });
  const { periodo } = await searchParams;
  const period = periodo && periodo in PERIODS ? (periodo as keyof typeof PERIODS) : "last_7d";
  const report = await loadAdReport(period);
  const header = <PageHeader title="Anúncios" description="Quanto foi investido na Meta (Instagram e Facebook) e o que voltou em conversas e cliques." />;

  if (report.state === "off")
    return (
      <>
        {header}
        <Card>
          <CardContent>
            <p className="font-display text-lg">A conta de anúncios ainda não está conectada</p>
            <p className="mt-2 text-sm text-muted">Falta cadastrar na Vercel o ID da conta (META_AD_ACCOUNT_ID) e o token de leitura (META_ADS_ACCESS_TOKEN). Nunca envie o token por mensagem.</p>
          </CardContent>
        </Card>
      </>
    );

  const t = report.state === "ok" ? adNumbers(report.total) : null;
  return (
    <>
      {header}
      <div className="mb-5 flex flex-wrap gap-2">
        {Object.entries(PERIODS).map(([k, label]) => (
          <Link key={k} href={`/admin/anuncios?periodo=${k}`} className={`rounded-full border px-4 py-2 text-sm ${k === period ? "border-gold bg-ivory font-medium text-gold-deep" : "border-line"}`}>
            {label}
          </Link>
        ))}
      </div>
      {report.state === "error" || !t ? (
        <Card>
          <CardContent>
            <p className="font-medium">Não foi possível carregar os dados.</p>
            <p className="mt-1 text-sm text-muted">{full && report.state === "error" ? `Resposta da Meta: ${report.message}` : "Tente de novo mais tarde."}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-testid="ads-resumo">
            {[
              ["Investido", money(t.spendCents)],
              ["Agendamentos no site", int(t.bookings)],
              ["Custo por agendamento", money(t.costPerBookingCents)],
              ["Conversas iniciadas", int(t.conversations)],
              ["Custo por conversa", money(t.costPerConversationCents)],
              ["Cliques no link", int(t.clicks)],
              ["Custo por clique", money(t.costPerClickCents)],
              ["Pessoas alcançadas", int(t.reach)],
            ].slice(0, full ? 8 : 6).map(([label, value]) => (
              <Card key={label}>
                <CardContent>
                  <p className="text-[13px] text-muted">{label}</p>
                  <p className="mt-1 font-display text-2xl" data-sensitive>{value}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <p className="mt-5 rounded-2xl bg-ivory p-4 text-[15px]" data-sensitive data-testid="ads-frase">
            {t.spendCents === 0
              ? "Nenhum anúncio gastou dinheiro neste período."
              : `Neste período, ${money(t.spendCents)} em anúncios trouxeram ${int(t.bookings)} ${t.bookings === 1 ? "agendamento" : "agendamentos"} no site${t.costPerBookingCents === null ? "" : ` (cerca de ${money(t.costPerBookingCents)} cada)`} e ${int(t.conversations)} ${t.conversations === 1 ? "conversa" : "conversas"}${t.costPerConversationCents === null ? "" : `, cerca de ${money(t.costPerConversationCents)} cada`}.`}
          </p>
          <p className="mt-2 text-[13px] text-muted">
            Os agendamentos são os que a Meta conseguiu ligar a um anúncio, só de quem aceitou os cookies. O total real está na Agenda.
          </p>
          {full ? (
          <>
          <h2 className="mb-3 mt-8 font-display text-xl">Campanhas</h2>
          {report.campaigns.length ? (
            <div className="space-y-3">
              {report.campaigns.map((c) => {
                const n = adNumbers(c);
                return (
                  <Card key={c.campaign_name}>
                    <CardContent>
                      <p className="font-medium">{c.campaign_name}</p>
                      <p className="mt-1 text-sm text-muted" data-sensitive>
                        {money(n.spendCents)} investidos · {int(n.bookings)} agendamentos · {money(n.costPerBookingCents)} por agendamento · {int(n.conversations)} conversas · {money(n.costPerConversationCents)} por conversa · {int(n.clicks)} cliques
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted">Nenhuma campanha com veiculação neste período.</p>
          )}

          <h2 className="mb-3 mt-8 font-display text-xl">Anúncios ativos agora</h2>
          {report.ads.length ? (
            <ul className="space-y-2">
              {report.ads.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white p-3 text-sm">
                  {a.name}
                  {a.preview_shareable_link ? (
                    <a href={a.preview_shareable_link} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-gold-dark">
                      Ver anúncio <ExternalLink className="size-3.5" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nenhum anúncio ativo.</p>
          )}
          <a href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${report.account}`} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-1 text-sm text-gold-dark">
            Abrir o Gerenciador de Anúncios <ExternalLink className="size-3.5" />
          </a>
          </>
          ) : null}
        </>
      )}
    </>
  );
}

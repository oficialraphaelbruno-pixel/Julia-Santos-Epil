import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, Eye, MousePointerClick, Smartphone, Users } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { InstagramIcon, WhatsAppIcon } from "@/components/site/icons";
import { requireAdmin } from "@/lib/auth";
import { nowMs } from "@/lib/format";
import { changePct, pageLabel, SOURCE_LABEL, type TrafficSource } from "@/lib/insights";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Insights do site" };

const PERIODS = [
  { key: "7", label: "7 dias" },
  { key: "30", label: "30 dias" },
  { key: "90", label: "90 dias" },
];

interface Insights {
  views: number;
  visits: number;
  booking_clicks: number;
  booking_clickers: number;
  whatsapp_clicks: number;
  instagram_clicks: number;
  bookings: number;
  daily: { day: string; views: number; visits: number }[];
  pages: { path: string; views: number }[];
  sources: { source: TrafficSource; visits: number }[];
  devices: { device: "celular" | "computador"; visits: number }[];
}
const EMPTY: Insights = { views: 0, visits: 0, booking_clicks: 0, booking_clickers: 0, whatsapp_clicks: 0, instagram_clicks: 0, bookings: 0, daily: [], pages: [], sources: [], devices: [] };
const n = (v: number) => v.toLocaleString("pt-BR");

function Change({ now, before }: { now: number; before: number }) {
  const pct = changePct(now, before);
  if (pct === null) return <span className="text-[12px] text-muted">sem comparação ainda</span>;
  return (
    <span className={cn("text-[12px] font-medium", pct >= 0 ? "text-emerald-700" : "text-rose-700")}>
      {pct >= 0 ? "▲" : "▼"} {Math.abs(pct)}% vs. período anterior
    </span>
  );
}

function Card({ icon, title, value, help, now, before, testId }: { icon: React.ReactNode; title: string; value: number; help: string; now: number; before: number; testId: string }) {
  return (
    <div className="card-premium p-5" data-testid={testId}>
      <p className="flex items-center gap-2 text-[13px] font-medium text-ink/70">
        <span className="grid size-8 place-items-center rounded-full bg-cream text-gold">{icon}</span> {title}
      </p>
      <p className="mt-2 font-display text-4xl text-ink" data-testid={`${testId}-valor`} data-sensitive>
        {n(value)}
      </p>
      <p className="mt-1 text-[12.5px] text-muted">{help}</p>
      <div className="mt-2" data-sensitive>
        <Change now={now} before={before} />
      </div>
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-muted">Ainda sem dados neste período.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex justify-between gap-3 text-[13.5px]">
            <span className="text-ink/80">{r.label}</span>
            <span className="font-medium tabular-nums text-ink" data-sensitive>
              {n(r.value)}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-ivory">
            <div className="h-2 rounded-full bg-gold/80" style={{ width: `${Math.max(3, (r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { periodo = "30" } = await searchParams;
  const days = PERIODS.some((p) => p.key === periodo) ? Number(periodo) : 30;
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone;
  const to = new Date(nowMs());
  const from = new Date(to.getTime() - days * 864e5);
  const prevFrom = new Date(from.getTime() - days * 864e5);
  const [cur, prev] = await Promise.all([
    ctx.supabase.rpc("site_insights", { p_business_id: ctx.business.id, p_from: from.toISOString(), p_to: to.toISOString(), p_tz: tz }),
    ctx.supabase.rpc("site_insights", { p_business_id: ctx.business.id, p_from: prevFrom.toISOString(), p_to: from.toISOString(), p_tz: tz }),
  ]);
  const d = { ...EMPTY, ...((cur.data as Insights | null) ?? {}) };
  const p = { ...EMPTY, ...((prev.data as Insights | null) ?? {}) };

  // série diária completa (dias sem visita aparecem como zero)
  const byDay = new Map(d.daily.map((x) => [x.day, x.visits]));
  const series: { day: string; visits: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(to.getTime() - i * 864e5).toLocaleDateString("en-CA", { timeZone: tz });
    series.push({ day: key, visits: byDay.get(key) ?? 0 });
  }
  const maxDay = Math.max(1, ...series.map((s) => s.visits));
  const clickRate = d.visits ? Math.round((d.booking_clickers / d.visits) * 100) : 0;
  const mobile = d.devices.find((x) => x.device === "celular")?.visits ?? 0;
  const mobilePct = d.visits ? Math.round((mobile / d.visits) * 100) : 0;

  return (
    <>
      <PageHeader
        title="Insights do site"
        description="Quantas pessoas visitaram o site, de onde vieram e quantas clicaram para agendar. Contagem anônima: suas próprias visitas logada no painel não contam."
        actions={
          <div className="flex rounded-full border border-line bg-white p-1" data-testid="insights-periodo">
            {PERIODS.map((x) => (
              <Link
                key={x.key}
                href={`/admin/insights?periodo=${x.key}`}
                className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium", String(days) === x.key ? "bg-gold-dark text-white" : "text-ink/70 hover:text-ink")}
              >
                {x.label}
              </Link>
            ))}
          </div>
        }
      />

      <div className="card-premium mb-5 bg-ivory/70 p-5 text-[15px] leading-relaxed text-ink/85" data-testid="insights-resumo">
        Nos últimos <b>{days} dias</b>, o site recebeu <b data-sensitive>{n(d.visits)} visitas</b>
        {d.visits ? (
          <>
            . De cada 100 visitas, <b data-sensitive>{clickRate}</b> clicaram em <b>Agendar</b> e <b data-sensitive>{n(d.bookings)}</b> agendamentos foram feitos pelo site
          </>
        ) : null}
        .{mobilePct ? <span data-sensitive>{` ${mobilePct}% das visitas vieram do celular.`}</span> : ""}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card testId="ins-visitas" icon={<Users className="size-4" />} title="Visitas" value={d.visits} help="Pessoas que entraram no site (cada pessoa conta uma vez por dia)" now={d.visits} before={p.visits} />
        <Card testId="ins-views" icon={<Eye className="size-4" />} title="Visualizações" value={d.views} help="Total de páginas abertas" now={d.views} before={p.views} />
        <Card testId="ins-agendar" icon={<MousePointerClick className="size-4" />} title="Cliques em Agendar" value={d.booking_clicks} help="Vezes que tocaram nos botões de agendar" now={d.booking_clicks} before={p.booking_clicks} />
        <Card testId="ins-agendamentos" icon={<CalendarCheck className="size-4" />} title="Agendamentos pelo site" value={d.bookings} help="Agendamentos concluídos no site" now={d.bookings} before={p.bookings} />
        <Card testId="ins-whatsapp" icon={<WhatsAppIcon className="size-4" />} title="Cliques no WhatsApp" value={d.whatsapp_clicks} help="Vezes que chamaram no WhatsApp pelo site" now={d.whatsapp_clicks} before={p.whatsapp_clicks} />
        <Card testId="ins-instagram" icon={<InstagramIcon className="size-4" />} title="Cliques no Instagram" value={d.instagram_clicks} help="Vezes que abriram o seu Instagram" now={d.instagram_clicks} before={p.instagram_clicks} />
      </div>

      <div className="card-premium mt-5 p-5 sm:p-6" data-testid="insights-grafico">
        <p className="mb-4 font-medium text-ink">Visitas por dia</p>
        <div className="flex h-36 items-end gap-[3px]" role="img" aria-label="Gráfico de visitas por dia" data-sensitive>
          {series.map((s) => (
            <div
              key={s.day}
              title={`${s.day.split("-").reverse().join("/")}: ${s.visits} visita(s)`}
              className="flex-1 rounded-t bg-gold/70 hover:bg-gold-dark"
              style={{ height: `${s.visits ? Math.max(4, (s.visits / maxDay) * 100) : 1.5}%` }}
            />
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[12px] text-muted">
          <span>{series[0]?.day.split("-").reverse().slice(0, 2).join("/")}</span>
          <span>hoje</span>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="card-premium p-5 sm:p-6" data-testid="insights-origem">
          <p className="mb-4 font-medium text-ink">De onde vieram as visitas</p>
          <Bars rows={d.sources.map((s) => ({ label: SOURCE_LABEL[s.source] ?? s.source, value: s.visits }))} />
          <p className="mt-4 text-[12.5px] text-muted">
            Dica: para saber quem veio do Instagram, use os links da aba <Link href="/admin/links" className="underline">Links para enviar</Link>.
          </p>
        </div>
        <div className="card-premium p-5 sm:p-6" data-testid="insights-paginas">
          <p className="mb-4 font-medium text-ink">Páginas mais vistas</p>
          <Bars rows={d.pages.map((x) => ({ label: pageLabel(x.path), value: x.views }))} />
          <p className="mt-4 flex items-center gap-1.5 text-[12.5px] text-muted">
            <Smartphone className="size-3.5" />{" "}
            <span data-sensitive>
              {mobilePct}% celular · {d.visits ? 100 - mobilePct : 0}% computador
            </span>
          </p>
        </div>
      </div>
    </>
  );
}

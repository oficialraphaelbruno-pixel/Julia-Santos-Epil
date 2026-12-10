import type { Metadata } from "next";
import Link from "next/link";
import { Mail, MessageCircleHeart, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { EmptyState } from "@/components/ui/empty";
import { FollowupSettings, LeadActions } from "@/components/admin/followup-manager";
import { LEAD_STATUS_LABEL, type LeadStatus } from "@/lib/leads";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, nowMs } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Follow-up" };

interface Lead {
  id: string;
  name: string;
  phone: string;
  service_name: string | null;
  note: string | null;
  status: LeadStatus;
  created_at: string;
  contacted_at: string | null;
}

const TABS: { key: LeadStatus | "todos"; label: string }[] = [
  { key: "novo", label: "Novos" },
  { key: "contatado", label: "Contatados" },
  { key: "agendou", label: "Agendaram" },
  { key: "sem_interesse", label: "Sem interesse" },
  { key: "todos", label: "Todos" },
];

const BADGE: Record<LeadStatus, string> = {
  novo: "bg-amber-50 text-amber-800",
  contatado: "bg-sky-50 text-sky-800",
  agendou: "bg-emerald-50 text-emerald-800",
  sem_interesse: "bg-zinc-100 text-zinc-600",
};

export default async function FollowupPage({ searchParams }: { searchParams: Promise<{ situacao?: string }> }) {
  const ctx = await requireAdmin();
  const { situacao } = await searchParams;
  const tab = (TABS.some((t) => t.key === situacao) ? situacao : "novo") as LeadStatus | "todos";
  const tz = ctx.business.timezone;
  const owner = ctx.business.name.split(" ")[0];
  const [{ data: leads }, { data: settings }] = await Promise.all([
    ctx.supabase
      .from("assistant_leads")
      .select("id, name, phone, service_name, note, status, created_at, contacted_at")
      .eq("business_id", ctx.business.id)
      .order("created_at", { ascending: false })
      .limit(500),
    ctx.supabase
      .from("assistant_settings")
      .select("followup_return_days, followup_quiz_enabled, followup_second_days, followup_third_hours")
      .eq("business_id", ctx.business.id)
      .maybeSingle(),
  ]);
  const { data: journeys } = await ctx.supabase
    .from("return_followups")
    .select("email1_at, email2_at, email3_at, quiz_at, stopped_reason")
    .eq("business_id", ctx.business.id)
    .gte("created_at", new Date(nowMs() - 90 * 86400000).toISOString())
    .limit(2000);
  const js = journeys ?? [];
  const funnel = [
    { label: "Receberam o e-mail 1", value: js.filter((j) => j.email1_at).length },
    { label: "Receberam o quiz", value: js.filter((j) => j.email2_at).length },
    { label: "Responderam o quiz", value: js.filter((j) => j.quiz_at).length },
    { label: "Receberam o e-mail 3", value: js.filter((j) => j.email3_at).length },
    { label: "Voltaram a agendar", value: js.filter((j) => j.stopped_reason === "agendou").length },
    { label: "Saíram da lista", value: js.filter((j) => j.stopped_reason === "descadastrou").length },
  ];
  const all = (leads ?? []) as Lead[];
  const count = (k: LeadStatus) => all.filter((l) => l.status === k).length;
  const list = tab === "todos" ? all : all.filter((l) => l.status === tab);

  return (
    <>
      <PageHeader
        title="Follow-up"
        description="Pessoas que pediram para ser chamadas no WhatsApp pela assistente Mel, com o serviço de interesse. Quando a pessoa agenda com o mesmo WhatsApp, o pedido vai sozinho para “Agendaram”."
      />

      <nav className="mb-5 flex flex-wrap gap-2" aria-label="Situação">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/follow-up?situacao=${t.key}`}
            className={cn(
              "rounded-full border px-4 py-2 text-[13px] font-medium transition",
              tab === t.key ? "border-gold bg-cream text-gold-deep" : "border-line bg-white text-ink/70 hover:border-champagne",
            )}
            data-testid={`followup-aba-${t.key}`}
          >
            {t.label}
            {t.key !== "todos" ? ` (${count(t.key)})` : ` (${all.length})`}
          </Link>
        ))}
      </nav>

      {list.length === 0 ? (
        <EmptyState
          icon={<MessageCircleHeart />}
          title={tab === "novo" ? "Nenhum pedido novo" : "Nada por aqui"}
          description="Quando alguém pedir na assistente para ser chamada no WhatsApp, o pedido aparece aqui (e chega um aviso no e-mail do studio)."
        />
      ) : (
        <div className="card-premium divide-y divide-line/70 overflow-hidden" data-testid="followup-lista">
          {list.map((l) => {
            const first = l.name.split(" ")[0];
            const msg = `Oi, ${first}! Aqui é a ${owner}, do studio 💛 Vi que você conversou com a nossa assistente${l.service_name ? ` sobre ${l.service_name}` : ""}. Posso te ajudar a escolher o melhor horário?`;
            return (
              <div key={l.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-6" data-testid="followup-item">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">
                    {l.name} <span className="font-normal text-ink/70">· {formatPhone(l.phone)}</span>{" "}
                    <span className={cn("ml-1 rounded-full px-2 py-0.5 text-[12px]", BADGE[l.status])}>{LEAD_STATUS_LABEL[l.status]}</span>
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-muted">
                    {l.service_name ? `Interesse: ${l.service_name} · ` : ""}pedido em {formatDateTime(l.created_at, tz)}
                    {l.contacted_at ? ` · contatada em ${formatDateTime(l.contacted_at, tz)}` : ""}
                  </p>
                  {l.note ? <p className="mt-1 text-[13px] text-ink/75">Última pergunta: “{l.note}”</p> : null}
                </div>
                <LeadActions id={l.id} status={l.status} whatsappHref={whatsappLink(l.phone, msg)} />
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section className="card-premium space-y-4 p-5 sm:p-6">
          <p className="flex items-center gap-2 font-display text-lg text-ink">
            <Sparkles className="size-5 text-gold" /> Follow-up automático
          </p>
          <FollowupSettings
            config={{
              days: (settings?.followup_return_days as number | null) ?? null,
              quiz: Boolean(settings?.followup_quiz_enabled),
              secondDays: (settings?.followup_second_days as number | undefined) ?? 7,
              thirdHours: (settings?.followup_third_hours as number | undefined) ?? 72,
            }}
            canEdit={ctx.canEdit("assistente")}
          />
          {js.length ? (
            <div className="rounded-2xl border border-line p-4" data-testid="followup-funil">
              <p className="mb-2 text-[13px] font-medium text-ink">Últimos 90 dias</p>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {funnel.map((f) => (
                  <div key={f.label} className="rounded-xl bg-ivory px-3 py-2">
                    <dt className="text-[12px] text-muted">{f.label}</dt>
                    <dd className="font-display text-xl text-ink">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </section>
        <section className="card-premium space-y-3 p-5 text-sm text-ink/80 sm:p-6">
          <p className="flex items-center gap-2 font-display text-lg text-ink">
            <Mail className="size-5 text-gold" /> O que já é feito sozinho
          </p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Confirmação, lembrete da véspera e e-mails de remarcação e cancelamento.</li>
            <li>Depois do atendimento concluído: e-mail com os cuidados pós (quando o serviço tem orientações) e o link da página de pós-atendimento.</li>
            <li>A Mel reconhece quem volta ao site neste aparelho, chama pelo nome e oferece os horários do serviço que a pessoa olhou.</li>
            <li>
              Para enviar o pós-atendimento manualmente, use o botão na ficha da cliente ou a aba{" "}
              <Link href="/admin/links" className="text-gold-dark underline">
                Links para enviar
              </Link>
              .
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}

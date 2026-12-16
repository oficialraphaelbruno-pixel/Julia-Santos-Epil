import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { ReportSettings } from "@/components/admin/report-settings";
import { ReportPreview } from "@/components/admin/report-preview";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";
import { todayKey } from "@/lib/format";
import { buildMonthlyReport, monthLabel, renderMonthlyReport } from "@/lib/monthly-report";

export const metadata: Metadata = { title: "Resumo do mês" };

function shift(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  // Só o administrador geral (ADM Supremo) vê e configura o resumo.
  const ctx = await requireAdmin({ platformAdmin: true });
  const { mes } = await searchParams;
  const today = todayKey(ctx.business.timezone);
  // Abre no mês atual (até hoje); o e-mail automático do dia 1º manda o mês anterior fechado.
  const month = /^\d{4}-\d{2}$/.test(mes ?? "") ? mes! : today.slice(0, 7);
  const report = await buildMonthlyReport(ctx.business.id, month);
  const { data: biz } = await ctx.supabase.from("businesses").select("monthly_report_emails").eq("id", ctx.business.id).maybeSingle();
  const label = monthLabel(month);

  return (
    <>
      <PageHeader
        title="Resumo do mês"
        description="Todo dia 1º, o resumo do mês anterior chega por e-mail: faturamento, ticket médio, clientes, o que mais vendeu, cupons, sorteios e os números do site."
      />
      <ReportSettings emails={(biz?.monthly_report_emails as string[] | null) ?? []} month={month} monthLabel={label} />
      <div className="mb-4 mt-8 flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Mês anterior">
          <Link href={`/admin/resumo?mes=${shift(month, -1)}`}>
            <ChevronLeft />
          </Link>
        </Button>
        <Button asChild variant="ghost" size="icon" aria-label="Próximo mês">
          <Link href={`/admin/resumo?mes=${shift(month, 1)}`}>
            <ChevronRight />
          </Link>
        </Button>
        <h2 className="font-display text-xl text-ink first-letter:uppercase">Prévia: {label}</h2>
      </div>
      {report ? (
        <ReportPreview html={renderMonthlyReport(report)} />
      ) : null}
    </>
  );
}

import type { Metadata } from "next";
import { BarChart3, ExternalLink, HeartHandshake, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { CopyButton } from "@/components/ui/copy-button";
import { Button } from "@/components/ui/button";
import { WhatsAppIcon } from "@/components/site/icons";
import { requireAdmin } from "@/lib/auth";
import { nowMs } from "@/lib/format";
import { SITE_URL } from "@/lib/env";
import { QUIZ_RESULTS, type QuizResult } from "@/lib/skin-quiz";

export const metadata: Metadata = { title: "Links para enviar" };

function share(text: string) {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

function LinkRow({ label, url, message, testId }: { label: string; url: string; message: string; testId: string }) {
  return (
    <div className="rounded-2xl bg-ivory p-3" data-testid={testId}>
      <p className="text-[12.5px] font-medium text-ink">{label}</p>
      <p className="mt-1 break-all font-mono text-[12.5px] text-gold-deep">{url}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <CopyButton value={url} size="sm" variant="outline" />
        <Button asChild size="sm" variant="whatsapp">
          <a href={share(message)} target="_blank" rel="noopener noreferrer">
            <WhatsAppIcon className="size-4" /> Enviar no WhatsApp
          </a>
        </Button>
        <Button asChild size="sm" variant="ghost">
          <a href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink /> Abrir
          </a>
        </Button>
      </div>
    </div>
  );
}

export default async function LinksPage() {
  const ctx = await requireAdmin();
  const since = new Date(nowMs() - 30 * 864e5).toISOString();
  const [{ data: quiz }, { count: quizLeads }, { count: posLeads }] = await Promise.all([
    ctx.supabase.from("quiz_responses").select("result, source").eq("business_id", ctx.business.id).gte("created_at", since).limit(10000),
    ctx.supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }).eq("business_id", ctx.business.id).eq("source", "quiz").is("unsubscribed_at", null),
    ctx.supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }).eq("business_id", ctx.business.id).eq("source", "pos").is("unsubscribed_at", null),
  ]);
  const rows = (quiz ?? []) as { result: QuizResult; source: string | null }[];
  const byResult = (r: QuizResult) => rows.filter((x) => x.result === r).length;
  const bySource = Object.entries(
    rows.reduce<Record<string, number>>((acc, r) => {
      const k = r.source ?? "direto";
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const quizUrl = `${SITE_URL}/quiz`;
  const posUrl = `${SITE_URL}/pos-atendimento`;

  return (
    <>
      <PageHeader
        title="Links para enviar"
        description="Materiais prontos para divulgar: o quiz da pele para atrair novas clientes e a página de pós-atendimento para quem já foi atendida."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card-premium space-y-4 p-5 sm:p-6" data-testid="links-quiz">
          <p className="flex items-center gap-2 font-display text-xl text-ink">
            <Sparkles className="size-5 text-gold" /> Quiz “Sua pele está pronta?” (para leads)
          </p>
          <p className="text-[13.5px] text-muted">
            8 perguntas rápidas. No fim, a pessoa vê o resultado e os botões para agendar, falar no WhatsApp, seguir o Instagram e deixar o e-mail para promoções. Use um link diferente em cada lugar para saber de onde vieram as pessoas.
          </p>
          <LinkRow label="Link para a bio do Instagram" url={`${quizUrl}?origem=instagram`} message={`Descubra se sua pele está pronta para a epilação ✨ ${quizUrl}?origem=instagram`} testId="link-quiz-instagram" />
          <LinkRow
            label="Link para enviar no WhatsApp"
            url={`${quizUrl}?origem=whatsapp`}
            message={`Oi! Preparei um quiz rapidinho para você descobrir se sua pele está pronta para a epilação e como cuidar dela ✨ Leva 1 minuto: ${quizUrl}?origem=whatsapp`}
            testId="link-quiz-whatsapp"
          />
          <LinkRow label="Link geral (anúncios, status, outros)" url={quizUrl} message={`Descubra se sua pele está pronta para a epilação ✨ ${quizUrl}`} testId="link-quiz-geral" />

          <div className="rounded-2xl border border-line p-4" data-testid="quiz-estatisticas">
            <p className="flex items-center gap-2 text-sm font-medium text-ink">
              <BarChart3 className="size-4 text-gold" /> Últimos 30 dias
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-xl bg-ivory p-3">
                <p className="text-[12px] text-muted">Fizeram o quiz</p>
                <p className="font-display text-2xl text-ink" data-testid="quiz-total">{rows.length}</p>
              </div>
              {(["ready", "evolving", "needs_care"] as QuizResult[]).map((r) => (
                <div key={r} className="rounded-xl bg-ivory p-3">
                  <p className="text-[12px] text-muted">{QUIZ_RESULTS[r].label.replace("Sua pele está ", "")}</p>
                  <p className="font-display text-2xl text-ink">{byResult(r)}</p>
                </div>
              ))}
            </div>
            {bySource.length ? (
              <p className="mt-3 text-[12.5px] text-muted">De onde vieram: {bySource.map(([k, v]) => `${k} (${v})`).join(" · ")}</p>
            ) : null}
            <p className="mt-1 text-[12.5px] text-muted">
              {quizLeads ?? 0} e-mail(s) deixados no fim do quiz (veja em E-mails, filtro “Quiz da pele”).
            </p>
          </div>
        </section>

        <section className="card-premium space-y-4 p-5 sm:p-6" data-testid="links-pos">
          <p className="flex items-center gap-2 font-display text-xl text-ink">
            <HeartHandshake className="size-5 text-gold" /> Pós-atendimento (para clientes)
          </p>
          <p className="text-[13.5px] text-muted">
            Cuidados depois da epilação de cada serviço (os que estão cadastrados em Serviços), botão para agendar a próxima sessão, link pessoal de indicação, Instagram e caixa de promoções.
          </p>
          <LinkRow
            label="Link da página de pós-atendimento"
            url={posUrl}
            message={`Oi! Obrigada por vir 💛 Aqui estão os cuidados para os próximos dias, o atalho para agendar a próxima sessão e o programa de indicação: ${posUrl}`}
            testId="link-pos"
          />
          <p className="rounded-2xl bg-ivory p-3 text-[13px] text-ink/80">
            Dica: na ficha de cada cliente (Clientes → nome da cliente) tem o botão <b>“Enviar pós-atendimento”</b>, que já abre o WhatsApp dela com a mensagem e o link com o nome dela e o último serviço feito.
          </p>
          <p className="text-[12.5px] text-muted">{posLeads ?? 0} e-mail(s) deixados na página de pós-atendimento.</p>
        </section>

        <section className="card-premium space-y-4 p-5 sm:p-6" data-testid="links-fidelidade">
          <p className="flex items-center gap-2 font-display text-xl text-ink">
            <HeartHandshake className="size-5 text-gold" /> Cartão Fidelidade (para clientes)
          </p>
          <p className="text-[13.5px] text-muted">
            A cliente informa o WhatsApp e o e-mail do cadastro e vê os carimbos dela, quantos faltam e se tem presente disponível. As regras ficam em Fidelidade.
          </p>
          <LinkRow
            label="Link da página do Cartão Fidelidade"
            url={`${SITE_URL}/fidelidade`}
            message={`Oi! 💛 Você sabia que aqui no studio tem Cartão Fidelidade? A cada atendimento você ganha um carimbo e, ao completar o cartão, ganha um presente! Veja os seus carimbos: ${SITE_URL}/fidelidade`}
            testId="link-fidelidade"
          />
        </section>
      </div>
    </>
  );
}

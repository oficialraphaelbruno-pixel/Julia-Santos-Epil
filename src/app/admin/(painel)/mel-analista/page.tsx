import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { AnalystChat } from "@/components/admin/analyst-chat";
import { requireAdmin } from "@/lib/auth";
import { openAIConfigured } from "@/lib/openai-text";

export const metadata: Metadata = { title: "Mel Analista" };

export default async function MelAnalystPage() {
  // Só o ADM Supremo (administrador geral) entra aqui.
  await requireAdmin({ platformAdmin: true });
  return (
    <>
      <PageHeader
        title="Mel Analista"
        description="Pergunte sobre o studio (financeiro, clientes, agenda) e receba um relatório fácil de entender. Exclusivo do ADM Supremo."
      />
      {openAIConfigured() ? null : (
        <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          A IA não está configurada no servidor (falta a chave da OpenAI). A Mel Analista precisa dela para responder.
        </p>
      )}
      <AnalystChat />
      <p className="mt-3 text-[12.5px] text-muted">
        A Mel só consulta os dados: ela não altera nada no sistema. As perguntas usam a mesma IA da Mel do site e contam no consumo de crédito da assistente.
      </p>
    </>
  );
}

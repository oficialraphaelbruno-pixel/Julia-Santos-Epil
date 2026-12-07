import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { PushDeviceSettings } from "@/components/admin/push-device-settings";
import { MarkSeenOnView } from "@/components/admin/mark-seen-on-view";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { Bell } from "lucide-react";

export const metadata: Metadata = { title: "Notificações" };

export default async function NotificacoesPage() {
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone ?? "America/Sao_Paulo";
  const { data } = await ctx.supabase
    .from("admin_notifications")
    .select("id, title, body, url, created_at")
    .eq("business_id", ctx.business.id)
    .order("created_at", { ascending: false })
    .limit(60);
  const items = data ?? [];
  return (
    <div className="space-y-6">
      <MarkSeenOnView />
      <PageHeader
        title="Notificações"
        description="Receba um aviso no celular ou no computador quando uma cliente agendar, remarcar, cancelar, avisar que fez o Pix do sinal ou pedir contato pela Mel."
      />
      <Card>
        <CardContent>
          <p className="font-display text-lg">Notificações neste aparelho</p>
          <p className="mb-4 mt-1 text-[13px] text-muted">
            Ative em cada aparelho onde você quer receber (celular, computador). Só quem entra no painel recebe; as clientes não veem nada disso.
          </p>
          <PushDeviceSettings />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <p className="mb-3 font-display text-lg">Últimos avisos</p>
          {items.length ? (
            <ul className="divide-y divide-line/60" data-testid="lista-avisos">
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.url as string} className="block py-3 hover:bg-ivory/60">
                    <p className="text-[14px] font-medium">{n.title as string}</p>
                    <p className="text-[13px] text-ink/70">{n.body as string}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">{formatDateTime(n.created_at as string, tz)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Bell />} title="Nenhum aviso ainda" description="Os avisos aparecem aqui assim que houver movimento das clientes." />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

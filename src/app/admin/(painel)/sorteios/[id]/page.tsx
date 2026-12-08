import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { DeleteGiveawayButton, DrawPanel, GiveawayEditor, ParticipantsPanel, type ResultRow } from "@/components/admin/giveaway/giveaway-manager";
import { Card, CardContent } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, inTz } from "@/lib/format";
import { openAIConfigured } from "@/lib/openai-text";
import { normalizeBrazilPhone } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";

export const metadata: Metadata = { title: "Sorteio" };

const pad = (n: number) => String(n).padStart(2, "0");

export default async function SorteioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone ?? "America/Sao_Paulo";
  const { data: g } = await ctx.supabase.from("giveaways").select("*").eq("id", id).eq("business_id", ctx.business.id).maybeSingle();
  if (!g) notFound();
  const [{ data: parts }, { data: res }] = await Promise.all([
    ctx.supabase.from("giveaway_participants").select("id, name, contact, client_id").eq("giveaway_id", id).order("created_at").limit(5000),
    ctx.supabase
      .from("giveaway_results")
      .select("id, position, status, disqualify_reason, participants_count, list_hash, drawn_at, participant:giveaway_participants(name, contact)")
      .eq("giveaway_id", id)
      .order("position"),
  ]);
  const canEdit = ctx.canEdit("sorteios");
  const participants = (parts ?? []).map((p) => ({ id: p.id as string, name: p.name as string, contact: p.contact as string, fromClient: Boolean(p.client_id) }));
  const results: ResultRow[] = (res ?? []).map((r) => {
    const p = r.participant as unknown as { name: string; contact: string };
    const phone = normalizeBrazilPhone(p.contact);
    return {
      id: r.id as string,
      position: r.position as number,
      status: r.status as ResultRow["status"],
      reason: (r.disqualify_reason as string | null) ?? null,
      name: p.name,
      contact: p.contact,
      whatsapp: phone && !p.contact.startsWith("@") ? whatsappLink(phone) : null,
    };
  });
  const first = res?.[0];
  const d = g.draw_at ? inTz(g.draw_at as string, tz) : null;
  const drawn = results.length > 0;

  return (
    <div className="space-y-6">
      <Link href="/admin/sorteios" className="inline-flex items-center gap-1.5 text-[13px] text-gold-deep hover:underline">
        <ArrowLeft className="size-4" /> Sorteios
      </Link>
      <PageHeader title={g.title as string} description={drawn ? "Sorteio realizado. A lista de participantes ficou travada." : "Preencha as regras, adicione as participantes e, na hora, abra a tela do sorteio."} actions={canEdit ? <DeleteGiveawayButton id={id} /> : undefined} />

      <Card className="border-champagne/60">
        <CardContent>
          <p className="mb-3 font-display text-lg">Sortear</p>
          <DrawPanel
            giveaway={{ id, title: g.title as string, prize: g.prize as string, art_url: (g.art_url as string | null) ?? null, winners_count: g.winners_count as number }}
            businessName={ctx.business.name}
            participants={participants.map((p) => ({ name: p.name, contact: p.contact }))}
            results={results}
            audit={first ? { when: formatDateTime(first.drawn_at as string, tz), count: first.participants_count as number, hash: first.list_hash as string } : null}
            canEdit={canEdit}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <p className="mb-4 font-display text-lg">Regras, arte e textos</p>
          <GiveawayEditor
            canEdit={canEdit}
            aiReady={openAIConfigured()}
            drawn={drawn}
            data={{
              id,
              title: g.title as string,
              prize: g.prize as string,
              how_to_join: g.how_to_join as string,
              rules: g.rules as string,
              art_url: (g.art_url as string | null) ?? null,
              draw_date: d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : "",
              draw_time: d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "",
              winners_count: g.winners_count as number,
              promo_text: g.promo_text as string,
              result_text: g.result_text as string,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <p className="mb-4 font-display text-lg">Participantes</p>
          <ParticipantsPanel giveawayId={id} rows={participants} locked={drawn} canEdit={canEdit} />
        </CardContent>
      </Card>
    </div>
  );
}

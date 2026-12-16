import type { Metadata } from "next";
import Link from "next/link";
import { Gift, Stamp } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { AreaLockedNotice } from "@/components/admin/area-locked-notice";
import { LoyaltySettings, type LoyaltyProgramRow } from "@/components/admin/loyalty-settings";
import { LoyaltyStamps } from "@/components/site/loyalty-stamps";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty";
import { WhatsAppIcon } from "@/components/site/icons";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { AREA_LABEL } from "@/lib/permissions";
import { whatsappLink } from "@/lib/whatsapp";
import { SITE_URL } from "@/lib/env";

export const metadata: Metadata = { title: "Fidelidade" };

interface Row {
  client_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  stamps_total: number;
  card_stamps: number;
  rewards_available: number;
  next_reward_expires_at: string | null;
  rewards_used: number;
  last_visit: string | null;
}

export default async function LoyaltyPage({ searchParams }: { searchParams: Promise<{ filtro?: string }> }) {
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone;
  const { filtro } = await searchParams;
  const [{ data: program }, { data: services }, { data: rows }, { count: used }] = await Promise.all([
    ctx.supabase
      .from("loyalty_programs")
      .select("enabled, start_date, visits_required, reward_service_id, reward_valid_days, auto_complete")
      .eq("business_id", ctx.business.id)
      .maybeSingle(),
    ctx.supabase.from("services").select("id, name, price_cents").eq("business_id", ctx.business.id).eq("status", "active").eq("is_combo", false).order("sort_order").order("name"),
    ctx.supabase.rpc("loyalty_overview", { p_business_id: ctx.business.id }),
    ctx.supabase.from("loyalty_rewards").select("id", { count: "exact", head: true }).eq("business_id", ctx.business.id).eq("status", "used"),
  ]);
  const p = program as LoyaltyProgramRow | null;
  const canEdit = ctx.canEdit("fidelidade");
  const reward = (services ?? []).find((s) => s.id === p?.reward_service_id);
  const required = p?.visits_required ?? 5;
  const all = ((rows ?? []) as Row[]).sort(
    (a, b) => b.rewards_available - a.rewards_available || b.card_stamps - a.card_stamps || a.full_name.localeCompare(b.full_name),
  );
  const withGift = all.filter((r) => r.rewards_available > 0);
  const nearly = all.filter((r) => r.rewards_available === 0 && r.card_stamps >= required - 1);
  const list = filtro === "presente" ? withGift : filtro === "perto" ? nearly : all;
  const publicUrl = `${SITE_URL}/fidelidade`;

  function waMessage(r: Row) {
    const first = r.full_name.split(" ")[0];
    const name = reward?.name ?? "seu presente";
    if (r.rewards_available > 0) {
      return `Oi, ${first}! 💛 Você completou seu Cartão Fidelidade aqui no studio e ganhou uma ${name} de presente${r.next_reward_expires_at ? ` (válida até ${formatDate(r.next_reward_expires_at, tz)})` : ""}! É só agendar incluindo a ${name} com o mesmo WhatsApp e e-mail do cadastro que o presente entra sozinho. Acompanhe seu cartão: ${publicUrl}`;
    }
    const left = required - r.card_stamps;
    return `Oi, ${first}! 💛 Você já tem ${r.card_stamps} de ${required} carimbos no nosso Cartão Fidelidade. Falta${left === 1 ? "" : "m"} só ${left} para você ganhar uma ${name} de presente! Acompanhe seu cartão: ${publicUrl}`;
  }

  return (
    <>
      <PageHeader
        title="Fidelidade"
        description={`Cartão de carimbos: a cada ${required} atendimentos concluídos, a cliente ganha ${reward ? `uma ${reward.name}` : "um presente"} no agendamento seguinte.`}
      />
      <AreaLockedNotice labels={canEdit ? [] : [AREA_LABEL.fidelidade]} />
      {p ? <LoyaltySettings program={p} services={services ?? []} canEdit={canEdit} /> : null}

      <div className="mt-6 card-premium flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium text-ink">Página do cartão para as clientes</p>
          <p className="text-[13px] text-muted">A cliente informa WhatsApp + e-mail do cadastro e vê os carimbos dela. Pode mandar no WhatsApp ou colocar na bio.</p>
          <p className="mt-1 font-mono text-[13px] text-gold-dark">{publicUrl}</p>
        </div>
        <CopyButton value={publicUrl} label="Copiar link" variant="soft" size="sm" />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Clientes no programa", all.length],
          ["Perto de ganhar", nearly.length],
          ["Presentes disponíveis", withGift.length],
          ["Presentes usados", used ?? 0],
        ].map(([label, value]) => (
          <div key={label as string} className="card-premium p-4">
            <p className="text-[12.5px] text-muted">{label}</p>
            <p className="font-display text-2xl text-ink">{value}</p>
          </div>
        ))}
      </div>

      <div className="mb-3 mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl">Cartões das clientes</h2>
        <div className="flex gap-1.5 text-[13px]">
          {[
            ["", "Todas"],
            ["presente", "🎁 Com presente"],
            ["perto", "Perto de ganhar"],
          ].map(([k, label]) => (
            <Link
              key={k}
              href={k ? `/admin/fidelidade?filtro=${k}` : "/admin/fidelidade"}
              className={`rounded-full border px-3 py-1 ${(filtro ?? "") === k ? "border-gold bg-cream text-gold-dark" : "border-line text-muted"}`}
            >
              {label}
            </Link>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={<Stamp />}
          title={all.length ? "Ninguém neste filtro" : "Nenhum carimbo ainda"}
          description={
            p?.enabled
              ? `Os cartões aparecem aqui assim que as clientes tiverem atendimentos concluídos a partir de ${p ? formatDate(`${p.start_date}T12:00:00Z`, tz) : ""}.`
              : "Ligue o programa acima para começar a contar os carimbos."
          }
        />
      ) : (
        <div className="card-premium divide-y divide-line/70 overflow-hidden" data-testid="loyalty-list">
          {list.map((r) => (
            <div key={r.client_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm sm:px-6" data-testid="loyalty-row">
              <div className="min-w-0 space-y-1.5">
                <Link href={`/admin/clientes/${r.client_id}`} className="font-medium text-ink hover:underline" data-sensitive>
                  {r.full_name}
                </Link>
                <LoyaltyStamps required={required} stamps={r.card_stamps} rewardReady={r.rewards_available > 0} size="sm" />
                <p className="text-[12.5px] text-muted">
                  {r.rewards_available > 0 ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
                      <Gift className="mr-1 inline size-3.5" />
                      Presente disponível{r.next_reward_expires_at ? ` até ${formatDate(r.next_reward_expires_at, tz)}` : ""}
                    </span>
                  ) : (
                    `${r.card_stamps} de ${required} carimbos`
                  )}
                  {r.rewards_used ? ` · ${r.rewards_used} presente(s) usado(s)` : ""}
                  {r.last_visit ? ` · último atendimento ${formatDate(r.last_visit, tz)}` : ""}
                </p>
              </div>
              <a
                href={whatsappLink(r.phone, waMessage(r))}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1f9d55] px-3 py-1.5 text-[12.5px] font-medium text-white"
                data-testid="loyalty-whatsapp"
              >
                <WhatsAppIcon className="size-3.5" /> Avisar no WhatsApp
              </a>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

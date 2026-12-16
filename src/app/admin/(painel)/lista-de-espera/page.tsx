import type { Metadata } from "next";
import { BellRing } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { WaitlistRemove } from "@/components/admin/waitlist-remove";
import { EmptyState } from "@/components/ui/empty";
import { WhatsAppIcon } from "@/components/site/icons";
import { requireAdmin } from "@/lib/auth";
import { formatDateKey, formatDateTime, todayKey } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";
import { SITE_URL } from "@/lib/env";

export const metadata: Metadata = { title: "Lista de espera" };

interface Entry {
  id: string;
  full_name: string;
  phone: string;
  email: string;
  service_names: string;
  service_ids: string[];
  day: string;
  status: "active" | "notified" | "booked" | "cancelled" | "expired";
  notified_count: number;
  last_notified_at: string | null;
  created_at: string;
}

const STATUS: Record<Entry["status"], [string, string]> = {
  active: ["Aguardando vaga", "bg-amber-50 text-amber-800"],
  notified: ["Avisada por e-mail", "bg-sky-50 text-sky-800"],
  booked: ["Agendou", "bg-emerald-50 text-emerald-800"],
  cancelled: ["Removida", "bg-zinc-100 text-zinc-600"],
  expired: ["Dia passou", "bg-zinc-100 text-zinc-600"],
};

export default async function WaitlistPage() {
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone;
  const today = todayKey(tz);
  const { data } = await ctx.supabase
    .from("waitlist_entries")
    .select("id, full_name, phone, email, service_names, service_ids, day, status, notified_count, last_notified_at, created_at")
    .eq("business_id", ctx.business.id)
    .gte("day", today)
    .order("day")
    .order("created_at");
  const list = (data ?? []) as Entry[];
  const open = list.filter((e) => e.status === "active" || e.status === "notified");
  const days = [...new Set(list.map((e) => e.day))];

  return (
    <>
      <PageHeader
        title="Lista de espera"
        description="Clientes que pediram para ser avisadas se abrir horário num dia. Quando um agendamento é cancelado ou o sinal vence, o sistema confere se há horário livre e avisa por e-mail. Quem agendar primeiro fica com a vaga."
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          ["Esperando vaga", open.length],
          ["Dias com espera", new Set(open.map((e) => e.day)).size],
          ["Agendaram pela lista", list.filter((e) => e.status === "booked").length],
        ].map(([label, value]) => (
          <div key={label as string} className="card-premium p-4">
            <p className="text-[12.5px] text-muted">{label}</p>
            <p className="font-display text-2xl text-ink">{value}</p>
          </div>
        ))}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<BellRing />} title="Ninguém na lista de espera" description="A cliente entra na lista pelo agendamento do site, no botão “Entre na lista de espera”." />
      ) : (
        <div className="space-y-6" data-testid="waitlist-list">
          {days.map((d) => (
            <section key={d}>
              <h2 className="mb-2 font-display text-lg text-ink first-letter:uppercase">{formatDateKey(d, "EEEE, dd/MM")}</h2>
              <div className="card-premium divide-y divide-line/70 overflow-hidden">
                {list
                  .filter((e) => e.day === d)
                  .map((e) => {
                    const first = e.full_name.split(" ")[0];
                    const link = `${SITE_URL}/agendar/${ctx.business.slug}?servico=${e.service_ids[0]}&data=${d}`;
                    const msg = `Oi, ${first}! Aqui é da ${ctx.business.name} 💛 Abriu horário em ${formatDateKey(d, "dd/MM")} para ${e.service_names}. Quer agendar? ${link}`;
                    return (
                      <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm sm:px-6" data-testid="waitlist-row">
                        <div className="min-w-0">
                          <p className="font-medium text-ink" data-sensitive>
                            {e.full_name} <span className="font-normal text-muted">· {formatPhone(e.phone)}</span>
                          </p>
                          <p className="text-[12.5px] text-muted">
                            {e.service_names} · entrou em {formatDateTime(e.created_at, tz)} ·{" "}
                            <span className={`rounded-full px-2 py-0.5 ${STATUS[e.status][1]}`}>{STATUS[e.status][0]}</span>
                            {e.notified_count ? ` · ${e.notified_count} aviso(s)` : ""}
                          </p>
                        </div>
                        {e.status === "active" || e.status === "notified" ? (
                          <div className="flex items-center gap-2">
                            <a
                              href={whatsappLink(e.phone, msg)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#1f9d55] px-3 py-1.5 text-[12.5px] font-medium text-white"
                            >
                              <WhatsAppIcon className="size-3.5" /> Chamar no WhatsApp
                            </a>
                            <WaitlistRemove id={e.id} />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

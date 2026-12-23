import { CalendarClock, CheckCircle2 } from "lucide-react";
import type { CampaignRun } from "@/lib/campaign-history";
import { formatDateKey } from "@/lib/format";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function CampaignHistory({ runs, upcoming }: { runs: CampaignRun[]; upcoming: { name: string; date: string; people?: number }[] }) {
  return (
    <section className="card-premium mb-6 p-5 sm:p-6" data-testid="campaign-history">
      <p className="font-display text-lg text-ink">Campanhas por e-mail</p>

      <p className="mt-1 text-[13px] text-muted">Os programados saem sozinhos no dia. Aniversários aparecem com até 60 dias de antecedência e se repetem todo mês.</p>
      {upcoming.length ? (
        <ul className="mt-3 space-y-1.5">
          {upcoming.map((c) => (
            <li key={`${c.name}${c.date}`} className="flex items-center gap-2 text-sm text-ink/80" data-testid="campaign-upcoming">
              <CalendarClock className="size-4 text-gold-dark" />
              <span className="font-medium text-ink">{c.name}</span> · programada para {formatDateKey(c.date)}
              {c.people ? ` · ${c.people} ${c.people === 1 ? "pessoa" : "pessoas"}` : ""}
            </li>
          ))}
        </ul>
      ) : null}

      {runs.length ? (
        <div className="mt-4 divide-y divide-line/70 border-t border-line/70">
          {runs.map((r) => (
            <details key={`${r.template}|${r.date}`} className="py-3 text-sm" data-testid="campaign-run">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-700" />
                <span className="font-medium text-ink">{r.name}</span>
                <span className="text-muted">
                  {r.date} às {r.time} · {r.sent.length} {r.sent.length === 1 ? "enviado" : "enviados"}
                  {r.sent.some((s) => s.opened !== null)
                    ? ` · ${plural(r.sent.filter((s) => s.opened).length, "abriu", "abriram")} · ${plural(r.sent.filter((s) => s.clicked).length, "clicou", "clicaram")}`
                    : " · sem medição de abertura"}
                </span>
                {r.failed.length ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[12px] text-amber-900">{r.failed.length} sem enviar</span> : null}
              </summary>
              <ul className="mt-2 space-y-0.5 pl-6 text-[13px] text-ink/70">
                {r.sent.map((p, i) => (
                  <li key={`${p.email}${i}`}>
                    <span data-sensitive>{p.email}</span>
                    {p.opened === null ? "" : p.clicked ? " · abriu e clicou" : p.opened ? " · abriu" : " · não abriu"}
                  </li>
                ))}
                {r.failed.map((e, i) => (
                  <li key={`f${e}${i}`} className="text-amber-800">
                    <span data-sensitive>{e}</span> (não enviado)
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">Nenhuma campanha enviada ainda.</p>
      )}
    </section>
  );
}

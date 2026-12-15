import Link from "next/link";
import { AlertTriangle, ClipboardList } from "lucide-react";
import {
  AESTHETIC_QUESTIONS,
  GUIDELINES,
  HEALTH_QUESTIONS,
  METHODS,
  SENSITIVITY,
  ageFrom,
  anamneseAlerts,
  blockingAnswers,
  termText,
  type AnamneseAnswers,
} from "@/lib/anamnese";
import { formatDateTime } from "@/lib/format";

/** Quadro resumido (agendamento / ficha da cliente): alertas + link para abrir a ficha. */
export function AnamneseSummary({ id, answers, signedAt, tz }: { id: string; answers: AnamneseAnswers; signedAt: string; tz: string }) {
  const alerts = anamneseAlerts(answers);
  return (
    <div data-testid="anamnese-resumo">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-display text-lg">
          <ClipboardList className="size-5 text-gold" /> Ficha de anamnese
        </p>
        <span className="text-[12.5px] text-muted">assinada em {formatDateTime(signedAt, tz)}</span>
      </div>
      {alerts.length ? (
        <ul className="mt-3 space-y-1.5" data-sensitive>
          {alerts.map((t) => (
            <li key={t} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13.5px] text-amber-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {t}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-[13.5px] text-emerald-800">Todas as respostas de saúde foram “Não”.</p>
      )}
      <Link href={`/admin/anamnese/${id}`} className="mt-3 inline-block text-sm font-medium text-gold-dark underline underline-offset-2" data-testid="abrir-anamnese">
        Abrir ficha completa
      </Link>
    </div>
  );
}

function Ans({ v }: { v: unknown }) {
  if (v === "sim") return <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[12.5px] font-semibold text-amber-900">Sim</span>;
  if (v === "nao") return <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[12.5px] font-medium text-emerald-800">Não</span>;
  return <span className="text-muted">—</span>;
}

/** Ficha completa (somente leitura, no painel). */
export function AnamneseFull({
  answers: a,
  clientName,
  phone,
  email,
  signedName,
  signedAt,
  tz,
  businessName,
}: {
  answers: AnamneseAnswers;
  clientName: string;
  phone: string;
  email: string | null;
  signedName: string;
  signedAt: string;
  tz: string;
  businessName: string;
}) {
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(signedAt));
  const age = ageFrom(String(a.nascimento ?? ""), todayKey);
  const methods = (a.metodos as string[] | undefined) ?? [];
  const blocked = blockingAnswers(a);
  const row = (label: string, value: React.ReactNode, detail?: string) => (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 py-2.5 last:border-0">
      <span className="text-[14px] text-ink">{label}</span>
      <span className="flex items-center gap-2">{value}</span>
      {detail ? <span className="w-full text-[13.5px] font-medium text-amber-900">→ {detail}</span> : null}
    </div>
  );
  const sec = (title: string, children: React.ReactNode) => (
    <section className="card-premium p-5">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-gold-dark">{title}</p>
      {children}
    </section>
  );
  return (
    <div className="space-y-4" data-sensitive data-testid="anamnese-completa">
      {blocked.length ? (
        <p className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          Atenção: resposta que contraindica o procedimento ({blocked.map((q) => q.label.replace(/\?$/, "")).join("; ")}).
        </p>
      ) : null}
      {sec(
        "Dados pessoais",
        <div className="grid gap-x-6 gap-y-1 text-[14px] sm:grid-cols-2">
          <p>
            <span className="text-muted">Nome:</span> {clientName}
          </p>
          <p>
            <span className="text-muted">Nascimento:</span> {a.nascimento ? String(a.nascimento).split("-").reverse().join("/") : "—"}
            {age !== null ? ` (${age} anos)` : ""}
          </p>
          <p>
            <span className="text-muted">WhatsApp:</span> {phone}
          </p>
          <p>
            <span className="text-muted">Profissão:</span> {String(a.profissao || "—")}
          </p>
          <p className="sm:col-span-2">
            <span className="text-muted">E-mail:</span> {email ?? "—"}
          </p>
        </div>,
      )}
      {sec(
        "Histórico de saúde",
        HEALTH_QUESTIONS.map((q) => <div key={q.key}>{row(q.label, <Ans v={a[q.key]} />, q.detail && a[q.key] === "sim" ? String(a[`${q.key}_qual`] ?? "") : undefined)}</div>),
      )}
      {sec(
        "Histórico estético",
        <>
          {row("Métodos já utilizados", <span className="text-[14px]">{methods.length ? METHODS.filter((m) => methods.includes(m.key)).map((m) => m.label).join(", ") : "—"}</span>)}
          {AESTHETIC_QUESTIONS.map((q) => (
            <div key={q.key}>{row(q.label, <Ans v={a[q.key]} />, q.detail && a[q.key] === "sim" ? String(a[`${q.key}_qual`] ?? "") : undefined)}</div>
          ))}
        </>,
      )}
      {sec(
        "Área a ser epilada",
        <>
          {row("Região(ões)", <span className="text-[14px]">{String(a.regioes || "—")}</span>)}
          {row("Sensibilidade da pele", <span className="text-[14px]">{SENSITIVITY.find((s) => s.key === a.sensibilidade)?.label ?? "—"}</span>)}
        </>,
      )}
      {sec(
        "Orientações importantes",
        <ul className="list-disc space-y-1 pl-5 text-[13.5px]">
          {GUIDELINES.map((g) => (
            <li key={g.text} className={g.strong ? "font-semibold" : ""}>
              {g.text}
            </li>
          ))}
        </ul>,
      )}
      {sec(
        "Termo de responsabilidade",
        <>
          <p className="text-[14px] leading-relaxed">{termText(businessName)}</p>
          <p className="mt-3 text-[14px]">
            <span className="text-muted">Aceito e assinado eletronicamente por</span> <b className="italic">{signedName}</b>{" "}
            <span className="text-muted">em {formatDateTime(signedAt, tz)}</span>
          </p>
        </>,
      )}
    </div>
  );
}

"use client";

import { AlertTriangle, ClipboardList, ShieldAlert } from "lucide-react";
import {
  AESTHETIC_QUESTIONS,
  GUIDELINES,
  HEALTH_QUESTIONS,
  METHODS,
  SENSITIVITY,
  ageFrom,
  blockingAnswers,
  termText,
  type AnamneseAnswers,
  type YesNoQuestion,
} from "@/lib/anamnese";
import { Input } from "@/components/ui/input";
import { WhatsAppIcon } from "@/components/site/icons";
import { Button } from "@/components/ui/button";
import { whatsappLink } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";

export interface AnamneseState {
  answers: AnamneseAnswers;
  accepted: boolean;
  signedName: string;
}

export const emptyAnamnese = (regioes = ""): AnamneseState => ({ answers: { metodos: [], regioes }, accepted: false, signedName: "" });

function YesNoRow({
  q,
  value,
  detail,
  error,
  onChange,
  onDetail,
}: {
  q: YesNoQuestion;
  value?: string;
  detail?: string;
  error?: string;
  onChange: (v: "sim" | "nao") => void;
  onDetail: (v: string) => void;
}) {
  return (
    <div className={cn("border-b border-line/60 py-3 last:border-0", q.short ? "sm:border-0" : "")} data-testid={`anamnese-${q.key}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[14.5px] text-ink">{q.label}</span>
        <div className="flex shrink-0 gap-1.5" role="radiogroup" aria-label={q.label}>
          {(["sim", "nao"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={value === v}
              onClick={() => onChange(v)}
              data-testid={`anamnese-${q.key}-${v}`}
              className={cn(
                "min-w-14 rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
                value === v
                  ? v === "sim"
                    ? "border-amber-500 bg-amber-50 text-amber-900"
                    : "border-gold bg-gold text-white"
                  : "border-line bg-white text-ink/70 hover:border-champagne",
              )}
            >
              {v === "sim" ? "Sim" : "Não"}
            </button>
          ))}
        </div>
      </div>
      {q.detail && value === "sim" ? (
        <Input
          className="mt-2"
          placeholder={`${q.detail}?`}
          value={detail ?? ""}
          onChange={(e) => onDetail(e.target.value)}
          aria-label={`${q.label} ${q.detail}`}
          data-testid={`anamnese-${q.key}-qual`}
        />
      ) : null}
      {error ? <p className="mt-1 text-[12.5px] text-rose-600">{error}</p> : null}
    </div>
  );
}

export function AnamneseForm({
  value,
  onChange,
  errors,
  businessName,
  whatsapp,
  todayKey,
  prefilledAt,
}: {
  value: AnamneseState;
  onChange: (v: AnamneseState) => void;
  errors: Record<string, string>;
  businessName: string;
  whatsapp: string | null;
  todayKey: string;
  /** Data da última ficha, quando a cliente já preencheu antes. */
  prefilledAt?: string | null;
}) {
  const a = value.answers;
  const set = (k: string, v: string | string[]) => onChange({ ...value, answers: { ...a, [k]: v } });
  const blocked = blockingAnswers(a);
  const age = ageFrom(String(a.nascimento ?? ""), todayKey);
  const methods = (a.metodos as string[] | undefined) ?? [];
  const row = (q: YesNoQuestion) => (
    <YesNoRow
      key={q.key}
      q={q}
      value={a[q.key] as string | undefined}
      detail={a[`${q.key}_qual`] as string | undefined}
      error={errors[q.key] ?? errors[`${q.key}_qual`]}
      onChange={(v) => set(q.key, v)}
      onDetail={(v) => set(`${q.key}_qual`, v)}
    />
  );

  return (
    <div className="space-y-5" data-testid="anamnese-form">
      <div className="flex items-start gap-3 rounded-2xl bg-ivory p-4">
        <ClipboardList className="mt-0.5 size-5 shrink-0 text-gold" />
        <div>
          <p className="font-display text-lg text-ink">Ficha de anamnese</p>
          <p className="text-[13px] leading-relaxed text-ink/70">
            Antes de concluir, responda à ficha de saúde. Ela é obrigatória e é analisada pela profissional antes do procedimento. Seus dados ficam
            guardados com segurança e só a equipe do studio tem acesso.
          </p>
          {prefilledAt ? (
            <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900" data-testid="anamnese-prefill">
              Encontramos a sua última ficha, de {prefilledAt}. Confira as respostas abaixo e atualize o que tiver mudado.
            </p>
          ) : null}
        </div>
      </div>

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-gold-dark">Dados pessoais</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-[13px] font-medium text-ink/80">
            Data de nascimento * {age !== null ? <span className="font-normal text-muted">({age} anos)</span> : null}
            <Input type="date" className="mt-1" value={String(a.nascimento ?? "")} max={todayKey} onChange={(e) => set("nascimento", e.target.value)} data-testid="anamnese-nascimento" aria-invalid={Boolean(errors.nascimento)} />
            {errors.nascimento ? <span className="mt-1 block text-[13px] font-normal text-rose-600">{errors.nascimento}</span> : null}
          </label>
          <label className="text-[13px] font-medium text-ink/80">
            Profissão
            <Input className="mt-1" value={String(a.profissao ?? "")} onChange={(e) => set("profissao", e.target.value)} maxLength={80} />
          </label>
        </div>
      </section>

      <section>
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-gold-dark">Histórico de saúde</p>
        <div className="rounded-2xl border border-line bg-white px-4">
          {HEALTH_QUESTIONS.filter((q) => !q.short).map(row)}
          <div className="grid sm:grid-cols-2 sm:gap-x-6">{HEALTH_QUESTIONS.filter((q) => q.short).map(row)}</div>
        </div>
      </section>

      {blocked.length ? (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-[14px] text-rose-900" role="alert" data-testid="anamnese-bloqueio">
          <p className="flex items-center gap-2 font-medium">
            <ShieldAlert className="size-5 shrink-0" /> Não é possível concluir o agendamento pelo site
          </p>
          <p className="mt-1.5 leading-relaxed">
            {blocked.some((q) => q.key === "roacutan") ? "O uso de isotretinoína (Roacutan) contraindica o procedimento com cera. " : ""}
            {blocked.some((q) => q.key === "pele") ? "Lesões, feridas, inflamações ou doenças de pele ativas impedem a realização do procedimento. " : ""}
            Fale com a {businessName} pelo WhatsApp para receber a orientação certa para o seu caso. 💛
          </p>
          {whatsapp ? (
            <Button asChild variant="whatsapp" size="sm" className="mt-3">
              <a
                href={whatsappLink(whatsapp, "Olá! Ao preencher a ficha de anamnese no site, o agendamento não pôde ser concluído. Pode me orientar? 💛")}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="anamnese-whatsapp"
              >
                <WhatsAppIcon /> Falar com o studio no WhatsApp
              </a>
            </Button>
          ) : null}
        </div>
      ) : null}

      <section>
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-gold-dark">Histórico estético</p>
        <div className="rounded-2xl border border-line bg-white px-4">
          <div className="border-b border-line/60 py-3">
            <p className="text-[14.5px] text-ink">Métodos já utilizados</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {METHODS.map((m) => {
                const on = methods.includes(m.key);
                return (
                  <button
                    key={m.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("metodos", on ? methods.filter((x) => x !== m.key) : [...methods, m.key])}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-[13px] transition",
                      on ? "border-gold bg-ivory font-medium text-gold-deep" : "border-line bg-white text-ink/70 hover:border-champagne",
                    )}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
          {AESTHETIC_QUESTIONS.map(row)}
        </div>
      </section>

      <section>
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-gold-dark">Área a ser epilada</p>
        <div className="space-y-3 rounded-2xl border border-line bg-white p-4">
          <label className="block text-[13px] font-medium text-ink/80">
            Região(ões)
            <Input className="mt-1" value={String(a.regioes ?? "")} onChange={(e) => set("regioes", e.target.value)} maxLength={300} />
          </label>
          <div>
            <p className="text-[13px] font-medium text-ink/80">Sensibilidade da pele</p>
            <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Sensibilidade da pele">
              {SENSITIVITY.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="radio"
                  aria-checked={a.sensibilidade === s.key}
                  onClick={() => set("sensibilidade", s.key)}
                  data-testid={`anamnese-sensibilidade-${s.key}`}
                  className={cn(
                    "min-w-20 rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
                    a.sensibilidade === s.key ? "border-gold bg-gold text-white" : "border-line bg-white text-ink/70 hover:border-champagne",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {errors.sensibilidade ? <p className="mt-1 text-[12.5px] text-rose-600">{errors.sensibilidade}</p> : null}
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#83561c]/40">
        <p className="bg-[#83561c] px-4 py-2.5 text-[14px] font-semibold text-white">Orientações importantes</p>
        <div className="bg-ivory px-4 py-3">
          <p className="mb-1.5 flex items-center gap-1.5 font-display italic text-[#83561c]">
            <AlertTriangle className="size-4" /> Muita atenção
          </p>
          <ul className="list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-ink/85">
            {GUIDELINES.map((g) => (
              <li key={g.text} className={g.strong ? "font-semibold text-ink" : ""}>
                {g.text}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-line p-4" data-testid="anamnese-termo">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-dark">Termo de responsabilidade</p>
        <label className="flex items-start gap-3 text-[14px] leading-relaxed text-ink/85">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[#b68d40]"
            checked={value.accepted}
            onChange={(e) => onChange({ ...value, accepted: e.target.checked })}
            data-testid="anamnese-aceite"
          />
          <span>{termText(businessName)} *</span>
        </label>
        {errors.accepted ? <p className="text-[12.5px] text-rose-600">{errors.accepted}</p> : null}
        <label className="block text-[13px] font-medium text-ink/80">
          Assinatura: digite seu nome completo *
          <Input
            className="mt-1"
            value={value.signedName}
            onChange={(e) => onChange({ ...value, signedName: e.target.value })}
            autoComplete="name"
            data-testid="anamnese-assinatura"
          />
        </label>
        {errors.signedName ? <p className="text-[12.5px] text-rose-600">{errors.signedName}</p> : null}
        <p className="text-[12px] text-muted">A assinatura eletrônica fica registrada com a data e a hora do agendamento.</p>
      </section>
    </div>
  );
}

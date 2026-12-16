"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveLoyaltyProgramAction } from "@/app/admin/actions/loyalty";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { formatMoney } from "@/lib/format";
import { loyaltyRuleLines } from "@/lib/loyalty-text";

export interface LoyaltyProgramRow {
  enabled: boolean;
  start_date: string;
  visits_required: number;
  reward_service_id: string | null;
  reward_valid_days: number | null;
  auto_complete: boolean;
}

export function LoyaltySettings({
  program,
  services,
  canEdit,
}: {
  program: LoyaltyProgramRow;
  services: { id: string; name: string; price_cents: number }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(program.enabled);
  const [startDate, setStartDate] = useState(program.start_date);
  const [visits, setVisits] = useState(String(program.visits_required));
  const [rewardId, setRewardId] = useState(program.reward_service_id ?? "");
  const [validDays, setValidDays] = useState(program.reward_valid_days ? String(program.reward_valid_days) : "");
  const [autoComplete, setAutoComplete] = useState(program.auto_complete);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const reward = services.find((s) => s.id === rewardId);
  const rules =
    reward && Number(visits) >= 2
      ? loyaltyRuleLines({
          required: Number(visits),
          rewardName: reward.name,
          rewardValueCents: reward.price_cents,
          validDays: validDays ? Number(validDays) : null,
          startDate,
        })
      : [];

  return (
    <form
      className="card-premium space-y-5 p-5 sm:p-6"
      data-testid="loyalty-settings"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        start(async () => {
          const r = await saveLoyaltyProgramAction({
            enabled,
            startDate,
            visitsRequired: Number(visits),
            rewardServiceId: rewardId,
            validDays: validDays ? Number(validDays) : "",
            autoComplete,
          });
          if (r.ok) {
            toast.success(r.message ?? "Salvo.");
            router.refresh();
          } else {
            setErrors(r.fieldErrors ?? {});
            toast.error(r.error);
          }
        });
      }}
    >
      <label className="flex items-center justify-between gap-3 rounded-2xl bg-ivory p-4">
        <span>
          <span className="block font-medium text-ink">Programa de fidelidade ativo</span>
          <span className="text-[13px] text-muted">Conta os carimbos, mostra o cartão para as clientes e aplica o presente no agendamento.</span>
        </span>
        <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canEdit} aria-label="Programa ativo" data-testid="loyalty-enabled" />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Começa a contar a partir de" htmlFor="loy-start" error={errors.startDate} hint="Só atendimentos a partir desta data valem carimbo.">
          <Input id="loy-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} disabled={!canEdit} />
        </Field>
        <Field label="Atendimentos para ganhar o presente" htmlFor="loy-visits" error={errors.visitsRequired} hint="Ex.: 5 = o presente vem no 6º agendamento.">
          <Input id="loy-visits" inputMode="numeric" value={visits} onChange={(e) => setVisits(e.target.value.replace(/\D/g, ""))} disabled={!canEdit} className="max-w-32" />
        </Field>
        <Field label="Presente" htmlFor="loy-reward" error={errors.rewardServiceId}>
          <Select id="loy-reward" value={rewardId} onChange={(e) => setRewardId(e.target.value)} disabled={!canEdit} data-testid="loyalty-reward">
            <option value="">Escolha o procedimento…</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({formatMoney(s.price_cents)})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Validade do presente (dias)" htmlFor="loy-days" error={errors.validDays} hint="Contados a partir de quando o cartão completa. Em branco = sem prazo.">
          <Input id="loy-days" inputMode="numeric" value={validDays} onChange={(e) => setValidDays(e.target.value.replace(/\D/g, ""))} disabled={!canEdit} className="max-w-32" />
        </Field>
      </div>

      <label className="flex items-center justify-between gap-3 rounded-2xl border border-line/70 p-4">
        <span>
          <span className="block font-medium text-ink">Concluir atendimentos automaticamente</span>
          <span className="text-[13px] text-muted">
            Agendamento confirmado cujo dia já terminou vira “Concluído” sozinho (vale carimbo e envia os cuidados pós). Se a cliente faltou, marque “Faltou” na agenda até o fim do dia.
          </span>
        </span>
        <Switch checked={autoComplete} onCheckedChange={setAutoComplete} disabled={!canEdit} aria-label="Concluir automaticamente" data-testid="loyalty-auto-complete" />
      </label>

      {rules.length ? (
        <div className="rounded-2xl bg-ivory p-4">
          <p className="mb-2 text-sm font-medium text-ink">Regras que as clientes veem (site, Mel e e-mails)</p>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink/75" data-testid="loyalty-rules">
            {rules.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" disabled={pending} data-testid="salvar-fidelidade">
            {pending ? <Loader2 className="animate-spin" /> : null} Salvar programa
          </Button>
        </div>
      ) : null}
    </form>
  );
}

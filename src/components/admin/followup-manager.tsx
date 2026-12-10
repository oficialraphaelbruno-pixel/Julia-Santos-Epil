"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { deleteLeadAction, saveFollowupSettingsAction, setLeadStatusAction } from "@/app/admin/actions/followup";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { WhatsAppIcon } from "@/components/site/icons";
import { LEAD_STATUS_LABEL, type LeadStatus } from "@/lib/leads";


/** Botões de cada pedido: chamar no WhatsApp (marca como contatado), mudar situação e excluir. */
export function LeadActions({ id, status, whatsappHref }: { id: string; status: LeadStatus; whatsappHref: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        router.refresh();
      } else toast.error(r.error);
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild size="sm" variant="whatsapp">
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="lead-whatsapp"
          onClick={() => {
            if (status === "novo") run(() => setLeadStatusAction(id, "contatado"));
          }}
        >
          <WhatsAppIcon className="size-4" /> Chamar no WhatsApp
        </a>
      </Button>
      <Select
        value={status}
        disabled={pending}
        onChange={(e) => run(() => setLeadStatusAction(id, e.target.value as LeadStatus))}
        className="h-9 w-auto py-0 text-[13px]"
        aria-label="Situação"
        data-testid="lead-status"
      >
        {(Object.keys(LEAD_STATUS_LABEL) as LeadStatus[]).map((s) => (
          <option key={s} value={s}>
            {LEAD_STATUS_LABEL[s]}
          </option>
        ))}
      </Select>
      <Button
        size="icon"
        variant="ghost"
        aria-label="Excluir pedido"
        disabled={pending}
        onClick={() => {
          if (confirm("Excluir este pedido de contato?")) run(() => deleteLeadAction(id));
        }}
      >
        {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
      </Button>
    </div>
  );
}

export interface FollowupConfig {
  days: number | null;
  quiz: boolean;
  secondDays: number;
  thirdHours: number;
}

export function FollowupSettings({ config, canEdit }: { config: FollowupConfig; canEdit: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(config.days !== null);
  const [value, setValue] = useState(String(config.days ?? 30));
  const [quiz, setQuiz] = useState(config.quiz);
  const [second, setSecond] = useState(String(config.secondDays));
  const [third, setThird] = useState(String(config.thirdHours));
  const [pending, start] = useTransition();
  const num = (v: string) => v.replace(/\D/g, "");
  return (
    <form
      className="space-y-3"
      data-testid="followup-settings"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveFollowupSettingsAction(enabled ? Number(value) : null, { quiz, secondDays: Number(second), thirdHours: Number(third) });
          if (r.ok) {
            toast.success(r.message ?? "Salvo.");
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      <label className="flex items-center justify-between gap-3 rounded-2xl bg-ivory p-4">
        <span>
          <span className="block font-medium text-ink">Lembrete de retorno por e-mail</span>
          <span className="text-[13px] text-muted">
            Convida a cliente para agendar de novo alguns dias depois do último atendimento (só para quem autorizou receber novidades e não tem horário marcado).
          </span>
        </span>
        <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canEdit} aria-label="Lembrete de retorno" data-testid="followup-retorno" />
      </label>
      {enabled ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
            <b className="mr-1">E-mail 1:</b> enviar
            <Input inputMode="numeric" value={value} onChange={(e) => setValue(num(e.target.value))} disabled={!canEdit} className="h-10 w-20 text-center" aria-label="Dias depois do atendimento" data-testid="followup-dias" />
            dias depois do atendimento.
          </div>
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-ivory p-4">
            <span>
              <span className="block font-medium text-ink">Sequência com quiz (e-mails 2 e 3)</span>
              <span className="text-[13px] text-muted">
                Se ela não agendar, recebe um quiz rapidinho sobre a pele e, depois, um último e-mail feito a partir das respostas. Para sozinho quando ela agenda.
              </span>
            </span>
            <Switch checked={quiz} onCheckedChange={setQuiz} disabled={!canEdit} aria-label="Sequência com quiz" data-testid="followup-quiz" />
          </label>
          {quiz ? (
            <div className="space-y-2 text-sm text-ink">
              <div className="flex flex-wrap items-center gap-2">
                <b className="mr-1">E-mail 2 (quiz):</b>
                <Input inputMode="numeric" value={second} onChange={(e) => setSecond(num(e.target.value))} disabled={!canEdit} className="h-10 w-20 text-center" aria-label="Dias depois do e-mail 1" data-testid="followup-dias-2" />
                dias depois do e-mail 1.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <b className="mr-1">E-mail 3:</b>
                <Input inputMode="numeric" value={third} onChange={(e) => setThird(num(e.target.value))} disabled={!canEdit} className="h-10 w-20 text-center" aria-label="Horas depois do e-mail 2" data-testid="followup-horas-3" />
                horas depois do e-mail 2.
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={pending} data-testid="followup-salvar">
            {pending ? <Loader2 className="animate-spin" /> : null} Salvar
          </Button>
        </div>
      ) : null}
    </form>
  );
}

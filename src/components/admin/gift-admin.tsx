"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Gift, Loader2, Mail, Plus, Trash2, Undo2, X } from "lucide-react";
import {
  applyGiftToAppointmentAction,
  cancelGiftOrderAction,
  confirmGiftPixAction,
  deleteGiftCampaignAction,
  extendGiftAction,
  refundGiftAction,
  removeGiftFromAppointmentAction,
  resendGiftEmailAction,
  saveGiftCampaignAction,
  saveGiftSettingsAction,
} from "@/app/admin/actions/gift-cards";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { formatMoney } from "@/lib/format";
import { GIFT_THEMES, GIFT_THEME_KEYS, giftTheme } from "@/lib/gift-themes";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  function run(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) {
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? "Pronto.");
        after?.();
        router.refresh();
      } else toast.error(r.error ?? "Erro.");
    });
  }
  return { pending, run };
}

export function GiftSettingsForm({
  settings,
  services,
}: {
  settings: { enabled: boolean; service_ids: string[]; valid_days: number };
  services: { id: string; name: string; price_cents: number }[];
}) {
  const { pending, run } = useRun();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [ids, setIds] = useState<string[]>(settings.service_ids);
  const [days, setDays] = useState(String(settings.valid_days));
  return (
    <form
      className="card-premium space-y-5 p-5 sm:p-6"
      data-testid="gift-settings"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          saveGiftSettingsAction({
            enabled,
            serviceIds: ids,
            validDays: Number(days),
          }),
        );
      }}
    >
      <label className="flex items-center justify-between gap-3 rounded-2xl bg-ivory p-4">
        <span>
          <span className="block font-medium text-ink">Vender vale-presente no site</span>
          <span className="text-[13px] text-muted">A página /vale-presente fica disponível para compra.</span>
        </span>
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Vale-presente ativo" data-testid="gift-enabled" />
      </label>
      <div>
        <Field label="Validade (dias depois do pagamento)" htmlFor="gift-days">
          <Input id="gift-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} className="max-w-32" />
        </Field>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-ink">Procedimentos que podem virar vale</p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {services.map((s) => (
            <label key={s.id} className="flex items-center gap-2 rounded-xl border border-line/70 px-3 py-2 text-[13.5px]">
              <input
                type="checkbox"
                className="size-4 accent-[#b68d40]"
                checked={ids.includes(s.id)}
                onChange={(e) => setIds((cur) => (e.target.checked ? [...cur, s.id] : cur.filter((x) => x !== s.id)))}
              />
              <span className="flex-1">{s.name}</span>
              <span className="text-muted">{formatMoney(s.price_cents)}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} data-testid="gift-settings-save">
          {pending ? <Loader2 className="animate-spin" /> : null} Salvar vale-presente
        </Button>
      </div>
    </form>
  );
}

export interface CampaignRow {
  id: string;
  name: string;
  theme: string;
  headline: string;
  default_message: string;
  starts_on: string | null;
  ends_on: string | null;
  active: boolean;
}

function CampaignForm({ c, onDone }: { c?: CampaignRow; onDone: () => void }) {
  const { pending, run } = useRun();
  const [name, setName] = useState(c?.name ?? "");
  const [theme, setTheme] = useState(c?.theme ?? "geral");
  const [headline, setHeadline] = useState(c?.headline ?? "");
  const [message, setMessage] = useState(c?.default_message ?? "");
  const [startsOn, setStartsOn] = useState(c?.starts_on ?? "");
  const [endsOn, setEndsOn] = useState(c?.ends_on ?? "");
  const [active, setActive] = useState(c?.active ?? true);
  return (
    <form
      className="space-y-3 rounded-2xl border border-champagne/60 bg-ivory p-4"
      data-testid="gift-campaign-form"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveGiftCampaignAction({ id: c?.id ?? null, name, theme, headline, defaultMessage: message, startsOn, endsOn, active }), onDone);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome" htmlFor="gc-name">
          <Input id="gc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Dia das Mães" data-testid="gc-name" />
        </Field>
        <Field label="Tema (cores do vale)" htmlFor="gc-theme">
          <Select id="gc-theme" value={theme} onChange={(e) => setTheme(e.target.value)} data-testid="gc-theme">
            {GIFT_THEME_KEYS.map((k) => (
              <option key={k} value={k}>
                {GIFT_THEMES[k].emoji} {GIFT_THEMES[k].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Título da página" htmlFor="gc-head" className="sm:col-span-2">
          <Input id="gc-head" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder={giftTheme(theme).title} maxLength={120} />
        </Field>
        <Field label="Mensagem sugerida" htmlFor="gc-msg" className="sm:col-span-2">
          <Textarea id="gc-msg" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={400} />
        </Field>
        <Field label="Começa em (opcional)" htmlFor="gc-start">
          <Input id="gc-start" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </Field>
        <Field label="Termina em (opcional)" htmlFor="gc-end">
          <Input id="gc-end" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-[13.5px]">
        <Switch checked={active} onCheckedChange={setActive} aria-label="Campanha ativa" /> Ativa
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending} data-testid="gc-save">
          {pending ? <Loader2 className="animate-spin" /> : null} Salvar campanha
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function GiftCampaigns({ campaigns, today }: { campaigns: CampaignRow[]; today: string }) {
  const { pending, run } = useRun();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="card-premium space-y-3 p-5 sm:p-6" data-testid="gift-campaigns">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-display text-lg text-ink">Campanhas</p>
          <p className="text-[13px] text-muted">Natal, Dia das Mães, Dia dos Namorados… A campanha ativa e dentro do período define as cores, o título e a mensagem sugerida.</p>
        </div>
        {editing !== "new" ? (
          <Button size="sm" variant="outline" onClick={() => setEditing("new")} data-testid="gc-new">
            <Plus /> Nova campanha
          </Button>
        ) : null}
      </div>
      {editing === "new" ? <CampaignForm onDone={() => setEditing(null)} /> : null}
      {campaigns.length === 0 && editing !== "new" ? <p className="text-[13.5px] text-muted">Sem campanhas: o site usa o tema geral (dourado).</p> : null}
      {campaigns.map((c) =>
        editing === c.id ? (
          <CampaignForm key={c.id} c={c} onDone={() => setEditing(null)} />
        ) : (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line/70 px-4 py-3 text-sm" data-testid="gc-row">
            <div>
              <p className="font-medium text-ink">
                {giftTheme(c.theme).emoji} {c.name}
              </p>
              <p className="text-[12.5px] text-muted">
                {c.active ? ((!c.starts_on || c.starts_on <= today) && (!c.ends_on || c.ends_on >= today) ? "No ar agora" : "Ativa, fora do período") : "Desativada"}
                {c.starts_on || c.ends_on ? ` · ${c.starts_on ?? "…"} a ${c.ends_on ?? "…"}` : ""}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(c.id)}>
                Editar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                aria-label="Remover campanha"
                onClick={() => {
                  if (confirm(`Remover a campanha “${c.name}”?`)) run(() => deleteGiftCampaignAction(c.id));
                }}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        ),
      )}
    </div>
  );
}

/** Pedido do vale: confirmar Pix, reenviar e-mail, cancelar. */
export function GiftOrderActions({ id, status }: { id: string; status: string }) {
  const { pending, run } = useRun();
  const [date, setDate] = useState("");
  const [value, setValue] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      {status === "aguardando" ? (
        <>
          <Button
            disabled={pending}
            data-testid="gift-confirm-pix"
            onClick={() => {
              if (confirm("Confirmar que o Pix deste vale caiu na conta? O vale será liberado e enviado por e-mail.")) run(() => confirmGiftPixAction(id));
            }}
          >
            {pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Pix recebido: liberar vale
          </Button>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (confirm("Cancelar este pedido (ainda não pago)?")) run(() => cancelGiftOrderAction(id));
            }}
          >
            <X /> Cancelar pedido
          </Button>
        </>
      ) : null}
      {status === "ativo" || status === "usado" ? (
        <Button variant="outline" disabled={pending} onClick={() => run(() => resendGiftEmailAction(id))} data-testid="gift-resend">
          {pending ? <Loader2 className="animate-spin" /> : <Mail />} Reenviar vale por e-mail
        </Button>
      ) : null}
      {status === "ativo" || status === "vencido" ? (
        <div className="mt-2 w-full space-y-3 rounded-2xl border border-line p-4 text-[13.5px]" data-testid="gift-manage">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Prorrogar até" htmlFor="gift-extend">
              <Input id="gift-extend" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Button variant="outline" disabled={pending || !date} onClick={() => run(() => extendGiftAction(id, date), () => setDate(""))} data-testid="gift-extend-save">
              Prorrogar
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Devolução do dinheiro (R$)" htmlFor="gift-refund" hint="Faça o Pix ou estorno por fora; aqui fica registrado.">
              <Input id="gift-refund" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0,00" />
            </Field>
            <Button
              variant="ghost"
              disabled={pending || !value.trim()}
              data-testid="gift-refund-save"
              onClick={() => {
                if (confirm("Registrar a devolução e cancelar este vale? Ele não poderá mais ser usado.")) run(() => refundGiftAction(id, value), () => setValue(""));
              }}
            >
              Registrar devolução
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Agendamento: usar (ou remover) vale-presente. */
export function GiftAppointmentBox({ appointmentId, discountCents, canApply }: { appointmentId: string; discountCents: number; canApply: boolean }) {
  const { pending, run } = useRun();
  const [code, setCode] = useState("");
  if (discountCents > 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 p-4 text-[14px] text-emerald-900" data-testid="gift-appt-applied">
        <span className="flex items-center gap-2">
          <Gift className="size-4" /> Vale-presente usado: − {formatMoney(discountCents)}
        </span>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => removeGiftFromAppointmentAction(appointmentId))}>
          {pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Remover vale
        </Button>
      </div>
    );
  }
  if (!canApply) return null;
  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-champagne/70 p-4"
      data-testid="gift-appt-form"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => applyGiftToAppointmentAction(appointmentId, code), () => setCode(""));
      }}
    >
      <Gift className="size-4 text-gold" />
      <span className="text-[13.5px] text-ink/80">Usar vale-presente:</span>
      <Input className="h-10 max-w-44 font-mono uppercase" placeholder="VP-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} data-testid="gift-appt-code" />
      <Button size="sm" type="submit" disabled={pending || !code.trim()} data-testid="gift-appt-apply">
        {pending ? <Loader2 className="animate-spin" /> : null} Aplicar
      </Button>
    </form>
  );
}

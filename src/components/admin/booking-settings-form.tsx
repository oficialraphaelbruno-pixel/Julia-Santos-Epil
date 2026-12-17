"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { saveBookingSettingsAction, type BookingSettingsInput } from "@/app/admin/actions/settings";
import { testInfinitePayAction, type InfinitePayTestResult } from "@/app/admin/actions/infinitepay";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { BookingSettings } from "@/lib/types";
import { PIX_KEY_TYPE_LABEL, formatPixKey } from "@/lib/pix";
import { FIXED_SLOT_OPTIONS, fixedSlotLabel } from "@/lib/booking-slot";

function Toggle({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4 py-3">
      <span>
        <span className="block text-[15px] font-medium text-ink">{title}</span>
        <span className="block text-[13px] text-muted">{description}</span>
      </span>
      {children}
    </label>
  );
}

export function BookingSettingsForm({ settings, canEdit }: { settings: BookingSettings; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const form = useForm<BookingSettingsInput>({
    defaultValues: {
      onlineEnabled: settings.online_enabled,
      introText: settings.intro_text ?? "",
      autoConfirm: settings.auto_confirm,
      minAdvanceHours: settings.min_advance_minutes / 60,
      maxAdvanceDays: settings.max_advance_days,
      slotInterval: settings.slot_interval_minutes,
      fixedSlot: settings.fixed_slot_minutes ?? 0,
      occupyRound: settings.occupy_round_minutes ?? 0,
      allowCancel: settings.allow_client_cancel,
      cancelMinHours: settings.cancel_min_hours,
      allowReschedule: settings.allow_client_reschedule,
      rescheduleMinHours: settings.reschedule_min_hours,
      cancellationPolicy: settings.cancellation_policy ?? "",
      maxActive: settings.max_active_bookings_per_client,
      depositEnabled: settings.deposit_enabled,
      depositPercent: settings.deposit_percent,
      depositDeadlineHours: settings.deposit_deadline_hours,
      pixKeyType: (settings.pix_key_type ?? "telefone") as BookingSettingsInput["pixKeyType"],
      pixKey: settings.pix_key_type === "telefone" ? formatPixKey(settings.pix_key, "telefone") : (settings.pix_key ?? ""),
      pixHolder: settings.pix_holder_name ?? "",
      pixBank: settings.pix_bank ?? "",
      pixCity: settings.pix_city ?? "",
      depositInstructions: settings.deposit_instructions ?? "",
      infinitepayEnabled: settings.deposit_provider === "infinitepay",
      infinitepayPix: settings.infinitepay_pix ?? false,
      allowFullPayment: settings.allow_full_payment ?? false,
      requireAnamnese: settings.require_anamnese ?? false,
      noShowLimit: settings.no_show_limit ?? 2,
      nightConfirm: settings.night_confirm_enabled ?? false,
      nightStart: (settings.night_start ?? "21:00").slice(0, 5),
      nightEnd: (settings.night_end ?? "07:00").slice(0, 5),
      nightUntil: (settings.night_until ?? "12:00").slice(0, 5),
      infinitepayHandle: settings.infinitepay_handle ?? "",
    },
  });
  const fixedSlot = form.watch("fixedSlot");
  const sw = (name: "onlineEnabled" | "autoConfirm" | "allowCancel" | "allowReschedule" | "depositEnabled" | "infinitepayEnabled" | "infinitepayPix" | "nightConfirm" | "allowFullPayment" | "requireAnamnese") => (
    <Controller control={form.control} name={name} render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} disabled={!canEdit} />} />
  );

  return (
    <form
      onSubmit={form.handleSubmit((v) =>
        start(async () => {
          const r = await saveBookingSettingsAction(v);
          if (r.ok) {
            toast.success(r.message ?? "Salvo!");
            router.refresh();
          } else {
            toast.error(r.error);
            Object.entries(r.fieldErrors ?? {}).forEach(([k, m]) => form.setError(k as keyof BookingSettingsInput, { message: m }));
          }
        }),
      )}
      className="space-y-6"
    >
      <div className="card-premium divide-y divide-line/70 px-5 sm:px-6">
        <Toggle title="Agendamento online ativo" description="Quando desativado, a página mostra o contato pelo WhatsApp.">
          {sw("onlineEnabled")}
        </Toggle>
        <Toggle title="Confirmação automática" description="Desligado: os agendamentos chegam como “Pendente” para você confirmar.">
          {sw("autoConfirm")}
        </Toggle>
        <Toggle title="Cliente pode cancelar pelo link" description="Respeitando o prazo mínimo abaixo.">
          {sw("allowCancel")}
        </Toggle>
        <Toggle title="Cliente pode reagendar pelo link" description="Respeitando o prazo mínimo abaixo.">
          {sw("allowReschedule")}
        </Toggle>
      </div>

      <div className="card-premium grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Antecedência mínima para reservar (horas)" htmlFor="bs-min">
          <Input id="bs-min" type="number" min={0} max={336} step={0.5} disabled={!canEdit} {...form.register("minAdvanceHours")} />
        </Field>
        <Field label="Prazo máximo para agendar (dias à frente)" htmlFor="bs-max">
          <Input id="bs-max" type="number" min={1} max={365} disabled={!canEdit} {...form.register("maxAdvanceDays")} />
        </Field>
        <Field label="Cancelamento online até (horas antes)" htmlFor="bs-cancel">
          <Input id="bs-cancel" type="number" min={0} max={720} disabled={!canEdit} {...form.register("cancelMinHours")} />
        </Field>
        <Field label="Reagendamento online até (horas antes)" htmlFor="bs-resch">
          <Input id="bs-resch" type="number" min={0} max={720} disabled={!canEdit} {...form.register("rescheduleMinHours")} />
        </Field>
        <Field
          label="Duração de cada horário na agenda"
          htmlFor="bs-fixed"
          hint="Com horário fixo, os horários aparecem de hora em hora (ex.: 9h, 10h, 11h)."
        >
          <Select id="bs-fixed" data-testid="fixed-slot" disabled={!canEdit} {...form.register("fixedSlot")}>
            {FIXED_SLOT_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {fixedSlotLabel(m)}
              </option>
            ))}
          </Select>
        </Field>
        {Number(fixedSlot) > 0 ? (
          <Field
            label="Tempo ocupado por agendamento"
            htmlFor="bs-occupy"
            hint={
              Number(form.watch("occupyRound")) > 0
                ? "Ex.: Virilha + Axila (1h30) às 13h ocupa até 14h30, e 14h30 já fica livre para outra cliente, além das horas cheias."
                : "Cada agendamento ocupa o horário inteiro, mesmo que o procedimento seja mais curto."
            }
          >
            <Select id="bs-occupy" data-testid="occupy-round" disabled={!canEdit} {...form.register("occupyRound")}>
              <option value={0}>O horário inteiro, seja qual for o procedimento</option>
              <option value={30}>Só o tempo real dos procedimentos (arredondado para meia hora)</option>
              <option value={15}>Só o tempo real dos procedimentos (arredondado para 15 minutos)</option>
            </Select>
          </Field>
        ) : null}
        <Field
          label="Intervalo entre horários exibidos"
          htmlFor="bs-step"
          hint={Number(fixedSlot) > 0 ? "Com horário fixo ligado, este intervalo não é usado: os horários seguem a duração fixa." : undefined}
        >
          <Select id="bs-step" disabled={!canEdit} {...form.register("slotInterval")}>
            {[5, 10, 15, 20, 30, 45, 60].map((m) => (
              <option key={m} value={m}>
                a cada {m} minutos
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Agendamentos ativos por cliente" htmlFor="bs-maxactive" hint="Evita reservas em excesso pelo mesmo WhatsApp.">
          <Input id="bs-maxactive" type="number" min={1} max={20} disabled={!canEdit} {...form.register("maxActive")} />
        </Field>
      </div>

      <div className="card-premium p-5 sm:p-6" data-testid="anamnese-settings">
        <Toggle
          title="Exigir ficha de anamnese no agendamento online"
          description="Antes de concluir, a cliente responde à ficha de saúde e aceita o termo de responsabilidade. Roacutan ou lesões ativas impedem o agendamento pelo site (a cliente é orientada a falar com você no WhatsApp). A ficha aparece no agendamento e vai em PDF no e-mail de confirmação da cliente."
        >
          {sw("requireAnamnese")}
        </Toggle>
      </div>

      <div className="card-premium space-y-3 p-5 sm:p-6" data-testid="night-settings">
        <Toggle
          title="Agendamento fora do horário precisa da sua confirmação"
          description="Quem agenda pelo site à noite ou de madrugada para a manhã seguinte consegue reservar, mas o horário fica aguardando a sua confirmação (mesmo se pagar o sinal). A cliente é avisada antes de concluir."
        >
          {sw("nightConfirm")}
        </Toggle>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Agendado a partir de" htmlFor="bs-night-start">
            <Input id="bs-night-start" type="time" disabled={!canEdit} {...form.register("nightStart")} />
          </Field>
          <Field label="até" htmlFor="bs-night-end">
            <Input id="bs-night-end" type="time" disabled={!canEdit} {...form.register("nightEnd")} />
          </Field>
          <Field label="Para horários da manhã seguinte até" htmlFor="bs-night-until">
            <Input id="bs-night-until" type="time" disabled={!canEdit} {...form.register("nightUntil")} />
          </Field>
        </div>
      </div>

      <div className="card-premium space-y-3 p-5 sm:p-6" data-testid="noshow-settings">
        <p className="font-medium text-ink">Controle de faltas</p>
        <p className="text-[13px] text-muted">
          A cliente que faltar (marcada como “Faltou” na agenda) a partir deste número de vezes só consegue agendar pelo site pagando o valor completo antecipado. Na ficha dela aparece o aviso e o botão “Perdoar faltas”.
        </p>
        <Field label="Exigir pagamento completo a partir de quantas faltas?" htmlFor="bs-noshow" hint="0 = desligado. Vale quando o sinal está ligado.">
          <Input id="bs-noshow" type="number" min={0} max={10} className="max-w-28" disabled={!canEdit} {...form.register("noShowLimit")} data-testid="noshow-limit" />
        </Field>
      </div>

      <div className="card-premium space-y-4 p-5 sm:p-6" data-testid="deposit-settings">
        <Toggle title="Cobrar sinal via Pix no agendamento online" description="O horário fica reservado (pendente) até você confirmar o recebimento do sinal.">
          {sw("depositEnabled")}
        </Toggle>
        <div data-testid="full-payment-toggle">
          <Toggle
            title="Permitir que a cliente pague o procedimento completo"
            description="Na revisão do agendamento, a cliente escolhe entre pagar só o sinal ou o valor completo (Pix ou cartão). O horário é confirmado do mesmo jeito."
          >
            {sw("allowFullPayment")}
          </Toggle>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Porcentagem do sinal (%)" htmlFor="bs-dp">
            <Input id="bs-dp" type="number" min={1} max={100} disabled={!canEdit} {...form.register("depositPercent")} />
          </Field>
          <Field label="Prazo para pagar o sinal (horas)" htmlFor="bs-dd">
            <Input id="bs-dd" type="number" min={1} max={168} disabled={!canEdit} {...form.register("depositDeadlineHours")} />
          </Field>
          <Field label="Tipo de chave Pix" htmlFor="bs-pt">
            <Select id="bs-pt" disabled={!canEdit} {...form.register("pixKeyType")}>
              {Object.entries(PIX_KEY_TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Chave Pix" htmlFor="bs-pk" error={form.formState.errors.pixKey?.message}>
            <Input id="bs-pk" disabled={!canEdit} {...form.register("pixKey")} />
          </Field>
          <Field label="Nome da favorecida (como aparece no banco)" htmlFor="bs-ph">
            <Input id="bs-ph" disabled={!canEdit} {...form.register("pixHolder")} />
          </Field>
          <Field label="Banco" htmlFor="bs-pb">
            <Input id="bs-pb" disabled={!canEdit} {...form.register("pixBank")} />
          </Field>
          <Field label="Cidade (usada no QR code Pix)" htmlFor="bs-pc" hint="Opcional. Ex.: Belo Horizonte">
            <Input id="bs-pc" disabled={!canEdit} {...form.register("pixCity")} />
          </Field>
        </div>
        <Field label="Instruções do sinal (exibidas à cliente)" htmlFor="bs-di" hint="Ex.: regras de devolução. Coloque as regras completas nos Termos de Uso.">
          <Textarea id="bs-di" rows={3} disabled={!canEdit} {...form.register("depositInstructions")} />
        </Field>
        <div className="space-y-3 rounded-2xl border border-line/70 bg-ivory/60 p-4" data-testid="infinitepay-settings">
          <Toggle
            title="Receber o sinal pela InfinitePay (Pix ou cartão)"
            description="A cliente paga por um link seguro da InfinitePay e o horário é confirmado sozinho, sem conferir comprovante. O Pix pela chave acima continua como alternativa."
          >
            {sw("infinitepayEnabled")}
          </Toggle>
          <Field
            label="InfiniteTag (sem o $)"
            htmlFor="bs-ip"
            error={form.formState.errors.infinitepayHandle?.message}
            hint="Antes de ligar: no app InfinitePay, ative Vendas → Checkout → Configurações → Habilitar Checkout Integrado. A taxa do cartão fica só informada no Financeiro."
          >
            <Input id="bs-ip" placeholder="caroline-julia-79y" disabled={!canEdit} {...form.register("infinitepayHandle")} />
          </Field>
          <Toggle
            title="Pix pela InfinitePay ativo"
            description="Ligue só depois de cadastrar uma chave Pix no app InfinitePay (Pix → Minhas chaves). Desligado: o link da InfinitePay fica só para cartão e o Pix aparece direto na chave acima, com QR Code e copia e cola."
          >
            {sw("infinitepayPix")}
          </Toggle>
          {canEdit ? <InfinitePayTest getHandle={() => form.getValues("infinitepayHandle") ?? ""} /> : null}
        </div>
      </div>

      <div className="card-premium space-y-4 p-5 sm:p-6">
        <Field label="Texto de apresentação da página de agendamento" htmlFor="bs-intro">
          <Textarea id="bs-intro" rows={3} disabled={!canEdit} placeholder="Ex.: Escolha o serviço e o melhor horário para você." {...form.register("introText")} />
        </Field>
        <Field label="Política de cancelamento (exibida antes de confirmar)" htmlFor="bs-policy">
          <Textarea id="bs-policy" rows={4} disabled={!canEdit} {...form.register("cancellationPolicy")} />
        </Field>
      </div>

      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Salvar configurações
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Botão "Testar conexão": cria um link de R$ 1,00 na conta da InfinitePay (nada é cobrado sem pagar). */
function InfinitePayTest({ getHandle }: { getHandle: () => string }) {
  const [result, setResult] = useState<InfinitePayTestResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2" data-testid="infinitepay-test">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => start(async () => setResult(await testInfinitePayAction(getHandle())))}
        data-testid="infinitepay-test-btn"
      >
        {pending ? <Loader2 className="animate-spin" /> : null} Testar conexão com a InfinitePay
      </Button>
      {result?.ok ? (
        <div className="rounded-xl bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900" data-testid="infinitepay-test-ok">
          <p>
            ✅ Conexão funcionando com <b>{result.handle}</b>.{" "}
            {result.withKey ? "API Key aceita (parcelamento com acréscimo pago pela cliente)." : "Sem API Key: o link funciona, mas sem as opções extras."}
          </p>
          <p className="mt-1">
            Para o teste completo, abra o{" "}
            <a href={result.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
              link de teste de R$ 1,00
            </a>
            , pague por Pix e depois estorne pelo app da InfinitePay.
          </p>
        </div>
      ) : result ? (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-[13px] text-rose-800" data-testid="infinitepay-test-error" role="alert">
          {result.error}
        </p>
      ) : null}
    </div>
  );
}

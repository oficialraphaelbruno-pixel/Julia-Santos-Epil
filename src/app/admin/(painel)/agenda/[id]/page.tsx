import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, Globe, MessageSquareText, NotebookPen, UserRound } from "lucide-react";
import { AppointmentForm } from "@/components/admin/appointment-form";
import { AppointmentStatusActions } from "@/components/admin/appointment-actions";
import { PaymentPanel, type PaymentRow } from "@/components/admin/payment-panel";
import type { CardFeeRate } from "@/lib/card-fees";
import { DepositPanel } from "@/components/admin/deposit-panel";
import { PIX_KEY_TYPE_LABEL, formatPixKey } from "@/lib/pix";
import { nowMs } from "@/lib/format";
import type { WhatsTemplate } from "@/lib/whatsapp";
import { WhatsAppActions } from "@/components/admin/whatsapp-actions";
import { PrivacyToggle } from "@/components/admin/privacy-toggle";
import { AnamneseSummary } from "@/components/admin/anamnese-view";
import type { AnamneseAnswers } from "@/lib/anamnese";
import { LoyaltyAppointmentBox } from "@/components/admin/loyalty-admin";
import { NoShowBadge } from "@/components/admin/no-show-badge";
import { GiftAppointmentBox } from "@/components/admin/gift-admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth";
import { getCouponOptions, getProfessionals } from "@/lib/admin-data";
import { centsToInput, formatDate, formatDuration, formatLongDate, formatMoney, formatTime, toLocalDateKey } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { Appointment, Service } from "@/lib/types";
import type { Templates } from "@/lib/templates";
import { STATUS_LABEL, type AppointmentStatus } from "@/lib/constants";

export const metadata: Metadata = { title: "Agendamento" };

export default async function AppointmentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ editar?: string }> }) {
  const { id } = await params;
  const { editar } = await searchParams;
  const ctx = await requireAdmin();
  const tz = ctx.business.timezone;
  const { data } = await ctx.supabase
    .from("appointments")
    .select("*, client:clients(id, full_name, phone, email, blocked_at, blocked_reason, permuta), professional:professionals(id, display_name)")
    .eq("id", id)
    .eq("business_id", ctx.business.id)
    .maybeSingle();
  if (!data) notFound();
  const a = data as Appointment & {
    client: { id: string; full_name: string; phone: string; email: string | null; blocked_at: string | null; blocked_reason: string | null; permuta: boolean };
    professional: { id: string; display_name: string } | null;
  };

  if (editar === "1") {
    const [{ data: services }, professionals, coupons] = await Promise.all([
      ctx.supabase.from("services").select("*").eq("business_id", ctx.business.id).neq("status", "archived").order("name"),
      getProfessionals(ctx),
      getCouponOptions(ctx, a.coupon_code),
    ]);
    return (
      <>
        <Link href={`/admin/agenda/${a.id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-gold-dark hover:underline">
          <ArrowLeft className="size-4" /> Voltar
        </Link>
        <h1 className="mb-6 text-3xl">Editar / reagendar</h1>
        <AppointmentForm
          services={(services ?? []) as Service[]}
          professionals={professionals}
          tz={tz}
          coupons={coupons}
          initial={{
            id: a.id,
            serviceId: a.service_id ?? "",
            extraServiceIds: (a.extras ?? []).map((e) => e.service_id).filter(Boolean),
            client: a.client,
            professionalId: a.professional_id,
            date: toLocalDateKey(a.starts_at, tz),
            time: formatTime(a.starts_at, tz),
            status: a.status,
            price: centsToInput(a.price_cents),
            notes: a.notes ?? "",
            couponCode: a.coupon_code ?? "",
            originalPrice: a.coupon_code ? centsToInput(a.original_price_cents ?? a.price_cents + (a.discount_cents ?? 0)) : undefined,
          }}
        />
      </>
    );
  }

  const { data: payments } = await ctx.supabase
    .from("payments")
    .select("id, method, amount_cents, discount_cents, paid_at, kind, fee_cents, card_channel, card_brand, installments, notes")
    .eq("appointment_id", a.id)
    .order("paid_at");
  // Ficha de anamnese deste agendamento (dados de saúde: só a equipe vê).
  const { data: anamnese } = await ctx.supabase.from("anamneses").select("id, answers, signed_at").eq("appointment_id", a.id).maybeSingle();
  // Fidelidade: presente usado neste agendamento ou disponível para a cliente.
  const { data: loyaltyRows } = await ctx.supabase.rpc("loyalty_status", { p_client_id: a.client_id });
  const loyalty = ((loyaltyRows ?? []) as { enabled: boolean; rewards_available: number; next_reward_expires_at: string | null; reward_service_name: string | null }[])[0];
  const appt = a as unknown as { loyalty_reward_id: string | null; loyalty_discount_cents: number };
  const [{ data: noShows }, { data: nsSettings }] = await Promise.all([
    ctx.supabase.rpc("client_no_show_count", { p_client_id: a.client_id }),
    ctx.supabase.from("booking_settings").select("no_show_limit").eq("business_id", ctx.business.id).maybeSingle(),
  ]);
  // Link de pagamento da InfinitePay ainda aberto: o sinal confirma sozinho se a cliente pagar por ele.
  const { data: openLinks } = await ctx.supabase.from("payment_links").select("id").eq("appointment_id", a.id).eq("status", "aberto").limit(1);
  const { data: feeRates } = await ctx.supabase
    .from("card_fee_rates")
    .select("channel, brand, method, installments, rate")
    .eq("business_id", ctx.business.id);
  const active = a.status === "pending" || a.status === "confirmed";
  const [{ data: ns }, { data: history }, { data: messages }, { data: ext }, { data: svcCare }, { data: bs }] = await Promise.all([
    ctx.supabase.from("notification_settings").select("templates").eq("business_id", ctx.business.id).maybeSingle(),
    ctx.supabase.rpc("appointment_history", { p_appointment_id: a.id }),
    ctx.supabase.from("message_logs").select("id, channel, template, status, created_at, error").eq("appointment_id", a.id).order("created_at"),
    ctx.supabase.from("appointment_external_events").select("synced_at").eq("appointment_id", a.id).maybeSingle(),
    a.service_id
      ? ctx.supabase.from("services").select("pre_care_text, post_care_text").eq("id", a.service_id).maybeSingle()
      : Promise.resolve({ data: null }),
    ctx.supabase.from("booking_settings").select("pix_key, pix_key_type, pix_holder_name, pix_bank").eq("business_id", ctx.business.id).maybeSingle(),
  ]);
  const pixText = bs?.pix_key
    ? `Chave (${PIX_KEY_TYPE_LABEL[bs.pix_key_type ?? ""] ?? "Pix"}): ${formatPixKey(bs.pix_key, bs.pix_key_type)}${bs.pix_holder_name ? `\nFavorecida: ${bs.pix_holder_name}` : ""}${bs.pix_bank ? `\nBanco: ${bs.pix_bank}` : ""}`
    : "";
  const waTemplates: WhatsTemplate[] = active
    ? ["personalizada", "confirmacao", "lembrete", "reagendamento"]
    : a.status === "cancelled"
      ? ["personalizada", "cancelamento"]
      : ["personalizada"];
  if (active && a.deposit_status === "aguardando") waTemplates.splice(1, 0, "sinal");
  if (active && svcCare?.pre_care_text) waTemplates.push("orientacoes_pre");
  if (a.status === "completed" && svcCare?.post_care_text) waTemplates.push("orientacoes_pos");

  return (
    <>
      <Link href={`/admin/agenda?data=${toLocalDateKey(a.starts_at, tz)}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-gold-dark hover:underline">
        <ArrowLeft className="size-4" /> Agenda
      </Link>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl text-ink">{a.service_name}</h1>
            <StatusBadge status={a.status} />
          </div>
          <p className="mt-1 text-[15px] text-muted first-letter:uppercase">
            {formatLongDate(a.starts_at, tz)} · {formatTime(a.starts_at, tz)}–{formatTime(a.ends_at, tz)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <PrivacyToggle />
        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/agenda/${a.id}?editar=1`}>
            <CalendarClock /> Editar / reagendar
          </Link>
        </Button>
        </div>
      </div>

      <div className="mb-6">
        <AppointmentStatusActions
          id={a.id}
          status={a.status}
          remainingCents={Math.max(
            0,
            a.price_cents -
              ((payments ?? []) as { kind: string; amount_cents: number; discount_cents: number }[]).reduce(
                (t, p) => t + (p.kind === "pagamento" ? p.amount_cents + p.discount_cents : -p.amount_cents),
                0,
              ),
          )}
        />
      </div>

      {a.client.blocked_at ? (
        <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" data-testid="agendamento-cliente-bloqueada">
          Atenção: esta cliente está bloqueada{a.client.blocked_reason ? ` (${a.client.blocked_reason})` : ""}.
        </div>
      ) : null}

      {(a as unknown as { needs_studio_confirmation?: boolean }).needs_studio_confirmation && a.status === "pending" ? (
        <div className="mb-5 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900" data-testid="night-badge">
          🌙 Agendado pelo site fora do horário para a manhã seguinte: <b>precisa da sua confirmação</b>. A cliente foi avisada de que o horário só vale depois que você confirmar.
        </div>
      ) : null}
      {typeof noShows === "number" && noShows > 0 ? (
        <div className="mb-5">
          <NoShowBadge clientId={a.client.id} count={noShows} limit={nsSettings?.no_show_limit ?? 0} canForgive={false} />
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-4">
            <Link href={`/admin/clientes/${a.client.id}`} className="flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-full bg-cream text-gold-dark">
                <UserRound className="size-5" />
              </span>
              <span>
                <span className="block font-medium text-ink" data-sensitive>
                  {a.client.full_name}
                </span>
                <span className="text-[13px] text-muted" data-sensitive>
                  {formatPhone(a.client.phone)}
                </span>
              </span>
            </Link>
            <dl className="grid grid-cols-2 gap-3 border-t border-line/70 pt-4 text-sm">
              <div>
                <dt className="text-muted">Referência</dt>
                <dd className="font-mono font-medium">{a.reference_code}</dd>
              </div>
              <div>
                <dt className="text-muted">Origem</dt>
                <dd className="inline-flex items-center gap-1.5">{a.source === "online" ? <><Globe className="size-3.5 text-gold" /> Site</> : "Painel"}</dd>
              </div>
              <div>
                <dt className="text-muted">Valor</dt>
                <dd className="font-medium" data-sensitive>
                  {formatMoney(a.price_cents)}
                </dd>
              </div>
              {a.coupon_code ? (
                <div>
                  <dt className="text-muted">Cupom</dt>
                  <dd className="font-mono font-medium text-emerald-800">
                    {a.coupon_code} <span className="font-sans text-[12px] text-muted">−{formatMoney(a.discount_cents)}</span>
                  </dd>
                </div>
              ) : null}
              {a.referral_discount_cents ? (
                <div data-testid="agendamento-desconto-indicacao">
                  <dt className="text-muted">Desconto por indicação</dt>
                  <dd className="font-medium text-emerald-800">
                    −{formatMoney(a.referral_discount_cents)}{" "}
                    <span className="text-[12px] font-normal text-muted">{a.referral_reward_id ? "(prêmio de quem indicou)" : "(amiga indicada)"}</span>
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted">Duração</dt>
                <dd>{formatDuration(a.duration_minutes)}</dd>
              </div>
              {a.extras?.length ? (
                <div className="col-span-2" data-testid="agendamento-extras">
                  <dt className="text-muted">
                    {a.extras.every((e) => e.kind === "servico") ? "Procedimentos adicionais" : "Serviços extras"}
                  </dt>
                  <dd>
                    {a.extras.map((e, i) => (
                      <span key={e.offer_id ?? `${e.service_id}-${i}`} className="block">
                        {e.name}: {formatMoney(e.price_cents)}
                        {e.kind === "servico" ? null : <span className="text-[12px] text-muted"> (oferta)</span>}
                        {e.original_price_cents > e.price_cents ? (
                          <span className="text-[12px] text-muted"> (de {formatMoney(e.original_price_cents)})</span>
                        ) : null}
                      </span>
                    ))}
                  </dd>
                </div>
              ) : null}
              {a.professional ? (
                <div>
                  <dt className="text-muted">Profissional</dt>
                  <dd>{a.professional.display_name}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted">Criado em</dt>
                <dd>{formatDate(a.created_at, tz)}</dd>
              </div>
            </dl>
            {a.client_message ? (
              <p className="flex gap-2 rounded-xl bg-ivory p-3 text-sm">
                <MessageSquareText className="mt-0.5 size-4 shrink-0 text-gold" /> <span><b className="font-medium">Mensagem da cliente:</b> <span data-sensitive>{a.client_message}</span></span>
              </p>
            ) : null}
            {a.notes ? (
              <p className="flex gap-2 rounded-xl bg-ivory p-3 text-sm">
                <NotebookPen className="mt-0.5 size-4 shrink-0 text-gold" /> <span data-sensitive>{a.notes}</span>
              </p>
            ) : null}
            {a.status === "cancelled" ? (
              <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
                Cancelado {a.cancelled_by === "cliente" ? "pela cliente" : "pelo studio"}
                {a.cancel_reason ? `: ${a.cancel_reason}` : "."}
              </p>
            ) : null}
            {a.reschedule_count > 0 ? <p className="text-[13px] text-muted">Reagendado {a.reschedule_count}×.</p> : null}
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardContent>
              <p className="mb-3 font-display text-lg">WhatsApp</p>
              <WhatsAppActions
                phone={a.client.phone}
                name={a.client.full_name}
                businessName={ctx.business.name}
                service={a.service_name}
                startsAt={a.starts_at}
                tz={tz}
                custom={(ns?.templates as Templates) ?? null}
                templates={waTemplates}
                extra={{ sinal: formatMoney(a.deposit_cents), pix: pixText, preCare: svcCare?.pre_care_text, postCare: svcCare?.post_care_text }}
              />
            </CardContent>
          </Card>
          {a.deposit_status !== "nao_exigido" ? (
            <Card className={a.deposit_status === "aguardando" ? "border-amber-300" : ""}>
              <CardContent>
                <DepositPanel
                  appointmentId={a.id}
                  amountCents={a.deposit_cents}
                  status={a.deposit_status}
                  dueAt={a.deposit_due_at}
                  paidAt={a.deposit_paid_at}
                  informedAt={a.deposit_informed_at ?? null}
                  full={Boolean(a.deposit_full)}
                  openLink={Boolean(openLinks?.length)}
                  appointmentStatus={a.status}
                  tz={tz}
                  overdue={Boolean(a.deposit_due_at && Date.parse(a.deposit_due_at) < nowMs())}
                />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardContent>
              <PaymentPanel
                appointmentId={a.id}
                priceCents={a.price_cents}
                payments={(payments ?? []) as PaymentRow[]}
                feeRates={((feeRates ?? []) as CardFeeRate[]).map((r) => ({ ...r, rate: Number(r.rate) }))}
                tz={tz}
                isOwner={ctx.role === "owner"}
              />
              <p className="mt-3 text-[12px] text-muted">Registro manual. Veja o Financeiro para relatórios.</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {loyalty?.reward_service_name && (appt.loyalty_reward_id || (loyalty.enabled && ["pending", "confirmed", "in_progress"].includes(a.status))) ? (
        <div className="mt-5">
          <LoyaltyAppointmentBox
            appointmentId={a.id}
            applied={Boolean(appt.loyalty_reward_id)}
            discountCents={appt.loyalty_discount_cents ?? 0}
            available={loyalty.rewards_available > 0}
            rewardName={loyalty.reward_service_name}
            expiresAt={loyalty.next_reward_expires_at}
            tz={tz}
          />
        </div>
      ) : null}
      <div className="mt-5">
        <GiftAppointmentBox
          appointmentId={a.id}
          discountCents={(a as unknown as { gift_card_discount_cents?: number }).gift_card_discount_cents ?? 0}
          canApply={["pending", "confirmed", "in_progress"].includes(a.status)}
        />
      </div>
      {anamnese ? (
        <Card className="mt-5">
          <CardContent>
            <AnamneseSummary id={anamnese.id} answers={anamnese.answers as AnamneseAnswers} signedAt={anamnese.signed_at} tz={tz} />
          </CardContent>
        </Card>
      ) : null}
      <Card className="mt-5">
        <CardContent>
          <p className="mb-3 font-display text-lg">Histórico</p>
          <ul className="space-y-2.5 text-[13px]">
            {((history ?? []) as { created_at: string; action: string; actor: string; details: { status?: { de: AppointmentStatus | null; para: AppointmentStatus }; inicio?: { de: string | null; para: string } } }[]).map((h, i) => {
              const st = h.details?.status;
              const ini = h.details?.inicio;
              const text =
                h.action === "insert"
                  ? `Criado (${STATUS_LABEL[st?.para ?? "pending"]})`
                  : st && st.de !== st.para
                    ? `${STATUS_LABEL[st.de ?? "pending"]} → ${STATUS_LABEL[st.para]}`
                    : ini && ini.de && ini.de !== ini.para
                      ? `Reagendado: ${formatDate(ini.de, tz)} ${formatTime(ini.de, tz)} → ${formatDate(ini.para, tz)} ${formatTime(ini.para, tz)}`
                      : "Alterado";
              return (
                <li key={i} className="flex gap-3">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-champagne" />
                  <span className="flex-1">
                    {text} <span className="text-muted">· {h.actor === "Painel" ? "painel" : "cliente/site"}</span>
                  </span>
                  <span className="text-muted">
                    {formatDate(h.created_at, tz)} {formatTime(h.created_at, tz)}
                  </span>
                </li>
              );
            })}
            {(messages ?? []).map((m) => (
              <li key={`m${m.id}`} className="flex gap-3">
                <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${m.status === "sent" ? "bg-emerald-500" : "bg-rose-400"}`} />
                <span className="flex-1">
                  {m.channel === "email" ? "E-mail" : "WhatsApp automático"} ({m.template}) — {m.status === "sent" ? "enviado" : m.status === "failed" ? `falhou: ${m.error ?? ""}` : "não enviado"}
                </span>
                <span className="text-muted">
                  {formatDate(m.created_at, tz)} {formatTime(m.created_at, tz)}
                </span>
              </li>
            ))}
            {ext ? (
              <li className="flex gap-3">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-sky-500" />
                <span className="flex-1">Sincronizado com o Google Agenda</span>
                <span className="text-muted">
                  {formatDate(ext.synced_at, tz)} {formatTime(ext.synced_at, tz)}
                </span>
              </li>
            ) : null}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}

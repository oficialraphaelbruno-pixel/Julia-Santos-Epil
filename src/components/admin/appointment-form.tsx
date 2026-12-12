"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Clock, Loader2, Plus, Search, TicketPercent, UserPlus, X } from "lucide-react";
import { adminSlotsAction, saveAppointmentAction } from "@/app/admin/actions/appointments";
import { searchClientsAction } from "@/app/admin/actions/clients";
import { ClientForm } from "@/components/admin/client-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { centsToInput, formatDuration, formatMoney, formatTime, parseMoneyToCents } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { STATUS_LABEL, type AppointmentStatus } from "@/lib/constants";
import type { CouponOption, Professional, Service } from "@/lib/types";
import { cn } from "@/lib/utils";
import { couponLabel as bonusLabel, couponValueFor } from "@/lib/coupon-bonus";

interface ClientLite {
  id: string;
  full_name: string;
  phone: string;
  permuta?: boolean;
}

export interface AppointmentFormValues {
  id?: string;
  serviceId: string;
  /** Procedimentos adicionais (além do principal). */
  extraServiceIds?: string[];
  client: ClientLite | null;
  professionalId: string;
  date: string;
  time: string;
  status: AppointmentStatus;
  price: string;
  notes: string;
  /** Cupom já aplicado (ao editar). */
  couponCode?: string;
  /** Valor sem o desconto do cupom já aplicado (ao editar). */
  originalPrice?: string;
}

function couponDiscount(c: CouponOption, baseCents: number, services: { is_combo: boolean }[] = []) {
  const value = couponValueFor(c, services);
  const d = c.discount_type === "percent" ? Math.round((baseCents * value) / 100) : value;
  return Math.max(0, Math.min(d, baseCents));
}

function couponLabel(c: CouponOption) {
  return `${c.code} — ${bonusLabel(c)}${c.description ? ` · ${c.description}` : ""}`;
}

export function AppointmentForm({
  initial,
  services,
  professionals,
  tz,
  coupons = [],
}: {
  initial: AppointmentFormValues;
  services: Service[];
  professionals: Professional[];
  tz: string;
  coupons?: CouponOption[];
}) {
  const router = useRouter();
  const [v, setV] = useState<AppointmentFormValues>(initial);
  const extraIds = v.extraServiceIds ?? [];
  const extraServices = extraIds.map((id) => services.find((s) => s.id === id)).filter((s): s is Service => !!s);
  const [allowOutside, setAllowOutside] = useState(false);
  const [slots, setSlots] = useState<string[]>([]);
  const slotsKey = `${v.serviceId}|${v.date}|${extraIds.join(",")}`;
  const [loadedSlotsKey, setLoadedSlotsKey] = useState<string | null>(null);
  const loadingSlots = loadedSlotsKey !== slotsKey;
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClientLite[]>([]);
  const [newClient, setNewClient] = useState(false);
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const service = services.find((s) => s.id === v.serviceId);
  const totalMinutes = (service?.duration_minutes ?? 0) + extraServices.reduce((t, s) => t + s.duration_minutes, 0);
  const extrasPrice = extraServices.reduce((t, s) => t + s.price_cents, 0);

  /** Inclui/tira um procedimento adicional e ajusta o valor pela diferença (mantém descontos já dados). */
  function changeExtras(next: string[], deltaCents: number) {
    setV((cur) => {
      const now = parseMoneyToCents(cur.price);
      return { ...cur, extraServiceIds: next, price: now === null ? cur.price : centsToInput(Math.max(0, now + deltaCents)) };
    });
  }
  const initialCoupon = initial.couponCode ?? "";
  const [couponCode, setCouponCode] = useState(initialCoupon);
  const coupon = coupons.find((c) => c.code === couponCode);
  const couponIsNew = !!couponCode && couponCode !== initialCoupon;
  const baseCents = parseMoneyToCents(v.price) ?? service?.price_cents ?? 0;
  const couponFitsService = (c: CouponOption) => !c.service_ids?.length || !v.serviceId || c.service_ids.includes(v.serviceId);

  function chooseCoupon(code: string) {
    setCouponCode(code);
    setErrors((e) => ({ ...e, couponCode: "" }));
    // Ao trocar/remover um cupom já aplicado, volta ao valor sem desconto.
    if (initialCoupon && code !== initialCoupon && initial.originalPrice) {
      setV((cur) => ({ ...cur, price: initial.originalPrice! }));
    }
  }

  useEffect(() => {
    if (!v.serviceId || !v.date) return;
    let alive = true;
    const ids = (v.extraServiceIds ?? []).join(",");
    const key = `${v.serviceId}|${v.date}|${ids}`;
    adminSlotsAction(v.serviceId, v.date, v.id, v.extraServiceIds ?? [])
      .then((s) => alive && setSlots(s))
      .finally(() => alive && setLoadedSlotsKey(key));
    return () => {
      alive = false;
    };
  }, [v.serviceId, v.date, v.id, v.extraServiceIds]);

  useEffect(() => {
    if (v.client) return;
    const t = setTimeout(() => {
      searchClientsAction(q).then(setResults);
    }, 250);
    return () => clearTimeout(t);
  }, [q, v.client]);

  function submit() {
    setErrors({});
    if (!v.client) return setErrors({ clientId: "Escolha ou cadastre a cliente" });
    if (!v.serviceId) return setErrors({ serviceId: "Escolha o serviço" });
    if (!v.time) return setErrors({ time: "Escolha o horário" });
    start(async () => {
      const res = await saveAppointmentAction({
        id: v.id ?? null,
        serviceId: v.serviceId,
        clientId: v.client!.id,
        professionalId: v.professionalId,
        date: v.date,
        time: v.time,
        status: v.status,
        price: v.price,
        notes: v.notes,
        allowOutsideHours: allowOutside,
        couponCode,
        extraServiceIds: extraIds.filter((x) => x !== v.serviceId),
      });
      if (res.ok && res.data) {
        toast.success(res.message ?? "Salvo!");
        router.push(`/admin/agenda/${res.data.id}`);
        router.refresh();
      } else if (!res.ok) {
        toast.error(res.error);
        setErrors(res.fieldErrors ?? {});
        adminSlotsAction(v.serviceId, v.date, v.id, extraIds).then(setSlots);
      }
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="card-premium space-y-5 p-5 sm:p-6">
        {/* Cliente */}
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink/80">Cliente *</p>
          {v.client ? (
            <div className="flex items-center justify-between rounded-xl border border-champagne/60 bg-ivory px-4 py-3">
              <div>
                <p className="font-medium text-ink">
                  {v.client.full_name}
                  {v.client.permuta ? (
                    <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800" data-testid="badge-permuta">
                      ⭐ Parceiro VIP
                    </span>
                  ) : null}
                </p>
                <p className="text-[13px] text-muted">{formatPhone(v.client.phone)}</p>
              </div>
              <button type="button" className="rounded-full p-1.5 text-muted hover:bg-white" onClick={() => setV({ ...v, client: null })} aria-label="Trocar cliente">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome ou WhatsApp" className="pl-11" aria-label="Buscar cliente" />
                </div>
                <Button type="button" variant="outline" className="h-11" onClick={() => setNewClient(true)}>
                  <UserPlus /> Nova
                </Button>
              </div>
              <ul className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line">
                {results.length === 0 ? <li className="px-4 py-3 text-sm text-muted">Nenhuma cliente encontrada.</li> : null}
                {results.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-ivory"
                      onClick={() => setV({ ...v, client: c })}
                    >
                      <span className="font-medium">
                        {c.full_name}
                        {c.permuta ? <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">⭐ Parceiro VIP</span> : null}
                        {"blocked_at" in c && c.blocked_at ? (
                          <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">Bloqueada</span>
                        ) : null}
                      </span>
                      <span className="text-muted">{formatPhone(c.phone)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {errors.clientId ? <p className="mt-1.5 text-[13px] text-rose-600">{errors.clientId}</p> : null}
        </div>

        {/* Serviço */}
        <Field label="Serviço *" htmlFor="ap-service" error={errors.serviceId}>
          <Select
            id="ap-service"
            value={v.serviceId}
            onChange={(e) => {
              const s = services.find((x) => x.id === e.target.value);
              setV({
                ...v,
                serviceId: e.target.value,
                extraServiceIds: extraIds.filter((x) => x !== e.target.value),
                price: s ? centsToInput(s.price_cents + extraServices.filter((x) => x.id !== e.target.value).reduce((t, x) => t + x.price_cents, 0)) : v.price,
                time: v.id ? v.time : "",
              });
            }}
          >
            <option value="">Selecione…</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} — {formatMoney(s.price_cents)} · {formatDuration(s.duration_minutes)}
                {s.status !== "active" ? " (inativo)" : ""}
              </option>
            ))}
          </Select>
        </Field>

        {/* Procedimentos adicionais */}
        {v.serviceId ? (
          <div className="rounded-2xl border border-line p-4" data-testid="ap-extras">
            <p className="text-[13px] font-medium text-ink/80">Procedimentos adicionais</p>
            <p className="mb-3 text-[12.5px] text-muted">Inclua outros procedimentos no mesmo atendimento. O valor e o tempo na agenda são ajustados.</p>
            {extraServices.length ? (
              <ul className="mb-3 divide-y divide-line/70 rounded-xl border border-line/70">
                {extraServices.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm" data-testid="ap-extra-item">
                    <span className="min-w-0">
                      <span className="font-medium text-ink">{s.name}</span>
                      <span className="block text-[12.5px] text-muted">
                        {formatMoney(s.price_cents)} · {formatDuration(s.duration_minutes)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="rounded-full p-1.5 text-muted hover:bg-rose-50 hover:text-rose-700"
                      aria-label={`Tirar ${s.name}`}
                      onClick={() => changeExtras(extraIds.filter((x) => x !== s.id), -s.price_cents)}
                    >
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex items-center gap-2">
              <Plus className="size-4 shrink-0 text-gold" />
              <Select
                aria-label="Incluir procedimento"
                data-testid="ap-extra-add"
                value=""
                onChange={(e) => {
                  const s = services.find((x) => x.id === e.target.value);
                  if (s) changeExtras([...extraIds, s.id], s.price_cents);
                }}
              >
                <option value="">Incluir procedimento…</option>
                {services
                  .filter((s) => s.id !== v.serviceId && !extraIds.includes(s.id) && s.status === "active")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {formatMoney(s.price_cents)} · {formatDuration(s.duration_minutes)}
                    </option>
                  ))}
              </Select>
            </div>
            {extraServices.length ? (
              <p className="mt-3 flex items-center gap-1.5 text-[13px] text-ink/80" data-testid="ap-extras-total">
                <Clock className="size-3.5 text-gold" /> Tempo total: <b>{formatDuration(totalMinutes)}</b> · Soma dos procedimentos:{" "}
                <b>{formatMoney((service?.price_cents ?? 0) + extrasPrice)}</b>
              </p>
            ) : null}
          </div>
        ) : null}

        {professionals.length > 1 ? (
          <Field label="Profissional" htmlFor="ap-prof">
            <Select id="ap-prof" value={v.professionalId} onChange={(e) => setV({ ...v, professionalId: e.target.value })}>
              <option value="">Responsável pelo serviço</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <div className="grid grid-cols-2 gap-4">
          <Field label="Data *" htmlFor="ap-date">
            <Input id="ap-date" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value, time: "" })} />
          </Field>
          <Field label="Horário *" htmlFor="ap-time" error={errors.time}>
            <Input id="ap-time" type="time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} />
          </Field>
        </div>

        {v.serviceId && v.date ? (
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink/80">Horários livres neste dia</p>
            {loadingSlots ? (
              <p className="flex items-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" /> Consultando…
              </p>
            ) : slots.length === 0 ? (
              <p className="text-sm text-muted">Nenhum horário livre pelas regras de funcionamento. Use “encaixe” se necessário.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {slots.map((s) => {
                  const t = formatTime(s, tz);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setV({ ...v, time: t })}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-sm tabular-nums transition",
                        v.time === t ? "border-gold bg-gold text-white" : "border-line bg-white hover:border-champagne",
                      )}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        <label className="flex items-start gap-3 rounded-2xl bg-ivory p-3 text-sm text-ink/80">
          <input type="checkbox" className="mt-0.5 size-4 accent-[#b68d40]" checked={allowOutside} onChange={(e) => setAllowOutside(e.target.checked)} />
          <span>
            <span className="font-medium text-ink">Encaixe</span> — permitir fora do expediente, almoço ou bloqueios. Nunca permite sobrepor outro atendimento.
          </span>
        </label>
      </div>

      <div className="card-premium h-fit space-y-5 p-5 sm:p-6">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Situação" htmlFor="ap-status">
            <Select id="ap-status" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as AppointmentStatus })}>
              {(Object.keys(STATUS_LABEL) as AppointmentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Valor (R$)" htmlFor="ap-price" error={errors.price}>
            <Input id="ap-price" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} />
          </Field>
        </div>
        {coupons.length || initialCoupon ? (
          <div className="space-y-2" data-testid="admin-coupon">
            <Field
              label="Cupom de desconto"
              htmlFor="ap-coupon"
              error={errors.couponCode || undefined}
              hint={
                v.client?.permuta
                  ? "Parceiro VIP: o cupom pode ser usado quantas vezes for preciso. Validade, procedimentos e limite total de usos continuam valendo."
                  : "O desconto é aplicado sobre o valor acima. As regras do cupom (validade, limite de usos, uma vez por cliente) são conferidas ao salvar."
              }
            >
              <Select id="ap-coupon" value={couponCode} onChange={(e) => chooseCoupon(e.target.value)}>
                <option value="">Sem cupom</option>
                {coupons.map((c) => {
                  const fits = couponFitsService(c);
                  return (
                    <option key={c.code} value={c.code} disabled={!fits && c.code !== initialCoupon}>
                      {couponLabel(c)}
                      {!fits ? " (não vale para este procedimento)" : ""}
                      {!c.active ? " (inativo)" : ""}
                    </option>
                  );
                })}
              </Select>
            </Field>
            {coupon && couponIsNew ? (
              <div className="flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900" data-testid="admin-coupon-preview">
                <TicketPercent className="mt-0.5 size-4 shrink-0" />
                <span>
                  {formatMoney(baseCents)} − {formatMoney(couponDiscount(coupon, baseCents, [service, ...extraServices].filter((x): x is Service => !!x)))} ({coupon.code}) ={" "}
                  <strong>{formatMoney(baseCents - couponDiscount(coupon, baseCents, [service, ...extraServices].filter((x): x is Service => !!x)))}</strong>
                </span>
              </div>
            ) : null}
            {couponCode && !couponIsNew ? (
              <p className="flex items-center gap-2 text-[13px] text-muted">
                <TicketPercent className="size-4 text-gold" /> Cupom {couponCode} já aplicado neste agendamento.
              </p>
            ) : null}
          </div>
        ) : null}
        <Field label="Observação interna" htmlFor="ap-notes" hint="Visível somente para a equipe.">
          <Textarea id="ap-notes" rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
        </Field>
        {service ? (
          <div className="rounded-2xl bg-ivory p-4 text-sm">
            <p className="font-medium">{[service.name, ...extraServices.map((x) => x.name)].join(" + ")}</p>
            <p className="text-muted">
              {formatDuration(totalMinutes)}
              {service.prep_minutes ? ` · ${service.prep_minutes} min de preparação` : ""}
              {service.buffer_after_minutes ? ` · ${service.buffer_after_minutes} min após` : ""}
            </p>
          </div>
        ) : null}
        <Button className="w-full" size="lg" disabled={pending} onClick={submit}>
          {pending ? <Loader2 className="animate-spin" /> : null} {v.id ? "Salvar alterações" : "Criar agendamento"}
        </Button>
      </div>

      <Dialog open={newClient} onOpenChange={setNewClient}>
        <DialogContent title="Nova cliente">
          <ClientForm
            compact
            onCancel={() => setNewClient(false)}
            onSaved={(c) => {
              setV((cur) => ({ ...cur, client: c }));
              setNewClient(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

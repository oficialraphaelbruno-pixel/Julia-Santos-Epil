"use client";

import { pixelTrack } from "@/lib/pixel";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  CalendarDays,
  Gift,
  CalendarPlus,
  Check,
  Clock,
  Download,
  Link2,
  Loader2,
  Sparkles,
  TicketPercent,
  UserRound,
} from "lucide-react";
import { BookingCalendar } from "@/components/booking/booking-calendar";
import { SlotPicker } from "@/components/booking/slot-picker";
import { BrandLogo } from "@/components/site/brand-logo";
import { DepositCard } from "@/components/booking/deposit-card";
import { WhatsAppIcon } from "@/components/site/icons";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { CopyButton } from "@/components/ui/copy-button";
import {
  createBookingAction,
  getAvailableDaysAction,
  getAvailableSlotsAction,
  lastAnamneseAction,
  loyaltyPreviewAction,
  noShowCheckAction,
  type LoyaltyPreview,
  previewCouponAction,
  previewReferralAction,
  type ReferralPreview,
  type BookingCreated,
  type CouponPreview,
  type Slot,
} from "@/app/agendar/actions";
import { clientDetailsSchema, type ClientDetailsInput } from "@/lib/schemas";
import { formatDuration, formatLongDate, formatMoney, formatTime, formatDate } from "@/lib/format";
import { googleCalendarTemplateLink } from "@/lib/ics";
import { eventLocation } from "@/lib/address";
import { whatsappLink } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { looksMaleName, womenOnlyParagraph } from "@/lib/women-only";
import { AnamneseForm, emptyAnamnese, type AnamneseState } from "@/components/booking/anamnese-form";
import { LoyaltyBanner } from "@/components/booking/loyalty-banner";
import { WaitlistBox } from "@/components/booking/waitlist-box";
import { GiftCodeBox, type GiftApplied } from "@/components/booking/gift-code-box";
import { needsNightConfirmation } from "@/lib/night-booking";
import { anamneseSubmissionSchema, blockingAnswers } from "@/lib/anamnese";
import type { PublicBusiness, PublicOffer, PublicService, PublicSettings, ReferralInfo } from "@/lib/public-data";
import type { Category } from "@/lib/types";

const STEPS = ["Procedimento", "Data", "Horário", "Seus dados", "Revisão"];

interface Props {
  business: PublicBusiness;
  services: PublicService[];
  categories: Category[];
  settings: PublicSettings;
  professionalName: string | null;
  todayKey: string;
  maxKey: string;
  initialServiceId?: string;
  /** Dia e horário escolhidos na assistente (?data=AAAA-MM-DD&hora=HH:MM). */
  initialDate?: string;
  initialTime?: string;
  siteUrl: string;
  /** Cupom recebido por link de divulgação (?cupom=). */
  linkCoupon?: { code: string; label: string; serviceNames: string[] | null } | null;
  linkCouponUnavailable?: boolean;
  /** Ofertas (order bump) configuradas no painel. */
  offers?: PublicOffer[];
  /** Vale-presente recebido por link (?vale=VP-XXXX-XXXX). */
  giftCode?: string | null;
  /** Indicação recebida por link (?indicacao=CODIGO). */
  referral?: ReferralInfo | null;
  referralUnavailable?: boolean;
}

export function BookingWizard(props: Props) {
  const { business, services, categories, settings, professionalName, todayKey, maxKey, siteUrl } = props;
  const tz = business.timezone;
  const initial = services.find((s) => s.id === props.initialServiceId);

  const [step, setStep] = useState(initial ? 1 : 0);
  // Um ou mais procedimentos, na ordem em que foram escolhidos (o 1º é o principal).
  const [selected, setSelected] = useState<PublicService[]>(initial ? [initial] : []);
  const service = selected[0] ?? null;
  const serviceIds = useMemo(() => selected.map((s) => s.id), [selected]);
  const multi = selected.length > 1;
  const listPrice = selected.reduce((t, s) => t + s.price_cents, 0);
  const servicesMinutes = selected.reduce((t, s) => t + s.duration_minutes, 0);
  const [day, setDay] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<BookingCreated | null>(null);
  const [pending, startTransition] = useTransition();
  const [termsOk, setTermsOk] = useState(false);
  // Atendimento exclusivo para mulheres (regra lida dos Termos de Uso do painel).
  const womenOnly = useMemo(() => womenOnlyParagraph(business.terms_of_use), [business.terms_of_use]);
  const [womenOnlyOpen, setWomenOnlyOpen] = useState(false);
  // Ficha de anamnese (quando exigida no painel).
  const anamneseRequired = Boolean(settings.require_anamnese);
  const [anamnese, setAnamnese] = useState<AnamneseState>(() => emptyAnamnese());
  const [anamneseErrors, setAnamneseErrors] = useState<Record<string, string>>({});
  const [anamnesePrefilledAt, setAnamnesePrefilledAt] = useState<string | null>(null);
  const anamneseTouched = useRef(false);
  const anamneseLookup = useRef("");

  /** Cliente que volta: traz as respostas da última ficha para conferir/atualizar. */
  async function loadLastAnamnese() {
    if (!anamneseRequired || anamneseTouched.current) return;
    const phone = form.getValues("phone");
    const email = form.getValues("email") ?? "";
    const key = `${phone}|${email}`;
    if (!phone || !email || anamneseLookup.current === key) return;
    anamneseLookup.current = key;
    const last = await lastAnamneseAction(business.slug, phone, email);
    if (!last || anamneseTouched.current) return;
    setAnamnese((cur) => ({ ...cur, answers: { ...last.answers, regioes: cur.answers.regioes || last.answers.regioes || "" } as unknown as AnamneseState["answers"] }));
    setAnamnesePrefilledAt(last.date);
  }
  /** Cartão fidelidade da cliente (WhatsApp + e-mail do cadastro). */
  async function loadLoyalty() {
    const phone = form.getValues("phone");
    const email = form.getValues("email") ?? "";
    const key = `${phone}|${email}`;
    if (!phone || !email || loyaltyLookup.current === key) return;
    loyaltyLookup.current = key;
    const [lp, ns] = await Promise.all([loyaltyPreviewAction(business.slug, phone, email), noShowCheckAction(business.slug, phone, email)]);
    setLoyalty(lp);
    setNoShowFull(ns);
  }
  /** Inclui o procedimento do presente e volta para escolher o horário (o tempo do atendimento muda). */
  function includeLoyaltyReward() {
    const reward = loyalty ? services.find((s) => s.id === loyalty.rewardServiceId) : null;
    if (!reward || selected.some((s) => s.id === reward.id)) return;
    toggleService(reward);
    setStep(1);
    setNotice(`Incluímos a ${reward.name} de presente 🎁. Como o atendimento ficou mais longo, escolha de novo o dia e o horário.`);
  }
  const [privacyOk, setPrivacyOk] = useState(false);
  const depositRequired = Boolean(settings.deposit_enabled);
  const linkCoupon = props.linkCoupon ?? null;
  const [couponInput, setCouponInput] = useState(linkCoupon?.code ?? "");
  // Aplica o cupom do link uma única vez, ao chegar na revisão.
  const [linkCouponPending, setLinkCouponPending] = useState(Boolean(linkCoupon));
  const [coupon, setCoupon] = useState<CouponPreview | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [offerIds, setOfferIds] = useState<string[]>([]);
  // Ofertas especiais só aparecem quando há um único procedimento escolhido.
  const serviceOffers = useMemo(
    () => (multi ? [] : (props.offers ?? []).filter((o) => o.serviceId === service?.id)),
    [props.offers, service?.id, multi],
  );
  const chosenOffers = serviceOffers.filter((o) => offerIds.includes(o.id));
  const extrasPrice = chosenOffers.reduce((t, o) => t + o.priceCents, 0);
  const [refPreview, setRefPreview] = useState<ReferralPreview | null>(null);
  // Desconto de indicação não acumula com cupom
  const referralDiscount = !coupon && refPreview ? refPreview.discountCents : 0;
  // Fidelidade: presente disponível + procedimento do presente escolhido (não junta com cupom).
  const [loyalty, setLoyalty] = useState<LoyaltyPreview | null>(null);
  const loyaltyLookup = useRef("");
  const loyaltyQualifies = Boolean(loyalty?.rewardAvailable && selected.some((s) => loyalty.qualifyingServiceIds.includes(s.id)));
  const loyaltyDiscount =
    !coupon && loyalty && loyaltyQualifies ? Math.min(loyalty.rewardValueCents, Math.max(0, listPrice + extrasPrice - referralDiscount)) : 0;
  const priceBeforeGift = (coupon ? coupon.finalCents : listPrice) + extrasPrice - referralDiscount - loyaltyDiscount;
  // Vale-presente: desconta o saldo (junta com cupom, indicação e fidelidade).
  const [gift, setGift] = useState<GiftApplied | null>(null);
  const giftDiscount = gift ? Math.min(gift.balanceCents, Math.max(0, priceBeforeGift)) : 0;
  const finalPrice = priceBeforeGift - giftDiscount;
  // Pagar o procedimento completo (quando liberado no painel) ou só o sinal.
  const allowFull = Boolean(settings.allow_full_payment) && Boolean(settings.deposit_enabled);
  const [payFull, setPayFull] = useState(false);
  const signalPreview = Math.round((finalPrice * settings.deposit_percent) / 100);
  // Controle de faltas: cliente com faltas paga o valor completo no agendamento online.
  const [noShowFull, setNoShowFull] = useState(false);
  // Agendamento fora do horário (à noite para a manhã seguinte): aguarda a confirmação do studio.
  const [nightNeeded, setNightNeeded] = useState(false);
  const depositPreview = (allowFull && payFull) || (noShowFull && depositRequired) ? finalPrice : signalPreview;

  const form = useForm<ClientDetailsInput>({
    resolver: zodResolver(clientDetailsSchema),
    defaultValues: { fullName: "", phone: "", email: "", message: "", marketing: false, website: "" },
    mode: "onTouched",
  });

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step, result]);

  const loadDays = useCallback(
    (from: string, to: string) => (serviceIds.length ? getAvailableDaysAction(business.slug, serviceIds, from, to, offerIds) : Promise.resolve([])),
    [business.slug, serviceIds, offerIds],
  );

  const loadSlots = useCallback(
    async (d: string) => {
      if (!serviceIds.length) return;
      setSlotsLoading(true);
      try {
        setSlots(await getAvailableSlotsAction(business.slug, serviceIds, d, offerIds));
      } finally {
        setSlotsLoading(false);
      }
    },
    [business.slug, serviceIds, offerIds],
  );

  // Horário escolhido na assistente: abre direto na etapa de dados, se o horário ainda estiver livre.
  const preselectDone = useRef(false);
  useEffect(() => {
    if (preselectDone.current || !initial || !props.initialDate || props.initialDate > maxKey) return;
    preselectDone.current = true;
    const d = props.initialDate;
    setDay(d);
    setStep(2);
    setSlotsLoading(true);
    void getAvailableSlotsAction(business.slug, initial.id, d, [])
      .then((list) => {
        setSlots(list);
        const match = props.initialTime ? list.find((s) => formatTime(s.start, tz) === props.initialTime) : undefined;
        if (match) {
          setSlot(match);
          setStep(3);
        } else if (props.initialTime) {
          setNotice("Esse horário acabou de ser reservado. Escolha outro horário livre abaixo.");
        }
      })
      .finally(() => setSlotsLoading(false));
  }, [initial, props.initialDate, props.initialTime, maxKey, business.slug, tz]);

  const servicesByCategory = useMemo(() => {
    const groups = categories
      .map((c) => ({ name: c.name, items: services.filter((s) => s.category_id === c.id) }))
      .filter((g) => g.items.length);
    const rest = services.filter((s) => !s.category_id || !categories.some((c) => c.id === s.category_id));
    if (rest.length) groups.push({ name: groups.length ? "Outros procedimentos" : "", items: rest });
    return groups;
  }, [services, categories]);

  function toggleService(s: PublicService) {
    setSelected((list) => {
      if (list.some((x) => x.id === s.id)) return list.filter((x) => x.id !== s.id);
      if (list.length >= 5) return list;
      return [...list, s];
    });
    setOfferIds([]);
    setDay(null);
    setSlot(null);
    setSlots([]);
    setCoupon(null);
    setRefPreview(null);
    setNotice(null);
  }

  function submit() {
    if (!service || !slot) return;
    setNotice(null);
    startTransition(async () => {
      const res = await createBookingAction({
        slug: business.slug,
        serviceId: service.id,
        moreServiceIds: serviceIds.slice(1),
        startsAt: slot.start,
        client: { ...form.getValues(), privacy: privacyOk, terms: termsOk },
        couponCode: coupon?.code,
        offerIds,
        referralCode: props.referral?.code ?? null,
        payFull: allowFull && payFull,
        giftCode: gift?.code ?? null,
        anamnese: anamneseRequired
          ? { answers: { ...anamnese.answers, regioes: anamnese.answers.regioes || selectedNames }, accepted: anamnese.accepted, signedName: anamnese.signedName }
          : undefined,
      });
      if (res.ok && res.data) {
        setResult(res.data);
        pixelTrack("Schedule");
        return;
      }
      if (!res.ok) {
        if (res.fieldErrors?._code === "ANAMNESE" || res.fieldErrors?._code === "ANAMNESE_BLOQUEIO") {
          setNotice(res.error);
          setStep(3);
          return;
        }
        if (res.fieldErrors?._code === "SO_MULHERES") {
          if (womenOnly) setWomenOnlyOpen(true);
          else setNotice(res.error);
          return;
        }
        if (res.fieldErrors?._code === "CUPOM") {
          setCoupon(null);
          setCouponError(res.error);
          setNotice(`${res.error} Remova ou troque o cupom para continuar.`);
          return;
        }
        if (res.fieldErrors?._code === "HORARIO_INDISPONIVEL") {
          setNotice("Que pena! Esse horário acabou de ser reservado. Veja abaixo outros horários disponíveis nesse dia.");
          setSlot(null);
          setStep(2);
          if (day) await loadSlots(day);
          return;
        }
        if (res.fieldErrors) {
          for (const [k, v] of Object.entries(res.fieldErrors)) {
            if (k !== "_code") form.setError(k as keyof ClientDetailsInput, { message: v });
          }
          if (Object.keys(res.fieldErrors).some((k) => k !== "_code")) setStep(3);
        }
        setNotice(res.error);
      }
    });
  }

  // ======================= CONFIRMAÇÃO =======================
  const selectedNames = selected.map((s) => s.name).join(" + ");
  if (result && service && slot) {
    const manageUrl = `${siteUrl}/agendamento/${result.token}`;
    const event = {
      uid: result.reference,
      title: `${selectedNames} — ${business.name}`,
      description: `Referência: ${result.reference}\nGerenciar: ${manageUrl}`,
      location: eventLocation(business.name, business),
      startsAt: slot.start,
      endsAt: slot.end,
    };
    const waMsg = `Olá! Acabei de agendar pelo site ✨\nReferência: ${result.reference}\nProcedimento: ${selectedNames}\nData: ${formatDate(slot.start, tz)} às ${formatTime(slot.start, tz)}`;
    return (
      <div className="animate-fade-up mx-auto max-w-xl text-center">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-[linear-gradient(135deg,#c9a35f,#92702e)] text-white shadow-lift">
          <Check className="size-9" strokeWidth={2.4} />
        </div>
        <h1 className="mt-7 text-3xl text-ink sm:text-4xl">Agendamento realizado com sucesso! ✨</h1>
        <p className="mt-3 text-muted">
          {result.deposit
            ? result.deposit.full
              ? "Seu horário está reservado. Para confirmá-lo, faça o pagamento abaixo."
              : "Seu horário está reservado. Para confirmá-lo, faça o Pix do sinal abaixo."
            : result.status === "confirmed"
              ? "Seu horário está confirmado. Esperamos por você!"
              : "Seu pedido foi registrado e aguarda a confirmação do studio. Você será avisada pelo WhatsApp."}
        </p>

        {result.needsStudioConfirmation ? (
          <p className="mt-5 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-left text-[14px] text-indigo-900" data-testid="night-booked">
            🌙 Seu horário está reservado e <b>aguarda a confirmação do studio</b>, porque foi agendado fora do horário de atendimento para a manhã seguinte. Você
            recebe a confirmação por e-mail.
          </p>
        ) : null}
        <div className="mt-8 rounded-3xl border border-line bg-white p-6 text-left shadow-soft">
          <div className="flex items-center justify-between border-b border-line/70 pb-4">
            <span className="text-xs uppercase tracking-[0.2em] text-muted">Número de referência</span>
            <span className="font-mono text-lg font-semibold tracking-wider text-gold-dark" data-testid="booking-reference">
              {result.reference}
            </span>
          </div>
          <Summary
            services={selected}
            slot={slot}
            tz={tz}
            professionalName={professionalName}
            coupon={coupon}
            extras={chosenOffers}
            referralDiscount={result.referralDiscountCents}
            referralLabel="Desconto por indicação"
            loyaltyDiscount={result.loyaltyDiscountCents}
            loyaltyName={result.loyaltyRewardName}
            giftDiscount={result.giftDiscountCents}
          />
        </div>

        {result.deposit ? (
          <div className="mt-6">
            <DepositCard deposit={result.deposit} tz={tz} reference={result.reference} whatsapp={business.whatsapp_phone} informToken={result.token} />
          </div>
        ) : null}

        <div className="mt-6 rounded-3xl border border-champagne/40 bg-ivory p-5 text-left">
          <p className="flex items-center gap-2 text-sm font-medium text-ink">
            <Link2 className="size-4 text-gold" /> Seu link para gerenciar o agendamento
          </p>
          <p className="mt-1 text-[13px] text-muted">Guarde este link: por ele você pode consultar, cancelar ou reagendar conforme as regras do studio.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button asChild variant="outline" size="sm" className="flex-1">
              <Link href={`/agendamento/${result.token}`} data-testid="manage-link">
                Abrir meu agendamento
              </Link>
            </Button>
            <CopyButton value={manageUrl} variant="soft" size="sm" className="flex-1" label="Copiar link" />
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Button asChild variant="outline">
            <a href={googleCalendarTemplateLink(event)} target="_blank" rel="noopener noreferrer">
              <CalendarPlus /> Google Agenda
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={`/api/agendamento/${result.token}/ics`}>
              <Download /> Apple / Outlook (.ics)
            </a>
          </Button>
        </div>
        {business.whatsapp_phone ? (
          <Button asChild variant="whatsapp" className="mt-3 w-full">
            <a href={whatsappLink(business.whatsapp_phone, waMsg)} target="_blank" rel="noopener noreferrer">
              <WhatsAppIcon /> Falar com o studio pelo WhatsApp
            </a>
          </Button>
        ) : null}
        {result.referral ? (
          <div className="mt-6 rounded-3xl border-2 border-dashed border-champagne bg-white p-6 text-left shadow-soft" data-testid="referral-card">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-gold-dark">
              <Gift className="size-4" /> Indique uma amiga
            </p>
            <p className="mt-2 text-[15px] text-ink">
              Quando uma amiga agendar pelo seu link e comparecer, você ganha <b>{result.referral.rewardLabel}</b> no seu próximo agendamento.
            </p>
            <p className="mt-3 break-all rounded-xl bg-ivory p-3 font-mono text-[12.5px] text-gold-deep" data-testid="referral-link">
              {result.referral.link}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <CopyButton value={result.referral.link} label="Copiar meu link" variant="outline" />
              <Button asChild variant="whatsapp">
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`Amiga, agenda com a ${business.name}! Usa o meu link: ${result.referral.link} ✨`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppIcon /> Enviar no WhatsApp
                </a>
              </Button>
            </div>
          </div>
        ) : null}
        <Link href="/" className="mt-8 inline-block text-sm text-gold-dark underline-offset-4 hover:underline">
          Voltar ao site
        </Link>
      </div>
    );
  }

  // ======================= ETAPAS =======================
  return (
    <div className="mx-auto max-w-2xl">
      <Progress step={step} />

      {linkCoupon && !coupon ? (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-champagne/70 bg-white px-4 py-3 text-sm text-ink/80 shadow-soft" data-testid="link-coupon-banner">
          <TicketPercent className="mt-0.5 size-5 shrink-0 text-gold" />
          <p>
            Cupom <b className="font-mono text-gold-deep">{linkCoupon.code}</b> ativado: {linkCoupon.label}
            {linkCoupon.serviceNames?.length ? ` em ${linkCoupon.serviceNames.join(", ")}` : ""}. O desconto aparece na revisão do agendamento.
          </p>
        </div>
      ) : null}
      {props.referral ? (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-champagne/70 bg-white px-4 py-3 text-sm text-ink/80 shadow-soft" data-testid="referral-banner">
          <Gift className="mt-0.5 size-5 shrink-0 text-gold" />
          <p>
            Você foi indicada por <b className="text-gold-deep">{props.referral.referrerFirstName}</b>! ✨
            {props.referral.friendLabel
              ? ` Ganhe ${props.referral.friendLabel} no seu primeiro agendamento (não acumula com cupom).`
              : " Que bom ter você por aqui."}
          </p>
        </div>
      ) : null}
      {props.referralUnavailable ? (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="referral-unavailable">
          Este link de indicação não está mais ativo, mas você pode agendar normalmente.
        </div>
      ) : null}
      {props.linkCouponUnavailable ? (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="link-coupon-unavailable">
          O cupom deste link não está mais disponível, mas você pode agendar normalmente.
        </div>
      ) : null}

      {notice ? (
        <div role="alert" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {notice}
        </div>
      ) : null}

      {step > 0 ? (
        <button
          type="button"
          onClick={() => {
            setNotice(null);
            setStep(step - 1);
          }}
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gold-dark hover:underline"
        >
          <ArrowLeft className="size-4" /> Voltar
        </button>
      ) : null}

      {/* ETAPA 1 — SERVIÇO */}
      {step === 0 ? (
        <section className="animate-fade-up">
          <StepTitle icon={<Sparkles />} title="Escolha o procedimento" />
          {services.length === 0 ? (
            <p className="rounded-3xl border border-line bg-white p-8 text-center text-muted">
              Nenhum procedimento disponível para agendamento online no momento.
            </p>
          ) : (
            <div className="space-y-8">
              {servicesByCategory.map((g) => (
                <div key={g.name || "todos"}>
                  {g.name ? <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-gold-dark">{g.name}</p> : null}
                  <div className="space-y-3">
                    {g.items.map((s) => {
                      const on = serviceIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={on}
                          data-testid={`escolher-${s.id}`}
                          onClick={() => toggleService(s)}
                          className={cn(
                            "group flex w-full items-center gap-4 rounded-3xl border bg-white p-5 text-left shadow-soft transition-all duration-300 hover:-translate-y-0.5 hover:border-champagne hover:shadow-lift",
                            on ? "border-gold ring-2 ring-champagne/60" : "border-line",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "grid size-6 shrink-0 place-items-center rounded-full border-2 transition",
                              on ? "border-gold bg-gold text-white" : "border-line text-transparent group-hover:border-champagne",
                            )}
                          >
                            <Check className="size-3.5" strokeWidth={3} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-display text-lg leading-snug text-ink">{s.name}</p>
                            {s.description ? <p className="mt-1 line-clamp-2 text-sm text-muted">{s.description}</p> : null}
                            <p className="mt-2 inline-flex items-center gap-1.5 text-[13px] text-muted">
                              <Clock className="size-3.5 text-gold" /> {formatDuration(s.duration_minutes)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-display text-xl text-gold-dark">{formatMoney(s.price_cents)}</p>
                            <span className="mt-2 inline-block text-xs font-medium uppercase tracking-wider text-gold opacity-80 transition group-hover:opacity-100">
                              {on ? "Escolhido ✓" : selected.length ? "+ Adicionar" : "Escolher"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
          {selected.length ? (
            <div className="sticky bottom-3 z-20 mt-6" data-testid="servicos-resumo">
              <div className="rounded-3xl border border-champagne bg-white/95 p-4 shadow-lift backdrop-blur">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-gold-dark">
                      {selected.length === 1 ? "1 procedimento" : `${selected.length} procedimentos`}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[14px] text-ink" data-testid="servicos-nomes">
                      {selectedNames}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-display text-xl text-gold-dark" data-testid="servicos-total">
                      {formatMoney(listPrice)}
                    </p>
                    <p className="inline-flex items-center gap-1 text-[12.5px] text-muted" data-testid="servicos-duracao">
                      <Clock className="size-3.5 text-gold" /> {formatDuration(servicesMinutes)}
                    </p>
                  </div>
                </div>
                <Button type="button" className="mt-3 w-full" onClick={() => setStep(1)} data-testid="servicos-continuar">
                  Continuar
                </Button>
                {selected.length < 5 ? (
                  <p className="mt-2 text-center text-[12px] text-muted">Quer fazer mais de um? Toque em outro procedimento para adicionar.</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ETAPA 2 — DATA */}
      {step === 1 && service ? (
        <section className="animate-fade-up">
          <StepTitle
            icon={<CalendarDays />}
            title="Escolha a data"
            subtitle={multi ? `${selectedNames} · ${formatDuration(servicesMinutes)} no total` : service.name}
          />
          {serviceOffers.length ? (
            <div className="mb-6 rounded-3xl border-2 border-dashed border-champagne bg-white p-5 shadow-soft" data-testid="offers">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-gold-dark">
                <Gift className="size-4" /> Oferta especial para você
              </p>
              <div className="mt-3 space-y-3">
                {serviceOffers.map((o) => {
                  const checked = offerIds.includes(o.id);
                  const save = o.originalPriceCents - o.priceCents;
                  return (
                    <label
                      key={o.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition",
                        checked ? "border-gold bg-ivory" : "border-line hover:border-champagne",
                      )}
                      data-testid={`offer-${o.id}`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 size-5 accent-[#b68d40]"
                        checked={checked}
                        onChange={(e) => {
                          setOfferIds((ids) => (e.target.checked ? [...ids, o.id] : ids.filter((x) => x !== o.id)));
                          setDay(null);
                          setSlot(null);
                          setSlots([]);
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-ink">{o.headline || `Aproveite e faça também ${o.name}`}</span>
                        <span className="mt-0.5 block text-[13px] text-muted">
                          {o.name} · +{formatDuration(o.durationMinutes)} no mesmo horário
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
                          {save > 0 ? <span className="text-[13px] text-muted line-through">{formatMoney(o.originalPriceCents)}</span> : null}
                          <span className="font-display text-lg text-gold-dark">+ {formatMoney(o.priceCents)}</span>
                          {save > 0 ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-800">
                              economize {formatMoney(save)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-3 text-[12.5px] text-muted">Marque se quiser incluir. Os horários abaixo já consideram o tempo extra.</p>
            </div>
          ) : null}
          <BookingCalendar
            key={`${serviceIds.join(",")}|${offerIds.join(",") || "sem-oferta"}`}
            todayKey={todayKey}
            maxKey={maxKey}
            selected={day}
            loadDays={loadDays}
            onSelect={(d) => {
              setDay(d);
              setSlot(null);
              setNotice(null);
              setStep(2);
              void loadSlots(d);
            }}
          />
          <WaitlistBox
            key={`wl-cal-${serviceIds.join(",")}`}
            slug={business.slug}
            serviceIds={serviceIds}
            serviceNames={selected.map((s) => s.name).join(" + ")}
            todayKey={todayKey}
            maxKey={maxKey}
          />
        </section>
      ) : null}

      {/* ETAPA 3 — HORÁRIO */}
      {step === 2 && service && day ? (
        <section className="animate-fade-up">
          <StepTitle icon={<Clock />} title="Escolha o horário" subtitle={formatLongDate(`${day}T12:00:00Z`, "UTC")} />
          <div className="rounded-3xl border border-line bg-white p-5 shadow-soft sm:p-6">
            <SlotPicker
              slots={slots}
              loading={slotsLoading}
              selected={slot?.start ?? null}
              tz={tz}
              onSelect={(s) => {
                setSlot(s);
                setNotice(null);
                setStep(3);
              }}
            />
          </div>
          <WaitlistBox
            key={`wl-${day}`}
            slug={business.slug}
            serviceIds={serviceIds}
            serviceNames={selected.map((s) => s.name).join(" + ")}
            todayKey={todayKey}
            maxKey={maxKey}
            defaultDay={day}
          />
        </section>
      ) : null}

      {/* ETAPA 4 — DADOS */}
      {step === 3 && service && slot ? (
        <section className="animate-fade-up">
          <StepTitle icon={<UserRound />} title="Seus dados" subtitle="Usamos apenas para confirmar e lembrar seu atendimento." />
          <form
            noValidate
            onSubmit={form.handleSubmit(async (values) => {
              setNotice(null);
              if (womenOnly && looksMaleName(values.fullName)) {
                setWomenOnlyOpen(true);
                return;
              }
              if (anamneseRequired) {
                const answers = { ...anamnese.answers, regioes: anamnese.answers.regioes || selectedNames };
                if (blockingAnswers(answers).length) {
                  setNotice("Pelas respostas da ficha de anamnese, não é possível concluir o agendamento pelo site. Fale com o studio pelo WhatsApp.");
                  document.querySelector("[data-testid='anamnese-bloqueio']")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  return;
                }
                const chk = anamneseSubmissionSchema.safeParse({ answers, accepted: anamnese.accepted, signedName: anamnese.signedName });
                if (!chk.success) {
                  const errs: Record<string, string> = {};
                  for (const i of chk.error.issues) {
                    const k = String(i.path[0] === "answers" ? i.path[1] : i.path[0]);
                    errs[k] ??= i.message;
                  }
                  setAnamneseErrors(errs);
                  setNotice("Confira a ficha de anamnese: responda todas as perguntas e aceite o termo de responsabilidade.");
                  setTimeout(() => document.querySelector("[data-testid='anamnese-form'] .text-rose-600")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
                  return;
                }
              }
              setStep(4);
              if (slot) {
                setNightNeeded(
                  needsNightConfirmation(new Date(), slot.start, tz, {
                    enabled: Boolean(settings.night_confirm_enabled),
                    start: settings.night_start ?? "21:00",
                    end: settings.night_end ?? "07:00",
                    until: settings.night_until ?? "12:00",
                  }),
                );
              }
              setRefPreview(null);
              void previewReferralAction(business.slug, serviceIds, values.phone, values.email ?? "", props.referral?.code).then(setRefPreview);
              if (linkCoupon && linkCouponPending && !coupon) {
                setLinkCouponPending(false);
                setApplyingCoupon(true);
                const r = await previewCouponAction(business.slug, serviceIds, linkCoupon.code, values.phone, slot?.start, values.email ?? "");
                setApplyingCoupon(false);
                if (r.ok && r.data) {
                  setCoupon(r.data);
                  setCouponError(null);
                } else if (!r.ok) setCouponError(r.error);
              }
            })}
            className="space-y-5 rounded-3xl border border-line bg-white p-5 shadow-soft sm:p-7"
          >
            <Field label="Nome completo *" htmlFor="fullName" error={form.formState.errors.fullName?.message}>
              <Input id="fullName" autoComplete="name" aria-invalid={!!form.formState.errors.fullName} {...form.register("fullName")} />
            </Field>
            <Field label="WhatsApp *" htmlFor="phone" error={form.formState.errors.phone?.message} hint="Com DDD. Ex.: (31) 99999-9999">
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                aria-invalid={!!form.formState.errors.phone}
                {...form.register("phone")}
                onBlurCapture={() => void loadLoyalty()}
              />
            </Field>
            <Field
              label="E-mail *"
              htmlFor="email"
              error={form.formState.errors.email?.message}
              hint="Você recebe a confirmação e o lembrete do seu horário por e-mail."
            >
              <Input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                aria-invalid={!!form.formState.errors.email}
                {...form.register("email")}
                onBlurCapture={() => {
                  void loadLastAnamnese();
                  void loadLoyalty();
                }}
              />
            </Field>
            <Field label="Observação (opcional)" htmlFor="message" error={form.formState.errors.message?.message}>
              <Textarea id="message" rows={3} placeholder="Alguma informação para o studio?" {...form.register("message")} />
            </Field>
            {/* honeypot: invisível para pessoas */}
            <input type="text" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden {...form.register("website")} />

            <div className="space-y-3 rounded-2xl bg-ivory p-4">
              <label className="flex items-start gap-3 text-sm leading-relaxed text-ink/80">
                <input type="checkbox" className="mt-1 size-4 accent-[#b68d40]" {...form.register("marketing")} />
                <span>
                  <b className="font-medium text-ink">Aceito receber novidades</b>, promoções e cupons por e-mail e WhatsApp. (Opcional: você pode
                  cancelar quando quiser.)
                </span>
              </label>
            </div>
            {loyalty ? (
              <LoyaltyBanner
                loyalty={loyalty}
                qualifies={loyaltyQualifies}
                couponApplied={Boolean(coupon)}
                canInclude={Boolean(services.find((s) => s.id === loyalty.rewardServiceId)) && selected.length < 5}
                onInclude={includeLoyaltyReward}
              />
            ) : null}
            {anamneseRequired ? (
              <AnamneseForm
                value={{ ...anamnese, answers: { ...anamnese.answers, regioes: anamnese.answers.regioes || selectedNames } }}
                onChange={(v) => {
                  anamneseTouched.current = true;
                  setAnamnese(v);
                  setAnamneseErrors({});
                }}
                errors={anamneseErrors}
                businessName={business.name}
                whatsapp={business.whatsapp_phone}
                todayKey={todayKey}
                prefilledAt={anamnesePrefilledAt}
              />
            ) : null}
            <Button type="submit" size="lg" className="w-full">
              Revisar agendamento
            </Button>
          </form>
        </section>
      ) : null}

      {/* ETAPA 5 — REVISÃO */}
      {step === 4 && service && slot ? (
        <section className="animate-fade-up">
          <StepTitle icon={<Check />} title="Revise seu agendamento" />
          <div className="rounded-3xl border border-line bg-white p-6 shadow-soft">
            <Summary
              services={selected}
              slot={slot}
              tz={tz}
              professionalName={professionalName}
              coupon={coupon}
              extras={chosenOffers}
              referralDiscount={referralDiscount}
              referralLabel={refPreview?.kind === "friend" ? "Desconto de amiga indicada" : "Desconto por indicação"}
              loyaltyDiscount={loyaltyDiscount}
              loyaltyName={loyalty?.rewardName ?? null}
              giftDiscount={giftDiscount}
            />
            {nightNeeded ? (
              <p className="mt-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-[13.5px] leading-relaxed text-indigo-900" data-testid="night-notice">
                🌙 Como você está agendando fora do horário de atendimento para a manhã seguinte, seu horário fica reservado, mas{" "}
                <b>precisa da confirmação do studio</b>. Você recebe a confirmação por e-mail assim que a {business.name.split(" ")[0]} confirmar.
              </p>
            ) : null}
            {loyalty ? (
              <div className="mt-3">
                <LoyaltyBanner
                  loyalty={loyalty}
                  qualifies={loyaltyQualifies}
                  couponApplied={Boolean(coupon)}
                  canInclude={Boolean(services.find((s) => s.id === loyalty.rewardServiceId)) && selected.length < 5}
                  onInclude={includeLoyaltyReward}
                  compact
                />
              </div>
            ) : null}
            {refPreview && !coupon ? (
              <p className="mt-3 rounded-2xl bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800" data-testid="referral-discount">
                {refPreview.kind === "friend"
                  ? "Desconto de boas-vindas por indicação aplicado."
                  : "Você ganhou este desconto por indicar uma amiga. Obrigada! 💛"}
              </p>
            ) : refPreview && coupon ? (
              <p className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900" data-testid="coupon-no-referral">
                Cupom não soma com desconto de indicação: vale só o cupom{refPreview.kind === "reward" ? ", e o seu desconto por indicar fica guardado" : ""}.
              </p>
            ) : null}
            <GiftCodeBox
              slug={business.slug}
              serviceIds={serviceIds}
              startsAt={slot?.start}
              blocked={Boolean(coupon)}
              initialCode={props.giftCode ?? null}
              applied={gift}
              discountCents={giftDiscount}
              onApply={setGift}
            />
            <div className="mt-5 rounded-2xl border border-dashed border-champagne/70 p-4" data-testid="coupon-box">
              {coupon && loyalty && loyaltyQualifies ? (
                <p className="mb-2 rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900" data-testid="coupon-no-loyalty">
                  Cupom não soma com o presente do Cartão Fidelidade. Para usar o presente, remova o cupom.
                </p>
              ) : null}
              {gift && !coupon ? (
                <p className="text-[13px] text-muted" data-testid="coupon-blocked">Cupom não soma com vale-presente.</p>
              ) : coupon ? (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-emerald-800">
                    <TicketPercent className="size-4 shrink-0" />
                    <span>
                      Cupom <b className="font-mono">{coupon.code}</b>
                    </span>
                    <span className="whitespace-nowrap">aplicado: −{formatMoney(coupon.discountCents)}</span>
                  </span>
                  <button
                    type="button"
                    className="text-[13px] text-gold-dark underline"
                    onClick={() => {
                      setCoupon(null);
                      setCouponInput("");
                    }}
                  >
                    Remover
                  </button>
                </div>
              ) : (
                <div>
                  <label htmlFor="coupon" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-ink/80">
                    <TicketPercent className="size-4 text-gold" /> Tem um cupom de desconto?
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="coupon"
                      className="font-mono uppercase"
                      placeholder="DIGITE O CUPOM"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase());
                        setCouponError(null);
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      disabled={!couponInput.trim() || applyingCoupon}
                      data-testid="apply-coupon"
                      onClick={async () => {
                        setApplyingCoupon(true);
                        const r = await previewCouponAction(business.slug, serviceIds, couponInput, form.getValues("phone"), slot?.start, form.getValues("email") ?? "");
                        setApplyingCoupon(false);
                        if (r.ok && r.data) {
                          setCoupon(r.data);
                          setCouponError(null);
                          setNotice(null);
                        } else if (!r.ok) setCouponError(r.error);
                      }}
                    >
                      {applyingCoupon ? <Loader2 className="animate-spin" /> : null} Aplicar
                    </Button>
                  </div>
                  {couponError ? (
                    <p role="alert" className="mt-1.5 text-[13px] text-rose-600" data-testid="coupon-error">
                      {couponError}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
            <div className="mt-5 border-t border-line/70 pt-5 text-sm">
              <p className="text-muted">Cliente</p>
              <p className="mt-1 font-medium text-ink">{form.getValues("fullName")}</p>
              <p className="text-ink/70">{form.getValues("phone")}</p>
              {form.getValues("email") ? <p className="text-ink/70">{form.getValues("email")}</p> : null}
            </div>
            {settings.cancellation_policy ? (
              <div className="mt-5 rounded-2xl bg-ivory p-4 text-[13px] leading-relaxed text-ink/75" data-testid="cancellation-policy">
                <p className="mb-1 font-medium text-ink">Política de agendamento e cancelamento</p>
                <div className="max-h-64 overflow-y-auto pr-1">
                  <p className="whitespace-pre-line">{settings.cancellation_policy}</p>
                </div>
              </div>
            ) : null}
            {depositRequired && finalPrice > 0 ? (
              <div className="mt-5 rounded-2xl border border-champagne/60 bg-ivory p-4 text-[14px]" data-testid="deposit-notice">
                {noShowFull ? (
                  <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900" data-testid="noshow-notice">
                    Por causa de faltas em agendamentos anteriores, o agendamento online precisa do pagamento completo antecipado. Ficou com
                    dúvida? Fale com o studio pelo WhatsApp. 💛
                  </p>
                ) : null}
                {allowFull && !noShowFull ? (
                  <div className="mb-4 space-y-2" role="radiogroup" aria-label="Como você quer pagar?" data-testid="payment-choice">
                    <p className="font-medium text-ink">Como você quer pagar?</p>
                    {[
                      { full: false, title: `Só o sinal (${settings.deposit_percent}%)`, value: signalPreview, note: `O restante (${formatMoney(finalPrice - signalPreview)}) é pago no atendimento.` },
                      { full: true, title: "Valor completo", value: finalPrice, note: "Procedimento já pago: no dia é só aproveitar." },
                    ].map((o) => (
                      <label
                        key={String(o.full)}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-2xl border bg-white p-3 transition",
                          payFull === o.full ? "border-gold ring-2 ring-champagne/50" : "border-line hover:border-champagne",
                        )}
                        data-testid={o.full ? "pay-full" : "pay-signal"}
                      >
                        <input type="radio" name="pagamento" className="mt-1 size-4 accent-[#b68d40]" checked={payFull === o.full} onChange={() => setPayFull(o.full)} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-3">
                            <span className="font-medium text-ink">{o.title}</span>
                            <span className="shrink-0 whitespace-nowrap font-display text-lg text-gold-dark">{formatMoney(o.value)}</span>
                          </span>
                          <span className="block text-[12.5px] text-muted">{o.note}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-ink">
                    {(allowFull && payFull) || noShowFull ? "Pagamento completo" : `Sinal (${settings.deposit_percent}%)`}{" "}
                    {settings.deposit_provider === "infinitepay" ? "via Pix ou cartão" : "via Pix"}
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-display text-xl text-gold-dark" data-testid="deposit-amount-preview">
                    {formatMoney(depositPreview)}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink/70">
                  {settings.deposit_provider === "infinitepay"
                    ? settings.infinitepay_pix
                      ? `Após confirmar, você paga ${(allowFull && payFull) || noShowFull ? "o valor" : "o sinal"} por Pix ou cartão e o horário é confirmado na hora.`
                      : `Após confirmar, você paga ${(allowFull && payFull) || noShowFull ? "o valor" : "o sinal"} por Pix (QR Code ou copia e cola) ou no cartão. No cartão, o horário é confirmado na hora; no Pix, assim que o studio conferir o pagamento.`
                    : "Após confirmar, você verá o Pix para pagamento."}{" "}
                  O horário fica reservado por até {settings.deposit_deadline_hours}h aguardando o pagamento.
                  {(allowFull && payFull) || noShowFull ? "" : ` O restante (${formatMoney(finalPrice - depositPreview)}) é pago no atendimento.`}
                </p>
              </div>
            ) : !settings.auto_confirm ? (
              <p className="mt-5 text-[13px] text-muted">Seu horário ficará reservado e o studio confirmará o atendimento.</p>
            ) : null}
            <div className="mt-5 space-y-3 rounded-2xl border border-line p-4">
              <label className="flex items-start gap-3 text-sm leading-relaxed text-ink/80">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-[#b68d40]"
                  checked={termsOk}
                  onChange={(e) => setTermsOk(e.target.checked)}
                  data-testid="terms-checkbox"
                />
                <span>
                  Li e aceito os{" "}
                  <Link href="/termos" target="_blank" className="font-medium text-gold-dark underline underline-offset-2">
                    Termos de Uso
                  </Link>{" "}
                  e a política de agendamento e cancelamento{depositRequired ? ", incluindo as regras do sinal" : ""}. *
                </span>
              </label>
              <label className="flex items-start gap-3 text-sm leading-relaxed text-ink/80">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-[#b68d40]"
                  checked={privacyOk}
                  onChange={(e) => setPrivacyOk(e.target.checked)}
                  data-testid="privacy-checkbox"
                />
                <span>
                  Li e aceito a{" "}
                  <Link href="/privacidade" target="_blank" className="font-medium text-gold-dark underline underline-offset-2">
                    Política de Privacidade
                  </Link>{" "}
                  e autorizo o uso dos meus dados (nome, WhatsApp e e-mail) para agendar, confirmar e lembrar meu atendimento. *
                </span>
              </label>
              {!termsOk || !privacyOk ? <p className="text-[12.5px] text-muted">Marque as duas opções para confirmar o agendamento.</p> : null}
            </div>
            <Button
              type="button"
              size="lg"
              className="mt-6 w-full"
              disabled={pending || !termsOk || !privacyOk}
              onClick={submit}
              data-testid="confirm-booking"
            >
              {pending ? <Loader2 className="animate-spin" /> : <Check />}
              {pending ? "Reservando…" : "Confirmar agendamento"}
            </Button>
          </div>
        </section>
      ) : null}
      <Dialog open={womenOnlyOpen} onOpenChange={setWomenOnlyOpen}>
        <DialogContent title="Atendimento exclusivo para mulheres" data-testid="women-only-dialog">
          <div className="space-y-4 px-6 py-5 text-[15px] leading-relaxed text-ink/85">
            <p data-testid="women-only-text">{womenOnly}</p>
            <p className="text-[13.5px] text-muted">
              Por isso não é possível concluir este agendamento pelo site. Leia os{" "}
              <Link href="/termos" target="_blank" className="font-medium text-gold-dark underline underline-offset-2">
                Termos de Uso
              </Link>{" "}
              completos.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" className="sm:flex-1" onClick={() => setWomenOnlyOpen(false)} data-testid="women-only-ok">
                Entendi
              </Button>
              {business.whatsapp_phone ? (
                <Button asChild variant="outline" className="sm:flex-1">
                  <a
                    href={whatsappLink(business.whatsapp_phone, "Olá! Sou mulher e não consegui concluir meu agendamento pelo site. Pode me ajudar? 💛")}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="women-only-whatsapp"
                  >
                    <WhatsAppIcon /> Sou mulher: falar com o studio
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Summary({
  services,
  slot,
  tz,
  professionalName,
  coupon,
  extras = [],
  referralDiscount = 0,
  referralLabel = "Desconto por indicação",
  loyaltyDiscount = 0,
  loyaltyName = null,
  giftDiscount = 0,
}: {
  services: PublicService[];
  slot: Slot;
  tz: string;
  professionalName: string | null;
  coupon?: CouponPreview | null;
  extras?: PublicOffer[];
  referralDiscount?: number;
  referralLabel?: string;
  /** Presente de fidelidade (valor descontado). */
  loyaltyDiscount?: number;
  loyaltyName?: string | null;
  /** Vale-presente usado (valor descontado). */
  giftDiscount?: number;
}) {
  const extrasPrice = extras.reduce((t, o) => t + o.priceCents, 0);
  const extrasMinutes = extras.reduce((t, o) => t + o.durationMinutes, 0);
  const listPrice = services.reduce((t, s) => t + s.price_cents, 0);
  const minutes = services.reduce((t, s) => t + s.duration_minutes, 0) + extrasMinutes;
  const multi = services.length > 1;
  const itemized = multi || extras.length > 0;
  const mainPrice = coupon ? coupon.finalCents : listPrice;
  const rows: [string, string][] = [
    ["Procedimento" + (multi ? "s" : ""), [...services.map((s) => s.name), ...extras.map((o) => o.name)].join(" + ")],
    ["Data", `${formatDate(slot.start, tz)} (${formatLongDate(slot.start, tz).split(",")[0]})`],
    ["Horário", `${formatTime(slot.start, tz)} às ${formatTime(slot.end, tz)}`],
    [itemized ? "Duração total" : "Duração", formatDuration(minutes)],
    ...(itemized ? services.map((s) => [s.name, formatMoney(s.price_cents)] as [string, string]) : []),
    ...extras.map((o) => [`${o.name} (oferta)`, formatMoney(o.priceCents)] as [string, string]),
    ...(coupon
      ? ([
          ...(itemized ? [] : [["Valor do procedimento", formatMoney(coupon.originalCents)]]),
          [`Desconto (${coupon.code})`, `− ${formatMoney(coupon.discountCents)}`],
        ] as [string, string][])
      : []),
    ...(!coupon && referralDiscount > 0
      ? ([...(itemized ? [] : [["Valor do procedimento", formatMoney(listPrice)]]), [referralLabel, `− ${formatMoney(referralDiscount)}`]] as [string, string][])
      : []),
    ...(!coupon && loyaltyDiscount > 0
      ? ([
          ...(itemized || referralDiscount > 0 ? [] : [["Valor do procedimento", formatMoney(listPrice)]]),
          [`🎁 Presente fidelidade${loyaltyName ? ` (${loyaltyName})` : ""}`, `− ${formatMoney(loyaltyDiscount)}`],
        ] as [string, string][])
      : []),
    ...(giftDiscount > 0 ? ([["🎁 Vale-presente", `− ${formatMoney(giftDiscount)}`]] as [string, string][]) : []),
    [
      coupon || itemized || referralDiscount > 0 || loyaltyDiscount > 0 || giftDiscount > 0 ? (itemized ? "Valor total" : "Valor final") : "Valor",
      formatMoney(Math.max(0, mainPrice + extrasPrice - (coupon ? 0 : referralDiscount + loyaltyDiscount) - giftDiscount)),
    ],
    ...(professionalName ? ([["Profissional", professionalName]] as [string, string][]) : []),
  ];
  return (
    <dl className="mt-4 space-y-3 text-[15px]" data-testid="booking-summary">
      {rows.map(([k, v], i) => (
        <div key={`${k}-${i}`} className="flex items-start justify-between gap-4">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right font-medium text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function StepTitle({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="mb-6 flex items-center gap-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-gold shadow-soft [&_svg]:size-5">{icon}</span>
      <div>
        <h1 className="text-2xl text-ink sm:text-3xl">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-sm first-letter:uppercase text-muted">{subtitle}</p> : null}
      </div>
    </div>
  );
}

function Progress({ step }: { step: number }) {
  return (
    <ol className="mb-8 flex items-center gap-1.5" aria-label="Etapas do agendamento">
      {STEPS.map((label, i) => (
        <li key={label} className="flex flex-1 flex-col gap-2">
          <span
            className={cn(
              "h-1 rounded-full transition-all duration-500",
              i < step ? "bg-gold" : i === step ? "bg-[linear-gradient(90deg,#b68d40,#ebe1d1)]" : "bg-sand",
            )}
          />
          <span className={cn("hidden text-[11px] uppercase tracking-wider sm:block", i <= step ? "text-gold-dark" : "text-muted/60")}>
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function BookingShell({ business, children }: { business: PublicBusiness; children: React.ReactNode }) {
  return (
    <div className="grain min-h-dvh">
      <header className="border-b border-line/60 bg-ivory/80 backdrop-blur">
        <div className="mx-auto flex h-18 max-w-2xl items-center justify-between px-5">
          <Link href="/" aria-label={`${business.name} — início`}>
            <BrandLogo src={business.logo_url} name={business.name} className="h-12 w-[78px]" priority />
          </Link>
          {business.whatsapp_phone ? (
            <a
              href={whatsappLink(business.whatsapp_phone)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-4 py-2 text-[13px] font-medium text-ink/80 transition hover:border-champagne"
            >
              <WhatsAppIcon className="size-4 text-[#1f9d55]" /> Dúvidas?
            </a>
          ) : null}
        </div>
      </header>
      {business.cover_url ? (
        <div className="relative mx-auto mt-4 aspect-[16/6] max-w-2xl overflow-hidden rounded-3xl px-5 sm:mt-6">
          <div className="relative h-full overflow-hidden rounded-3xl shadow-soft">
            <Image src={business.cover_url} alt="" fill priority sizes="(min-width: 672px) 672px, 100vw" className="object-cover" />
          </div>
        </div>
      ) : null}
      <main className="px-5 pb-20 pt-8 sm:pt-12">{children}</main>
    </div>
  );
}

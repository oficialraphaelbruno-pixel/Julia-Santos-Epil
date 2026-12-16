import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban, CalendarPlus, Cake, Mail, Phone } from "lucide-react";
import { ClientProfileActions } from "@/components/admin/client-profile-actions";
import { ClientPhoto } from "@/components/admin/client-photo";
import { PrivacyToggle } from "@/components/admin/privacy-toggle";
import { AnamneseSummary } from "@/components/admin/anamnese-view";
import type { AnamneseAnswers } from "@/lib/anamnese";
import { signedClientPhotos } from "@/lib/client-photos";
import { ClientReferralCard, type ClientReferralData } from "@/components/admin/client-referral-card";
import { clientReferralLink } from "@/lib/public-data";
import { SITE_URL } from "@/lib/env";
import { whatsappLink } from "@/lib/whatsapp";
import { WhatsAppActions } from "@/components/admin/whatsapp-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth";
import { formatDate, formatDateKey, formatDateTime, formatMoney, nowMs, todayKey } from "@/lib/format";
import { ageOn, daysUntilBirthday } from "@/lib/birthday";
import { formatPhone, isAnonymizedPhone } from "@/lib/phone";
import type { Appointment, Client } from "@/lib/types";
import type { Templates } from "@/lib/templates";
import { LoyaltyClientCard, type LoyaltyCardData } from "@/components/admin/loyalty-admin";
import { NoShowBadge } from "@/components/admin/no-show-badge";

export const metadata: Metadata = { title: "Cliente" };

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, business, role, canEdit } = await requireAdmin();
  const tz = business.timezone;
  const { data: client } = await supabase.from("client_overview").select("*").eq("id", id).eq("business_id", business.id).maybeSingle();
  if (!client) notFound();
  const { data: appts } = await supabase
    .from("appointments")
    .select("id, starts_at, status, service_name, price_cents, reference_code")
    .eq("client_id", id)
    .order("starts_at", { ascending: false })
    .limit(100);
  const history = (appts ?? []) as Pick<Appointment, "id" | "starts_at" | "status" | "service_name" | "price_cents" | "reference_code">[];
  const now = nowMs();
  const upcoming = history.filter((a) => new Date(a.starts_at).getTime() > now && ["pending", "confirmed"].includes(a.status)).reverse();
  const past = history.filter((a) => !upcoming.includes(a));
  const { data: ns } = await supabase.from("notification_settings").select("templates").eq("business_id", business.id).maybeSingle();
  const c = client as Client & { last_visit: string | null; completed_count: number; total_spent_cents: number; marketing_consent_at: string | null };
  const photoUrl = c.photo_path ? ((await signedClientPhotos(supabase, [c.photo_path])).get(c.photo_path) ?? null) : null;
  const anonymized = isAnonymizedPhone(c.phone);
  const { data: lastAnamnese } = await supabase
    .from("anamneses")
    .select("id, answers, signed_at")
    .eq("client_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // Controle de faltas
  const [{ data: noShows }, { data: nsSettings }] = await Promise.all([
    supabase.rpc("client_no_show_count", { p_client_id: id }),
    supabase.from("booking_settings").select("no_show_limit").eq("business_id", business.id).maybeSingle(),
  ]);
  // Cartão fidelidade (quando o programa está ligado)
  const [{ data: loyaltyRows }, { data: loyaltyAdj }] = await Promise.all([
    supabase.rpc("loyalty_status", { p_client_id: id }),
    supabase.from("loyalty_adjustments").select("delta, reason, created_at").eq("client_id", id).order("created_at", { ascending: false }).limit(10),
  ]);
  const ls = ((loyaltyRows ?? []) as {
    enabled: boolean; visits_required: number; stamps_total: number; card_stamps: number; rewards_available: number;
    next_reward_expires_at: string | null; rewards_used: number; reward_service_name: string | null;
  }[])[0];
  const loyaltyCard: LoyaltyCardData | null =
    ls?.enabled && ls.reward_service_name
      ? {
          required: ls.visits_required,
          cardStamps: ls.card_stamps,
          stampsTotal: ls.stamps_total,
          rewardsAvailable: ls.rewards_available,
          rewardExpiresAt: ls.next_reward_expires_at,
          rewardsUsed: ls.rewards_used,
          rewardName: ls.reward_service_name,
        }
      : null;
  const today = todayKey(tz);
  const [{ data: refBy }, { data: refMade }, { data: rewards }, link] = await Promise.all([
    supabase.from("referrals").select("referrer:clients!referrals_business_id_referrer_client_id_fkey(id, full_name)").eq("referred_client_id", id).maybeSingle(),
    supabase
      .from("referrals")
      .select("id, status, friend:clients!referrals_business_id_referred_client_id_fkey(id, full_name)")
      .eq("referrer_client_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("referral_rewards").select("id, status, discount_type, discount_value, expires_at").eq("client_id", id).order("created_at"),
    anonymized || c.blocked_at ? Promise.resolve(null) : clientReferralLink(business.id, id, SITE_URL),
  ]);
  const referral: ClientReferralData = {
    link,
    referredBy: (refBy as unknown as { referrer: ClientReferralData["referredBy"] } | null)?.referrer ?? null,
    made: (refMade ?? []) as unknown as ClientReferralData["made"],
    rewards: (rewards ?? []) as ClientReferralData["rewards"],
  };
  const expiredRewardIds = referral.rewards.filter((r) => r.expires_at && Date.parse(r.expires_at) < now).map((r) => r.id);
  const lastService = past.find((a) => a.status === "completed")?.service_name.split(" + ")[0] ?? null;
  const firstName = c.full_name.split(" ")[0];
  const postCareUrl = `${SITE_URL}/pos-atendimento?nome=${encodeURIComponent(firstName)}${lastService ? `&servico=${encodeURIComponent(lastService)}` : ""}`;
  const postCareHref = anonymized
    ? null
    : whatsappLink(
        c.phone,
        `Oi, ${firstName}! Obrigada por vir 💛 Preparei aqui os cuidados para os próximos dias, o atalho para agendar a próxima sessão e o programa de indicação: ${postCareUrl}`,
      );
  const inactive = c.last_visit && now - new Date(c.last_visit).getTime() > 90 * 864e5 && upcoming.length === 0;

  return (
    <>
      <Link href="/admin/clientes" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gold-dark hover:underline">
        <ArrowLeft className="size-4" /> Clientes
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div data-sensitive>
            <ClientPhoto clientId={c.id} name={c.full_name} url={photoUrl} canEdit={!anonymized} />
          </div>
          <div>
            <h1 className="text-3xl text-ink">
              <span data-sensitive>{c.full_name}</span>
              {c.permuta ? (
                <span className="ml-3 inline-block rounded-full bg-amber-50 px-2.5 py-0.5 align-middle text-[12px] font-medium text-amber-800" data-testid="badge-permuta">
                  ⭐ Parceiro VIP
                </span>
              ) : null}
            </h1>
            <div className="mt-2">
              <NoShowBadge clientId={c.id} count={typeof noShows === "number" ? noShows : 0} limit={nsSettings?.no_show_limit ?? 0} canForgive={role === "owner"} />
            </div>
            <p className="text-sm text-muted">
              Cliente desde {formatDate(c.created_at, tz)} · {c.source === "online" ? "cadastro pelo site" : "cadastro manual"}
              {c.completed_count >= 2 ? " · recorrente" : ""}
              {inactive ? " · inativa" : ""}
            </p>
          </div>
        </div>
        {isAnonymizedPhone(c.phone) ? (
          <PrivacyToggle />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <PrivacyToggle />
            <Button asChild size="sm">
              <Link href={`/admin/agenda/novo?cliente=${c.id}`}>
                <CalendarPlus /> Agendar
              </Link>
            </Button>
            <ClientProfileActions client={c} isOwner={role === "owner"} hasHistory={history.length > 0} />
          </div>
        )}
      </div>
      {c.blocked_at && !anonymized ? (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" data-testid="cliente-bloqueada">
          <Ban className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Cliente bloqueada desde {formatDate(c.blocked_at, tz)}: não consegue agendar pelo site.</p>
            {c.blocked_reason ? <p className="mt-1 whitespace-pre-line">Motivo: {c.blocked_reason}</p> : null}
          </div>
        </div>
      ) : null}
      {isAnonymizedPhone(c.phone) ? (
        <div className="mb-6 rounded-2xl border border-line bg-white p-4 text-sm text-muted" data-testid="cliente-apagada">
          Os dados pessoais desta cliente foram apagados a pedido (LGPD). Ela não aparece mais na lista de clientes; o histórico abaixo é mantido
          apenas para o controle financeiro.
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-5">
          <Card>
            <CardContent className="space-y-3 text-sm">
              <p className="flex items-center gap-3">
                <Phone className="size-4 text-gold" /> <span data-sensitive>{formatPhone(c.phone)}</span>
              </p>
              {c.email ? (
                <p className="flex items-center gap-3">
                  <Mail className="size-4 text-gold" /> <span data-sensitive>{c.email}</span>
                </p>
              ) : null}
              {c.birthday ? (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="cliente-aniversario">
                  <Cake className="size-4 text-gold" /> Aniversário: <span data-sensitive>{formatDateKey(c.birthday, "dd 'de' MMMM")}</span>
                  {ageOn(c.birthday, today) !== null ? (
                    <span className="text-muted" data-sensitive>
                      ({ageOn(c.birthday, today)} anos)
                    </span>
                  ) : null}
                  {daysUntilBirthday(c.birthday, today) === 0 ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-medium text-amber-800">Hoje! 🎉</span>
                  ) : daysUntilBirthday(c.birthday, today) <= 7 ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-medium text-amber-800">
                      em {daysUntilBirthday(c.birthday, today)} dia(s)
                    </span>
                  ) : null}
                </p>
              ) : !anonymized ? (
                <p className="flex items-center gap-3 text-muted">
                  <Cake className="size-4 text-gold" /> Aniversário não informado (adicione em Editar)
                </p>
              ) : null}
              <p className="text-[13px] text-muted">
                Mensagens de relacionamento: {c.marketing_consent ? `autorizadas${c.marketing_consent_at ? ` em ${formatDate(c.marketing_consent_at, tz)}` : ""}` : "não autorizadas"}
              </p>
              {c.notes ? (
                <p className="whitespace-pre-line rounded-xl bg-ivory p-3 text-ink/80" data-sensitive>
                  {c.notes}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid grid-cols-3 gap-3">
            {[
              ["Atendimentos", String(c.completed_count)],
              ["Total gasto", formatMoney(c.total_spent_cents)],
              ["Última visita", c.last_visit ? formatDate(c.last_visit, tz) : "—"],
            ].map(([k, v]) => (
              <div key={k} className="card-premium p-4 text-center">
                <p className="text-[11px] uppercase tracking-wider text-muted">{k}</p>
                <p className="mt-1 font-display text-lg text-ink" data-sensitive>
                  {v}
                </p>
              </div>
            ))}
          </div>

          <ClientReferralCard data={referral} phone={c.phone} firstName={c.full_name.split(" ")[0]} tz={tz} expiredIds={expiredRewardIds} />
          {loyaltyCard && !anonymized ? (
            <Card>
              <CardContent>
                <p className="mb-3 font-display text-lg">Cartão Fidelidade</p>
                <LoyaltyClientCard clientId={c.id} card={loyaltyCard} adjustments={loyaltyAdj ?? []} canEdit={canEdit("fidelidade")} tz={tz} />
              </CardContent>
            </Card>
          ) : null}
          {lastAnamnese ? (
            <Card>
              <CardContent>
                <AnamneseSummary id={lastAnamnese.id} answers={lastAnamnese.answers as AnamneseAnswers} signedAt={lastAnamnese.signed_at} tz={tz} />
              </CardContent>
            </Card>
          ) : null}

          {!anonymized && postCareHref ? (
            <Card>
              <CardContent className="space-y-2">
                <p className="font-display text-lg">Pós-atendimento</p>
                <p className="text-[13px] text-muted">
                  Envia para a cliente a página com os cuidados depois{lastService ? ` de ${lastService}` : ""}, o atalho para a próxima sessão e o programa de indicação.
                </p>
                <Button asChild size="sm" variant="whatsapp" data-testid="enviar-pos-atendimento">
                  <a href={postCareHref} target="_blank" rel="noopener noreferrer">
                    Enviar pós-atendimento
                  </a>
                </Button>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardContent>
              <p className="mb-3 font-display text-lg">WhatsApp</p>
              <WhatsAppActions
                phone={c.phone}
                name={c.full_name}
                businessName={business.name}
                custom={(ns?.templates as Templates) ?? null}
                templates={upcoming[0] ? ["personalizada", "confirmacao", "lembrete"] : ["personalizada"]}
                service={upcoming[0]?.service_name}
                startsAt={upcoming[0]?.starts_at}
                tz={tz}
              />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardContent>
              <p className="mb-3 font-display text-lg">Próximos atendimentos</p>
              {upcoming.length === 0 ? <p className="text-sm text-muted">Nenhum agendamento futuro.</p> : null}
              <ul className="divide-y divide-line/70">
                {upcoming.map((a) => (
                  <AppointmentLine key={a.id} a={a} tz={tz} />
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <p className="mb-3 font-display text-lg">Histórico</p>
              {past.length === 0 ? <p className="text-sm text-muted">Sem histórico ainda.</p> : null}
              <ul className="divide-y divide-line/70">
                {past.map((a) => (
                  <AppointmentLine key={a.id} a={a} tz={tz} />
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function AppointmentLine({
  a,
  tz,
}: {
  a: { id: string; starts_at: string; status: Appointment["status"]; service_name: string; price_cents: number };
  tz: string;
}) {
  return (
    <li>
      <Link href={`/admin/agenda/${a.id}`} className="flex items-center gap-3 py-3 text-sm hover:opacity-80">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">{a.service_name}</p>
          <p className="text-[13px] text-muted">{formatDateTime(a.starts_at, tz)}</p>
        </div>
        <span className="text-[13px] text-ink/70" data-sensitive>
          {formatMoney(a.price_cents)}
        </span>
        <StatusBadge status={a.status} />
      </Link>
    </li>
  );
}

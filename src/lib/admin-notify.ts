import "server-only";
import webpush from "web-push";
import { createServiceClient } from "@/lib/supabase/admin";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { SITE_URL } from "@/lib/env";

import type { AdminNotificationKind } from "@/lib/notification-kinds";

export type { AdminNotificationKind };

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/**
 * Chaves do Web Push (VAPID). Usa as variáveis VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY se existirem;
 * senão gera um par na primeira vez e guarda no banco (tabela sem acesso pelo navegador).
 */
export async function getVapidKeys(): Promise<VapidKeys> {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPub && envPriv) return { publicKey: envPub, privateKey: envPriv };
  const db = createServiceClient();
  const read = async () => {
    const { data } = await db.from("app_secrets").select("value").eq("key", "vapid_keys").maybeSingle();
    return data ? (JSON.parse(data.value as string) as VapidKeys) : null;
  };
  const existing = await read();
  if (existing) return existing;
  const generated = webpush.generateVAPIDKeys();
  await db.from("app_secrets").insert({ key: "vapid_keys", value: JSON.stringify(generated) });
  // Em caso de corrida, vale o que ficou gravado primeiro.
  return (await read()) ?? generated;
}

/** Registra o aviso no painel e envia para os aparelhos que aceitaram notificações daquele tipo. */
export async function notifyAdmins(
  businessId: string,
  n: { kind: AdminNotificationKind; title: string; body: string; url?: string | null },
  opts: { onlyUserId?: string } = {},
): Promise<{ stored: boolean; sent: number; failed: number }> {
  const db = createServiceClient();
  const url = n.url && n.url.startsWith("/admin") ? n.url : "/admin";
  let stored = false;
  if (n.kind !== "test") {
    const { error } = await db
      .from("admin_notifications")
      .insert({ business_id: businessId, kind: n.kind, title: n.title.slice(0, 120), body: n.body.slice(0, 300), url });
    stored = !error;
  }
  let query = db.from("push_subscriptions").select("id, endpoint, p256dh, auth, kinds, failed_count").eq("business_id", businessId);
  if (opts.onlyUserId) query = query.eq("user_id", opts.onlyUserId);
  const { data: subs } = await query;
  const targets = (subs ?? []).filter((s) => n.kind === "test" || (s.kinds as string[]).includes(n.kind));
  if (!targets.length) return { stored, sent: 0, failed: 0 };

  const keys = await getVapidKeys();
  const payload = JSON.stringify({ title: n.title, body: n.body, url, tag: `${n.kind}-${Date.now()}` });
  let sent = 0;
  let failed = 0;
  await Promise.all(
    targets.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } }, payload, {
          TTL: 60 * 60 * 24,
          urgency: "high",
          vapidDetails: { subject: SITE_URL.startsWith("https://") ? SITE_URL : "mailto:contato@exemplo.com.br", publicKey: keys.publicKey, privateKey: keys.privateKey },
        });
        sent++;
        await db.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failed_count: 0 }).eq("id", s.id);
      } catch (e) {
        failed++;
        const status = (e as { statusCode?: number }).statusCode;
        // 404/410: o aparelho cancelou a permissão ou a inscrição expirou.
        if (status === 404 || status === 410 || (s.failed_count as number) >= 9) await db.from("push_subscriptions").delete().eq("id", s.id);
        else await db.from("push_subscriptions").update({ failed_count: (s.failed_count as number) + 1 }).eq("id", s.id);
        console.error(`[push] falha ${status ?? ""}:`, e instanceof Error ? e.message.slice(0, 200) : e);
      }
    }),
  );
  return { stored, sent, failed };
}

/** Avisos de eventos de agendamento feitos pela cliente (site, link de gerenciamento). */
export async function notifyAppointmentEvent(
  appointmentId: string,
  kind: "booking" | "reschedule" | "cancel" | "deposit_informed" | "deposit_paid" | "deposit_expired",
) {
  const db = createServiceClient();
  const { data: a } = await db
    .from("appointments")
    .select("id, business_id, starts_at, service_name, deposit_status, deposit_cents, client:clients(full_name), business:businesses(timezone)")
    .eq("id", appointmentId)
    .maybeSingle();
  if (!a) return;
  const client = (a.client as unknown as { full_name: string } | null)?.full_name ?? "Cliente";
  const tz = (a.business as unknown as { timezone: string } | null)?.timezone ?? "America/Sao_Paulo";
  const when = `${formatDate(a.starts_at as string, tz).slice(0, 5)} às ${formatTime(a.starts_at as string, tz)}`;
  const service = a.service_name as string;
  const texts = {
    booking: {
      title: "Novo agendamento 💛",
      body: `${client} · ${service} · ${when}${a.deposit_status === "aguardando" ? ` · sinal de ${formatMoney(a.deposit_cents as number)} pendente` : ""}`,
    },
    reschedule: { title: "Agendamento remarcado", body: `${client} remarcou ${service} para ${when}` },
    cancel: { title: "Agendamento cancelado", body: `${client} cancelou ${service} de ${when}` },
    deposit_informed: {
      title: "Cliente informou o Pix do sinal",
      body: `${client} disse que pagou o sinal de ${formatMoney(a.deposit_cents as number)} (${service}, ${when}). Confira e confirme no painel.`,
    },
    deposit_expired: {
      title: "Horário liberado: sinal não pago",
      body: `${client} não pagou o sinal de ${formatMoney(a.deposit_cents as number)} no prazo (${service}, ${when}). O agendamento foi cancelado e o horário liberado.`,
    },
    deposit_paid: {
      title: "Sinal pago pela InfinitePay ✅",
      body: `${client} pagou o sinal de ${formatMoney(a.deposit_cents as number)} (${service}, ${when}). Horário confirmado automaticamente.`,
    },
  }[kind];
  // "deposit_paid" usa o mesmo tipo de aviso do sinal (mesma preferência de notificação).
  const pushKind = kind === "deposit_paid" ? "deposit_informed" : kind === "deposit_expired" ? "cancel" : kind;
  await notifyAdmins(a.business_id as string, { kind: pushKind, ...texts, url: `/admin/agenda/${a.id}` });
}

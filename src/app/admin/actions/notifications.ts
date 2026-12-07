"use server";

import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/admin";
import { getVapidKeys, notifyAdmins } from "@/lib/admin-notify";
import { ALL_DEVICE_KINDS, type DeviceNotificationKind } from "@/lib/notification-kinds";
import type { ActionResult } from "@/lib/action";

export interface PanelNotification {
  id: number;
  kind: string;
  title: string;
  body: string;
  url: string;
  created_at: string;
}

const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : "Erro." });

/** Últimos avisos e quantos ainda não foram vistos por esta usuária. */
export async function listNotificationsAction(limit = 15): Promise<ActionResult<{ items: PanelNotification[]; unread: number }>> {
  try {
    const ctx = await assertAdmin();
    const n = Math.min(Math.max(Math.trunc(limit) || 15, 1), 100);
    const [{ data: items, error }, { data: state }] = await Promise.all([
      ctx.supabase
        .from("admin_notifications")
        .select("id, kind, title, body, url, created_at")
        .eq("business_id", ctx.business.id)
        .order("created_at", { ascending: false })
        .limit(n),
      ctx.supabase.from("admin_notification_state").select("last_seen_at").eq("user_id", ctx.userId).eq("business_id", ctx.business.id).maybeSingle(),
    ]);
    if (error) return { ok: false, error: "Não foi possível carregar os avisos." };
    let q = ctx.supabase.from("admin_notifications").select("id", { count: "exact", head: true }).eq("business_id", ctx.business.id);
    if (state?.last_seen_at) q = q.gt("created_at", state.last_seen_at);
    const { count } = await q;
    return { ok: true, data: { items: (items ?? []) as PanelNotification[], unread: Math.min(count ?? 0, 99) } };
  } catch (e) {
    return fail(e);
  }
}

/** Marca todos os avisos como vistos (zera o número do sininho). */
export async function markNotificationsSeenAction(): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    const { error } = await ctx.supabase
      .from("admin_notification_state")
      .upsert({ user_id: ctx.userId, business_id: ctx.business.id, last_seen_at: new Date().toISOString() }, { onConflict: "user_id,business_id" });
    if (error) return { ok: false, error: "Não foi possível marcar como visto." };
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function getVapidPublicKeyAction(): Promise<ActionResult<string>> {
  try {
    await assertAdmin();
    const keys = await getVapidKeys();
    return { ok: true, data: keys.publicKey };
  } catch (e) {
    return fail(e);
  }
}

const subSchema = z.object({
  endpoint: z.string().url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(40).max(200), auth: z.string().min(10).max(100) }),
});
const kindsSchema = z.array(z.enum(ALL_DEVICE_KINDS as [DeviceNotificationKind, ...DeviceNotificationKind[]])).max(10);

/** Guarda a inscrição deste aparelho para receber notificações. */
export async function savePushSubscriptionAction(sub: unknown, userAgent: string, kinds?: string[]): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    const parsed = subSchema.safeParse(sub);
    if (!parsed.success) return { ok: false, error: "Este navegador enviou uma inscrição inválida." };
    const k = kindsSchema.safeParse(kinds ?? ALL_DEVICE_KINDS);
    // O mesmo aparelho pode ter sido usado por outra conta antes: a inscrição passa a ser desta usuária.
    await createServiceClient().from("push_subscriptions").delete().eq("endpoint", parsed.data.endpoint).neq("user_id", ctx.userId);
    const { error } = await ctx.supabase.from("push_subscriptions").upsert(
      {
        business_id: ctx.business.id,
        user_id: ctx.userId,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        kinds: k.success ? k.data : ALL_DEVICE_KINDS,
        user_agent: userAgent.slice(0, 300),
        failed_count: 0,
      },
      { onConflict: "endpoint" },
    );
    if (error) return { ok: false, error: "Não foi possível ativar neste aparelho." };
    return { ok: true, message: "Notificações ativadas neste aparelho." };
  } catch (e) {
    return fail(e);
  }
}

export async function removePushSubscriptionAction(endpoint: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    await ctx.supabase.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", ctx.userId);
    return { ok: true, message: "Notificações desativadas neste aparelho." };
  } catch (e) {
    return fail(e);
  }
}

/** Situação deste aparelho (se está inscrito e quais avisos recebe). */
export async function getDeviceSubscriptionAction(endpoint: string): Promise<ActionResult<{ kinds: string[] } | null>> {
  try {
    const ctx = await assertAdmin();
    const { data } = await ctx.supabase.from("push_subscriptions").select("kinds").eq("endpoint", endpoint).eq("user_id", ctx.userId).maybeSingle();
    return { ok: true, data: data ? { kinds: data.kinds as string[] } : null };
  } catch (e) {
    return fail(e);
  }
}

export async function updateDeviceKindsAction(endpoint: string, kinds: string[]): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    const k = kindsSchema.safeParse(kinds);
    if (!k.success) return { ok: false, error: "Escolha inválida." };
    const { error } = await ctx.supabase.from("push_subscriptions").update({ kinds: k.data }).eq("endpoint", endpoint).eq("user_id", ctx.userId);
    if (error) return { ok: false, error: "Não foi possível salvar." };
    return { ok: true, message: "Preferências salvas." };
  } catch (e) {
    return fail(e);
  }
}

/** Envia uma notificação de teste para os aparelhos desta usuária. */
export async function sendTestNotificationAction(): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    const r = await notifyAdmins(
      ctx.business.id,
      { kind: "test", title: "Teste de notificação 💛", body: "Pronto! Os avisos do studio vão chegar assim neste aparelho.", url: "/admin/notificacoes" },
      { onlyUserId: ctx.userId },
    );
    if (r.sent > 0) return { ok: true, message: `Enviada para ${r.sent} aparelho(s). Deve aparecer em instantes.` };
    if (r.failed > 0) return { ok: false, error: "O envio falhou. Desative e ative de novo neste aparelho." };
    return { ok: false, error: "Nenhum aparelho ativado ainda. Toque em “Ativar neste aparelho” primeiro." };
  } catch (e) {
    return fail(e);
  }
}

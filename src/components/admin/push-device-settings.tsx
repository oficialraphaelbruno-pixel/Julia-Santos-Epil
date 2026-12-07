"use client";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { BellOff, BellRing, Loader2, Send, Smartphone } from "lucide-react";
import {
  getDeviceSubscriptionAction,
  getVapidPublicKeyAction,
  removePushSubscriptionAction,
  savePushSubscriptionAction,
  sendTestNotificationAction,
  updateDeviceKindsAction,
} from "@/app/admin/actions/notifications";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ALL_DEVICE_KINDS, NOTIFICATION_KINDS } from "@/lib/notification-kinds";

type Support = "checking" | "ok" | "ios-browser" | "unsupported";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/admin/" });
}

/** Ativar/desativar as notificações do painel neste aparelho (celular ou computador). */
export function PushDeviceSettings() {
  const [support, setSupport] = useState<Support>("checking");
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [kinds, setKinds] = useState<string[]>(ALL_DEVICE_KINDS);
  const [pending, start] = useTransition();

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const has = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!has) {
      setSupport(ios && !standalone ? "ios-browser" : "unsupported");
      return;
    }
    setSupport("ok");
    setPermission(Notification.permission);
    (async () => {
      const reg = await navigator.serviceWorker.getRegistration("/admin/");
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) return;
      const r = await getDeviceSubscriptionAction(sub.endpoint);
      if (r.ok && r.data) {
        setEndpoint(sub.endpoint);
        setKinds(r.data.kinds);
      } else if (r.ok) {
        // Inscrito no navegador mas não no banco (ex.: outra conta): registra de novo para esta.
        const s = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent);
        if (s.ok) setEndpoint(sub.endpoint);
      }
    })().catch(() => undefined);
  }, []);

  const enable = () =>
    start(async () => {
      try {
        const perm = await Notification.requestPermission();
        setPermission(perm);
        if (perm !== "granted") {
          toast.error("A permissão foi negada. Libere as notificações deste site nas configurações do navegador.");
          return;
        }
        const key = await getVapidPublicKeyAction();
        if (!key.ok || !key.data) {
          toast.error(key.ok ? "Erro ao preparar as notificações." : key.error);
          return;
        }
        const reg = await registration();
        await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key.data) });
        const r = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent, kinds);
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        setEndpoint(sub.endpoint);
        toast.success("Notificações ativadas neste aparelho 💛");
      } catch (e) {
        toast.error(e instanceof Error ? `Não foi possível ativar: ${e.message}` : "Não foi possível ativar.");
      }
    });

  const disable = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/admin/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe().catch(() => undefined);
      }
      setEndpoint(null);
      toast.success("Notificações desativadas neste aparelho.");
    });

  const test = () =>
    start(async () => {
      const r = await sendTestNotificationAction();
      if (r.ok) toast.success(r.message ?? "Enviada.");
      else toast.error(r.error);
    });

  const toggleKind = (key: string, on: boolean) => {
    const next = on ? Array.from(new Set([...kinds, key])) : kinds.filter((k) => k !== key);
    setKinds(next);
    if (endpoint)
      start(async () => {
        const r = await updateDeviceKindsAction(endpoint, next);
        if (!r.ok) toast.error(r.error);
      });
  };

  if (support === "checking") return <p className="text-sm text-muted">Verificando este aparelho…</p>;

  if (support === "ios-browser")
    return (
      <div className="rounded-xl bg-ivory p-4 text-[14px] leading-relaxed" data-testid="push-ios-ajuda">
        <p className="font-medium">No iPhone, as notificações funcionam pelo app instalado:</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink/80">
          <li>Abra o painel no <strong>Safari</strong>.</li>
          <li>Toque em <strong>Compartilhar</strong> (quadrado com seta) → <strong>Adicionar à Tela de Início</strong>.</li>
          <li>Abra o painel pelo ícone novo na tela do iPhone e volte aqui em <strong>Notificações</strong>.</li>
        </ol>
        <p className="mt-2 text-[13px] text-muted">É preciso iOS 16.4 ou mais recente.</p>
      </div>
    );

  if (support === "unsupported")
    return <p className="rounded-xl bg-ivory p-4 text-[14px]">Este navegador não aceita notificações. Use o Chrome, Edge, Firefox ou Safari atualizado.</p>;

  return (
    <div className="space-y-4" data-testid="push-config">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`flex items-center gap-2 text-sm font-medium ${endpoint ? "text-emerald-700" : "text-ink/70"}`} data-testid="push-status">
          <Smartphone className="size-4" />
          {endpoint ? "Ativadas neste aparelho" : permission === "denied" ? "Bloqueadas neste navegador" : "Desativadas neste aparelho"}
        </span>
      </div>
      {permission === "denied" && !endpoint ? (
        <p className="rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900">
          As notificações deste site estão bloqueadas. Toque no cadeado ao lado do endereço do site → <strong>Permissões</strong> → <strong>Notificações: Permitir</strong>, e depois
          volte aqui.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {endpoint ? (
          <>
            <Button size="sm" onClick={test} disabled={pending} data-testid="push-testar">
              {pending ? <Loader2 className="animate-spin" /> : <Send />} Enviar notificação de teste
            </Button>
            <Button size="sm" variant="ghost" onClick={disable} disabled={pending}>
              <BellOff /> Desativar neste aparelho
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={enable} disabled={pending || permission === "denied"} data-testid="push-ativar">
            {pending ? <Loader2 className="animate-spin" /> : <BellRing />} Ativar neste aparelho
          </Button>
        )}
      </div>
      <div className="rounded-xl border border-line p-4">
        <p className="mb-2 text-[13px] font-medium text-ink/80">Avisar neste aparelho quando:</p>
        <div className="space-y-2.5">
          {NOTIFICATION_KINDS.map((k) => (
            <label key={k.key} className="flex items-center justify-between gap-3 text-[14px]">
              {k.label}
              <Switch checked={kinds.includes(k.key)} onCheckedChange={(v) => toggleKind(k.key, v)} disabled={pending} aria-label={k.label} />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

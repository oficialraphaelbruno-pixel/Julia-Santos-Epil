"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellRing, CalendarCheck2, CalendarX2, MessageCircleHeart, RefreshCcw, Settings2, Wallet } from "lucide-react";
import { listNotificationsAction, markNotificationsSeenAction, type PanelNotification } from "@/app/admin/actions/notifications";
import { cn } from "@/lib/utils";

const ICON: Record<string, typeof Bell> = {
  booking: CalendarCheck2,
  reschedule: RefreshCcw,
  cancel: CalendarX2,
  deposit_informed: Wallet,
  lead: MessageCircleHeart,
};

export function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "ontem" : `há ${d} dias`;
}

/** Sininho do painel: mostra os avisos recentes e quantos ainda não foram vistos. */
export function NotificationBell({ align = "left" }: { align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PanelNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await listNotificationsAction(12).catch(() => null);
    if (r?.ok && r.data) {
      setItems(r.data.items);
      setUnread(r.data.unread);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next) {
      await load();
      if (unread > 0 || items.length) {
        markNotificationsSeenAction().catch(() => undefined);
        setUnread(0);
      }
    }
  };

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={toggle}
        className="relative grid size-9 place-items-center rounded-full text-ink/60 transition hover:bg-ivory hover:text-ink"
        aria-label={unread ? `Avisos: ${unread} novo(s)` : "Avisos"}
        aria-expanded={open}
        data-testid="sininho"
      >
        {unread ? <BellRing className="size-[19px] text-gold-deep" /> : <Bell className="size-[19px]" />}
        {unread ? (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-[18px] text-white" data-testid="sininho-contador">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          className={cn(
            "absolute top-11 z-50 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line bg-white shadow-lift",
            align === "right" ? "right-0" : "left-0",
          )}
          role="dialog"
          aria-label="Avisos"
          data-testid="sininho-lista"
        >
          <div className="flex items-center justify-between border-b border-line/70 px-4 py-3">
            <p className="font-display text-[16px]">Avisos</p>
            <Link href="/admin/notificacoes" onClick={() => setOpen(false)} className="flex items-center gap-1 text-[12px] text-gold-deep hover:underline">
              <Settings2 className="size-3.5" /> Notificações no celular
            </Link>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {!loaded ? <p className="px-4 py-6 text-center text-sm text-muted">Carregando…</p> : null}
            {loaded && !items.length ? (
              <p className="px-4 py-6 text-center text-sm text-muted">Nenhum aviso ainda. Quando uma cliente agendar, remarcar, cancelar ou avisar do Pix, aparece aqui.</p>
            ) : null}
            {items.map((n) => {
              const Icon = ICON[n.kind] ?? Bell;
              return (
                <Link key={n.id} href={n.url} onClick={() => setOpen(false)} className="flex gap-3 border-b border-line/50 px-4 py-3 last:border-0 hover:bg-ivory/70">
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-ivory text-gold">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-medium text-ink">{n.title}</span>
                    <span className="block text-[12.5px] leading-snug text-ink/70">{n.body}</span>
                    <span className="mt-0.5 block text-[11px] text-muted">{timeAgo(n.created_at)}</span>
                  </span>
                </Link>
              );
            })}
          </div>
          <Link href="/admin/notificacoes" onClick={() => setOpen(false)} className="block border-t border-line/70 px-4 py-2.5 text-center text-[12.5px] text-gold-deep hover:bg-ivory/70">
            Ver todos os avisos
          </Link>
        </div>
      ) : null}
    </div>
  );
}

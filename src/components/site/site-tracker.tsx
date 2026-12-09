"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** Envia visitas e cliques (Agendar, WhatsApp, Instagram) para os Insights do painel. Anônimo. */
function send(k: string, p: string, r?: string) {
  try {
    const body = JSON.stringify({ k, p, r });
    if (navigator.sendBeacon?.(`/api/track`, new Blob([body], { type: "text/plain" }))) return;
    void fetch(`/api/track`, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" } });
  } catch {
    /* sem rede: ignora */
  }
}

export function SiteTracker() {
  const pathname = usePathname();
  const first = useRef(true);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    const full = pathname + window.location.search;
    send("pageview", full, first.current ? document.referrer : undefined);
    first.current = false;
  }, [pathname]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (window.location.pathname.startsWith("/admin")) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      const href = a?.getAttribute("href") ?? "";
      if (!href) return;
      const here = window.location.pathname;
      if (/\/agendar\/[^/?#]+(?!\/consultar)/.test(href) && !/\/consultar/.test(href) && !here.startsWith("/agendar")) send("booking_click", here);
      else if (/wa\.me|api\.whatsapp\.com|whatsapp:/.test(href)) send("whatsapp_click", here);
      else if (/instagram\.com/.test(href)) send("instagram_click", here);
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);

  return null;
}

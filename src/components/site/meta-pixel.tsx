"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CONSENT_EVENT, CONSENT_KEY, loadPixel, PIXEL_ID, pixelAllowed, pixelTrack } from "@/lib/pixel";

export function MetaPixel() {
  const pathname = usePathname();
  const [ask, setAsk] = useState(false);
  const [consent, setConsent] = useState<string | null>(null);

  useEffect(() => {
    if (!PIXEL_ID) return;
    const again = () => setAsk(true);
    window.addEventListener(CONSENT_EVENT, again);
    const saved = window.localStorage.getItem(CONSENT_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a escolha salva só existe no navegador
    setConsent(saved);
    setAsk(!saved);
    return () => window.removeEventListener(CONSENT_EVENT, again);
  }, []);

  const allowed = Boolean(PIXEL_ID && pathname && typeof window !== "undefined" && pixelAllowed(pathname, window.location.search));

  useEffect(() => {
    if (consent !== "sim" || !pathname || !pixelAllowed(pathname, window.location.search)) return;
    loadPixel();
    pixelTrack("PageView");
  }, [pathname, consent]);

  useEffect(() => {
    if (!PIXEL_ID) return;
    const onClick = (e: MouseEvent) => {
      const href = (e.target as HTMLElement | null)?.closest?.("a")?.getAttribute("href") ?? "";
      if (/wa\.me|api\.whatsapp\.com|whatsapp:/.test(href)) pixelTrack("Contact");
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);

  function choose(value: "sim" | "nao") {
    window.localStorage.setItem(CONSENT_KEY, value);
    setConsent(value);
    setAsk(false);
    // Recusou depois de ter aceitado: recarrega para tirar o código da Meta da página.
    if (value === "nao" && window.fbq) window.location.reload();
  }

  if (!ask || !allowed) return null;
  return (
    <div role="dialog" aria-label="Cookies" className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-md rounded-2xl border border-line bg-white p-4 text-sm text-ink shadow-lift">
      <p>
        Podemos usar cookies de publicidade para saber se os nossos anúncios funcionam? <Link href="/privacidade" className="underline">Saiba mais</Link>
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => choose("nao")} className="h-11 rounded-full border border-line" data-testid="cookies-nao">
          Recusar
        </button>
        <button type="button" onClick={() => choose("sim")} className="h-11 rounded-full bg-gold-dark font-medium text-white" data-testid="cookies-sim">
          Aceitar
        </button>
      </div>
    </div>
  );
}

/** Link do rodapé para mudar a escolha. */
export function CookieChoiceLink() {
  if (!PIXEL_ID) return null;
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(CONSENT_EVENT))} className="underline">
      Cookies
    </button>
  );
}

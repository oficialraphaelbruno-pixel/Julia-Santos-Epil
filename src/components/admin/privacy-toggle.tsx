"use client";

import { useSyncExternalStore } from "react";
import { Eye, EyeOff } from "lucide-react";

/** Chave no navegador: o modo "dados ocultos" continua ao recarregar a página. */
export const PRIVACY_KEY = "painel-privacidade";
const EVENT = "painel-privacidade";

function read() {
  return document.getElementById("painel-root")?.getAttribute("data-privacy") === "on";
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/**
 * Olhinho (como no app do banco): esconde números e nomes marcados com
 * data-sensitive em todo o painel, para mostrar o sistema em reuniões sem expor dados.
 * O estado fica no #painel-root (aplicado antes da página aparecer, pelo layout).
 */
export function PrivacyToggle() {
  const hidden = useSyncExternalStore(subscribe, read, () => false);

  function toggle() {
    const next = !read();
    document.getElementById("painel-root")?.setAttribute("data-privacy", next ? "on" : "off");
    try {
      localStorage.setItem(PRIVACY_KEY, next ? "on" : "off");
    } catch {
      /* navegador sem armazenamento: vale só até recarregar */
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={hidden}
      aria-label={hidden ? "Mostrar os dados" : "Esconder os dados"}
      title={hidden ? "Mostrar os dados" : "Esconder os dados"}
      data-testid="privacy-toggle"
      className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-2 text-[13px] font-medium text-ink/80 shadow-soft transition hover:border-champagne"
    >
      {hidden ? <EyeOff className="size-4 text-gold" /> : <Eye className="size-4 text-gold" />}
      {hidden ? "Mostrar dados" : "Esconder dados"}
    </button>
  );
}

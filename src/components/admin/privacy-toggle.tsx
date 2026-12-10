"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/** Chave no navegador: o modo "dados ocultos" continua ao recarregar a página. */
export const PRIVACY_KEY = "painel-privacidade";

/**
 * Olhinho (como no app do banco): esconde números e nomes marcados com
 * data-sensitive no painel, para mostrar o sistema em reuniões sem expor dados.
 */
export function PrivacyToggle() {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem(PRIVACY_KEY) === "on");
    } catch {
      /* navegador sem armazenamento: começa visível */
    }
  }, []);

  function toggle() {
    const next = !hidden;
    setHidden(next);
    document.getElementById("painel-root")?.setAttribute("data-privacy", next ? "on" : "off");
    try {
      localStorage.setItem(PRIVACY_KEY, next ? "on" : "off");
    } catch {
      /* ignora */
    }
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

/**
 * Pixel da Meta. Só existe se NEXT_PUBLIC_META_PIXEL_ID estiver definido e só carrega depois do "Aceitar".
 * Vale apenas nas páginas públicas abaixo: telas com link pessoal (agendamento, retorno, pagamento...) ficam fora.
 */
export const PIXEL_ID = /^\d{5,20}$/.test(process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "") ? process.env.NEXT_PUBLIC_META_PIXEL_ID! : null;
export const CONSENT_KEY = "cookies-anuncios";
export const CONSENT_EVENT = "cookies-anuncios-rever";

const PAGES = [/^\/$/, /^\/agendar\/[^/]+$/, /^\/quiz(\/[^/]+)?$/, /^\/(duvidas|fidelidade|vale-presente|privacidade|termos|mel)$/];
const SAFE_PARAMS = /^(utm_[a-z]+|fbclid|cupom)$/;

export function pixelAllowed(pathname: string, search: string) {
  return PAGES.some((p) => p.test(pathname)) && [...new URLSearchParams(search).keys()].every((k) => SAFE_PARAMS.test(k));
}

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue: unknown[]; loaded?: boolean; version?: string; disablePushState?: boolean; push?: unknown };

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/** Envia um evento, sem nenhum dado da cliente. Sem consentimento o fbq nem existe. */
export function pixelTrack(event: string, custom = false) {
  if (typeof window === "undefined" || !window.fbq) return;
  if (!pixelAllowed(window.location.pathname, window.location.search)) return;
  window.fbq(custom ? "trackCustom" : "track", event);
}

export function loadPixel() {
  if (!PIXEL_ID || window.fbq) return;
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  } as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  fbq.disablePushState = true; // sem contagem automática ao trocar de tela
  window.fbq = window._fbq = fbq;
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(s);
  fbq("set", "autoConfig", false, PIXEL_ID); // não lê botões nem campos de formulário
  fbq("init", PIXEL_ID);
}

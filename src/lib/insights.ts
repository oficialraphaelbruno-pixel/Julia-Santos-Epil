/** Regras puras dos Insights do site (testáveis, sem acesso ao banco). */

export type SiteEventKind = "pageview" | "booking_click" | "whatsapp_click" | "instagram_click";
export type TrafficSource = "direto" | "instagram" | "google" | "whatsapp" | "facebook" | "tiktok" | "outro";

export const SOURCE_LABEL: Record<TrafficSource, string> = {
  direto: "Digitou o endereço / link direto",
  instagram: "Instagram",
  google: "Google",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  tiktok: "TikTok",
  outro: "Outros sites",
};

const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp\/|preview|headless|lighthouse|pingdom|uptime|curl|wget|python|axios|node-fetch|vercel/i;

export function isBot(ua: string | null | undefined) {
  return !ua || BOT_RE.test(ua);
}

export function deviceOf(ua: string | null | undefined): "celular" | "computador" {
  return /mobi|android|iphone|ipad/i.test(ua ?? "") ? "celular" : "computador";
}

/** Caminho sem dados pessoais: tira parâmetros e troca tokens por um nome genérico. */
export function cleanPath(raw: string): string | null {
  let p = (raw ?? "").split("?")[0].split("#")[0];
  if (!p.startsWith("/") || p.startsWith("/admin") || p.startsWith("/api") || p.startsWith("/_next")) return null;
  p = p.replace(/^\/agendamento\/[^/]+/, "/agendamento").replace(/\/+$/, "") || "/";
  return p.slice(0, 200);
}

/** De onde a pessoa veio: ?utm_source / ?origem do link ou o site anterior. */
export function sourceOf(path: string, referrer: string | null | undefined, siteHost: string): TrafficSource {
  let tag = "";
  try {
    const u = new URL(path, "https://x.local");
    tag = (u.searchParams.get("utm_source") ?? u.searchParams.get("origem") ?? u.searchParams.get("ref") ?? "").toLowerCase();
  } catch {
    /* caminho inválido */
  }
  let host = "";
  try {
    host = referrer ? new URL(referrer).hostname.toLowerCase() : "";
  } catch {
    host = "";
  }
  const probe = `${tag} ${host}`;
  if (/instagram|^ig\b|l\.instagram/.test(probe)) return "instagram";
  if (/whatsapp|wa\.me|^wa\b/.test(probe)) return "whatsapp";
  if (/facebook|fb\.|^fb\b/.test(probe)) return "facebook";
  if (/tiktok/.test(probe)) return "tiktok";
  if (/google/.test(probe)) return "google";
  if (!host || host === siteHost || host.endsWith(`.${siteHost}`)) return tag ? "outro" : "direto";
  return "outro";
}

export function pageLabel(path: string): string {
  if (path === "/") return "Página inicial";
  if (/^\/agendar\/[^/]+\/consultar/.test(path)) return "Consultar agendamento";
  if (path.startsWith("/agendar")) return "Página de agendamento";
  if (path.startsWith("/agendamento")) return "Meu agendamento (link da cliente)";
  if (path.startsWith("/duvidas")) return "Dúvidas frequentes";
  if (path.startsWith("/quiz")) return "Quiz da pele";
  if (path.startsWith("/pos-atendimento")) return "Pós-atendimento";
  if (path.startsWith("/pagamento")) return "Pagamento do sinal";
  if (path.startsWith("/privacidade")) return "Política de Privacidade";
  if (path.startsWith("/termos")) return "Termos de Uso";
  return path;
}

/** Variação em % (null quando não há base de comparação). */
export function changePct(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

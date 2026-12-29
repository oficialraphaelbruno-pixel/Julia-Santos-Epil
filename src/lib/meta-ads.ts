import "server-only";
import type { InsightRow } from "@/lib/meta-ads-metrics";

/**
 * Relatórios da conta de anúncios (só leitura, permissão ads_read). O token fica somente na variável
 * de ambiente da Vercel e vai no cabeçalho, nunca no endereço nem no navegador.
 */
export function metaAdsConfig() {
  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  const account = process.env.META_AD_ACCOUNT_ID?.trim().replace(/^act_/, "");
  return token && account && /^\d+$/.test(account) ? { token, account } : null;
}

const BASE = () => `${process.env.META_GRAPH_BASE ?? "https://graph.facebook.com"}/${process.env.META_GRAPH_VERSION ?? "v27.0"}`;
const FIELDS = "spend,impressions,reach,inline_link_clicks,actions";

async function get<T>(path: string, params: Record<string, string>, token: string): Promise<T[]> {
  const res = await fetch(`${BASE()}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const body = (await res.json().catch(() => null)) as { data?: T[]; error?: { message?: string; code?: number } } | null;
  if (!res.ok || !body?.data) throw new Error(body?.error?.message ?? `Resposta ${res.status} da Meta`);
  return body.data;
}

export interface Ad {
  id: string;
  name: string;
  preview_shareable_link?: string;
}

export async function loadAdReport(period: string) {
  const cfg = metaAdsConfig();
  if (!cfg) return { state: "off" as const };
  const act = `act_${cfg.account}`;
  try {
    const [total, campaigns, ads] = await Promise.all([
      get<InsightRow>(`${act}/insights`, { fields: FIELDS, date_preset: period }, cfg.token),
      get<InsightRow>(`${act}/insights`, { fields: `campaign_name,${FIELDS}`, date_preset: period, level: "campaign", limit: "50" }, cfg.token),
      get<Ad>(`${act}/ads`, { fields: "name,preview_shareable_link", effective_status: '["ACTIVE"]', limit: "25" }, cfg.token),
    ]);
    return { state: "ok" as const, account: cfg.account, total: total[0], campaigns, ads };
  } catch (e) {
    console.error("[anuncios]", e instanceof Error ? e.message : e);
    return { state: "error" as const, message: e instanceof Error ? e.message : "Falha ao falar com a Meta" };
  }
}

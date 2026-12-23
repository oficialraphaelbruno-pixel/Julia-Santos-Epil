/** Histórico de campanhas na aba E-mails: agrupa o registro de envios por campanha e por dia. */
import { SCHEDULED_CAMPAIGNS, type CampaignKey } from "@/lib/campaign-calendar";
import { formatDate, formatTime } from "@/lib/format";

export const CAMPAIGN_NAMES: Record<string, string> = {
  indicacao_campanha: "Indique uma amiga",
  campanha_fidelidade: "Cartão fidelidade",
  campanha_vale_presente: "Vale-presente",
  retorno: "Convite de retorno",
  retorno_quiz: "Retorno: quiz",
  retorno_final: "Retorno: mensagem final",
};

const SCHEDULED_TEMPLATE: Record<CampaignKey, string> = {
  indicacao: "indicacao_campanha",
  fidelidade: "campanha_fidelidade",
  vale_presente: "campanha_vale_presente",
};

export interface SentLog {
  template: string;
  status: "sent" | "failed" | "skipped";
  recipient: string | null;
  created_at: string;
}

export interface CampaignRun {
  template: string;
  name: string;
  date: string;
  time: string;
  sent: string[];
  failed: string[];
}

/** Recebe o registro do mais novo para o mais antigo. */
export function groupCampaignRuns(logs: SentLog[], tz: string): CampaignRun[] {
  const runs = new Map<string, CampaignRun>();
  for (const l of logs) {
    const name = CAMPAIGN_NAMES[l.template];
    if (!name) continue;
    const date = formatDate(l.created_at, tz);
    const key = `${l.template}|${date}`;
    const run = runs.get(key) ?? { template: l.template, name, date, time: "", sent: [], failed: [] };
    run.time = formatTime(l.created_at, tz); // fica com o horário do primeiro envio do dia
    if (l.recipient) (l.status === "sent" ? run.sent : run.failed).push(l.recipient);
    runs.set(key, run);
  }
  return [...runs.values()];
}

/** Campanhas com data que ainda vão sair. */
export function upcomingCampaigns(today: string, logs: SentLog[]) {
  return SCHEDULED_CAMPAIGNS.filter((c) => c.date >= today && !logs.some((l) => l.template === SCHEDULED_TEMPLATE[c.key] && l.status === "sent")).map((c) => ({
    name: CAMPAIGN_NAMES[SCHEDULED_TEMPLATE[c.key]],
    date: c.date,
  }));
}

/** Histórico de campanhas na aba E-mails: agrupa o registro de envios por campanha e por dia. */
import { SCHEDULED_CAMPAIGNS, type CampaignKey } from "@/lib/campaign-calendar";
import { formatDate, formatTime } from "@/lib/format";
import { nextBirthdaySteps } from "@/lib/birthday-plan";
import { SEASONAL_OFFERS } from "@/lib/seasonal-content";

export const CAMPAIGN_NAMES: Record<string, string> = {
  indicacao_campanha: "Indique uma amiga",
  campanha_fidelidade: "Cartão fidelidade",
  campanha_vale_presente: "Vale-presente",
  campanha_fim_de_ano_2026: "Agradecimento de fim de ano",
  campanha_convite_2027: "Convite agenda 2027",
  aniversario_mes: "Aniversário: é o seu mês",
  aniversario_semana: "Aniversário: é a sua semana",
  aniversario_followup: "Aniversário: último lembrete",
  ...Object.fromEntries(Object.entries(SEASONAL_OFFERS).map(([code, o]) => [`campanha_oferta_${code}`, `Oferta: ${o.name}`])),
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
  track_id?: string | null;
  opened_at?: string | null;
  clicked_at?: string | null;
}

export interface Recipient {
  email: string;
  /** null = envio sem medição */
  opened: boolean | null;
  clicked: boolean;
}

export interface CampaignRun {
  template: string;
  name: string;
  date: string;
  time: string;
  sent: Recipient[];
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
    if (l.recipient) {
      if (l.status === "sent") run.sent.push({ email: l.recipient, opened: l.track_id ? Boolean(l.opened_at) : null, clicked: Boolean(l.clicked_at) });
      else run.failed.push(l.recipient);
    }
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

/** Ofertas das datas do ano (cupons ativos no painel) que ainda vão sair. */
export function upcomingOffers(today: string, coupons: { code: string; valid_from: string | null }[]) {
  return coupons
    .filter((c) => c.code in SEASONAL_OFFERS && c.valid_from && c.valid_from > today)
    .map((c) => ({ name: CAMPAIGN_NAMES[`campanha_oferta_${c.code}`], date: c.valid_from! }));
}

/** Aniversários que saem nos próximos 60 dias, somados por tipo e data. */
export function upcomingBirthdays(today: string, birthdays: string[]) {
  const count = new Map<string, { name: string; date: string; people: number }>();
  for (const b of birthdays) {
    for (const s of nextBirthdaySteps(b, today)) {
      const key = `${s.step}|${s.date}`;
      const item = count.get(key) ?? { name: CAMPAIGN_NAMES[`aniversario_${s.step}`], date: s.date, people: 0 };
      item.people++;
      count.set(key, item);
    }
  }
  return [...count.values()].sort((a, b) => a.date.localeCompare(b.date));
}

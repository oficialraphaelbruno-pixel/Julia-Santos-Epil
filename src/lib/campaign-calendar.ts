/** Campanhas com data marcada (e-mail). Saem no disparo diário, uma vez por cliente. */
export const SCHEDULED_CAMPAIGNS = [
  { key: "indicacao", date: "2026-12-23" },
  { key: "fidelidade", date: "2027-01-02" },
  { key: "vale_presente", date: "2027-01-15" },
] as const;

export type CampaignKey = (typeof SCHEDULED_CAMPAIGNS)[number]["key"];

/** Vencem no dia marcado e valem por mais 3 dias, caso o disparo falhe. */
export function dueCampaigns(today: string): CampaignKey[] {
  const day = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86400000;
  return SCHEDULED_CAMPAIGNS.filter((c) => day(today) >= day(c.date) && day(today) - day(c.date) <= 3).map((c) => c.key);
}

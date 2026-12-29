/** Números de anúncios da Meta (API de Insights). Funções puras. */
export interface InsightRow {
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  inline_link_clicks?: string;
  actions?: { action_type: string; value: string }[];
}

/** Conversa iniciada por mensagem (WhatsApp, Direct ou Messenger), atribuída em até 7 dias. */
export const CONVERSATION_ACTION = "onsite_conversion.messaging_conversation_started_7d";

/**
 * Agendamento concluído no site (evento Schedule do Pixel). A Meta devolve o mesmo evento com mais de um nome:
 * usamos o primeiro encontrado, sem somar, para não contar em dobro.
 */
export const SCHEDULE_ACTIONS = ["schedule_total", "schedule_website", "offsite_conversion.fb_pixel_schedule"];

export function adNumbers(r: InsightRow | undefined) {
  const spend = Number(r?.spend ?? 0);
  const clicks = Number(r?.inline_link_clicks ?? 0);
  const conversations = Number(r?.actions?.find((a) => a.action_type === CONVERSATION_ACTION)?.value ?? 0);
  const schedule = SCHEDULE_ACTIONS.map((type) => r?.actions?.find((a) => a.action_type === type)).find(Boolean);
  const bookings = Number(schedule?.value ?? 0);
  return {
    spendCents: Math.round(spend * 100),
    impressions: Number(r?.impressions ?? 0),
    reach: Number(r?.reach ?? 0),
    clicks,
    conversations,
    bookings,
    costPerBookingCents: bookings ? Math.round((spend * 100) / bookings) : null,
    costPerConversationCents: conversations ? Math.round((spend * 100) / conversations) : null,
    costPerClickCents: clicks ? Math.round((spend * 100) / clicks) : null,
  };
}

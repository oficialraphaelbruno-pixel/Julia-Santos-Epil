/** Situações dos pedidos de contato feitos pela assistente (follow-up). */
export type LeadStatus = "novo" | "contatado" | "agendou" | "sem_interesse";
export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  novo: "Novo",
  contatado: "Contatado",
  agendou: "Agendou",
  sem_interesse: "Sem interesse",
};

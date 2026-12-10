import { renderTemplate, type Templates } from "@/lib/templates";

export type WhatsTemplate = "confirmacao" | "lembrete" | "cancelamento" | "reagendamento" | "personalizada" | "sinal" | "orientacoes_pre" | "orientacoes_pos";

export const TEMPLATE_LABEL: Record<WhatsTemplate, string> = {
  confirmacao: "Enviar confirmação",
  lembrete: "Enviar lembrete",
  cancelamento: "Avisar cancelamento",
  reagendamento: "Avisar reagendamento",
  personalizada: "Enviar mensagem",
  sinal: "Cobrar sinal",
  orientacoes_pre: "Orientações pré",
  orientacoes_pos: "Orientações pós",
};

export interface TemplateData {
  nome: string;
  servico?: string;
  startsAt?: string;
  tz?: string;
  empresa: string;
  linkGerenciar?: string;
  sinal?: string;
  pix?: string;
  orientacoes?: string;
}

export function buildMessage(template: WhatsTemplate, d: TemplateData, custom?: Templates | null): string {
  if (template === "personalizada") return `Olá, ${d.nome.trim().split(/\s+/)[0]}! ✨`;
  return renderTemplate(template, { nome: d.nome, servico: d.servico, startsAt: d.startsAt, tz: d.tz, empresa: d.empresa, link: d.linkGerenciar, sinal: d.sinal, pix: d.pix, orientacoes: d.orientacoes }, custom);
}

/**
 * Link oficial do WhatsApp (api.whatsapp.com/send). Apenas abre a conversa; o
 * envio é feito manualmente. Não usamos wa.me com texto: o redirecionamento do
 * wa.me estraga os emojis (aparecem como um losango com "?") no WhatsApp Web/Desktop.
 */
export function whatsappLink(phoneE164: string, message?: string) {
  const digits = phoneE164.replace(/\D/g, "");
  const base = `https://api.whatsapp.com/send?phone=${digits}`;
  return message ? `${base}&text=${encodeURIComponent(message)}` : base;
}

/** Compartilhar um texto pelo WhatsApp (a pessoa escolhe o contato). */
export function whatsappShareLink(text: string) {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

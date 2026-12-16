import { formatMoney } from "@/lib/format";

/** Regras do Programa de Fidelidade em frases curtas (painel, site, Mel e Termos). */
export function loyaltyRuleLines(r: { required: number; rewardName: string; rewardValueCents: number; validDays: number | null; startDate: string }) {
  const [y, m, d] = r.startDate.split("-");
  return [
    `A cada ${r.required} atendimentos concluídos a partir de ${d}/${m}/${y}, você ganha 1 ${r.rewardName} de presente no ${r.required + 1}º atendimento (valor de ${formatMoney(r.rewardValueCents)}).`,
    "Cada atendimento concluído vale 1 carimbo, mesmo com vários procedimentos no mesmo dia. Cancelamentos e faltas não contam.",
    `O presente vale num agendamento que inclua a ${r.rewardName} (sozinha, junto com outros procedimentos ou dentro de um combo): o valor dela é descontado.${r.validDays ? ` Ele vale por ${r.validDays} dias depois de completar o cartão.` : ""}`,
    "O presente não junta com cupom de desconto no mesmo agendamento, mas junta com o desconto de indicação.",
    "O atendimento em que o presente é usado não conta carimbo: o cartão recomeça no atendimento seguinte.",
    "Para usar e acompanhar o cartão, agende com o mesmo WhatsApp e e-mail do seu cadastro. Se o agendamento com presente for cancelado, o presente volta para você.",
  ];
}

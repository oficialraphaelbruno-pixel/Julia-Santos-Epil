/** E-mails que anunciam os cupons das datas do ano. Descontos e datas vêm sempre do cupom no painel. */
import { bonusConditionText, hasBonus, type CouponBonusFields } from "@/lib/coupon-bonus";

export const SEASONAL_OFFERS = {
  CARNAVAL: { name: "Carnaval", subject: "Pele pronta para o Carnaval ✨", title: "O Carnaval está chegando", intro: "Que tal se cuidar antes da folia?" },
  MULHER: { name: "Mês da Mulher", subject: "Março é todo seu 🌷", title: "Mês da Mulher", intro: "Este mês é para lembrar que o seu momento de cuidado merece um lugar na agenda." },
  MAE: { name: "Mês das Mães", subject: "Mês das Mães: um tempo só seu 💛", title: "Mês das Mães", intro: "Quem cuida de todo mundo também merece ser cuidada. Separe um tempinho para você." },
  AMOR: { name: "Dia dos Namorados", subject: "Para chegar linda no Dia dos Namorados 💛", title: "Dia dos Namorados", intro: "Para você se sentir bem com você mesma, com ou sem par." },
  PELE: { name: "Cuidado com a pele", subject: "Um carinho a mais com a sua pele ✨", title: "Mês de cuidar da pele", intro: "Que tal reservar um momento de atenção para a sua pele?" },
  CLIENTE: { name: "Semana do Cliente", subject: "Semana do Cliente: obrigada por estar aqui 💛", title: "Semana do Cliente", intro: "Obrigada pela confiança. Preparei um mimo para agradecer." },
  ROSA: { name: "Outubro Rosa", subject: "Outubro Rosa: cuide de você 🎀", title: "Outubro Rosa", intro: "Outubro é um lembrete de carinho e atenção com você. Mantenha os seus exames em dia e reserve também um momento de autocuidado." },
  BLACK: { name: "Black Friday", subject: "Black Friday no studio ✨", title: "Black Friday", intro: "Chegou a semana de aproveitar." },
  NATAL: { name: "Natal", subject: "Chegue linda nas festas 🎄", title: "Natal está chegando", intro: "Antes das festas, que tal um momento só seu? Os horários de dezembro costumam ser disputados, vale se programar." },
} as const;

export type OfferCode = keyof typeof SEASONAL_OFFERS;

export interface SeasonalCoupon extends CouponBonusFields {
  code: string;
  valid_from: string | null;
  valid_until: string | null;
  once_per_client: boolean;
  service_ids: string[] | null;
}

const dayNumber = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86400000;

/** Sai no dia em que o cupom começa (e até 3 dias depois, caso o disparo falhe). */
export function offerDue(c: Pick<SeasonalCoupon, "code" | "valid_from" | "valid_until">, today: string) {
  if (!(c.code in SEASONAL_OFFERS) || !c.valid_from || !c.valid_until || today > c.valid_until) return false;
  const passed = dayNumber(today) - dayNumber(c.valid_from);
  return passed >= 0 && passed <= 3;
}

export function offerSentence(c: SeasonalCoupon, serviceNames: string[]) {
  const v = (n: number) => (c.discount_type === "percent" ? `${n}%` : `R$ ${(n / 100).toFixed(2).replace(".", ",")}`);
  const where = serviceNames.length ? ` em ${serviceNames.join(" ou ")}` : "";
  const extra = c.combo_discount_value
    ? ` e ${c.combo_discount_value}% em combos`
    : hasBonus(c)
      ? `, ou ${v(c.bonus_discount_value!)} ${bonusConditionText(c)}`
      : "";
  const until = c.valid_until!.split("-").reverse().join("/");
  return `Use o cupom ${c.code} e ganhe ${v(c.discount_value)} de desconto${where}${extra}. Vale até ${until}${c.once_per_client ? ", uma vez por cliente" : ""}.`;
}

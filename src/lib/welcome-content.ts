/** Texto do e-mail de boas-vindas (primeiro agendamento). Só fatos do site e do painel. */
export interface WelcomeData {
  firstName: string;
  /** Desconto da amiga e de quem indicou, já formatados ("10%"). null = programa desligado. */
  referral: { friend: string | null; reward: string; validDays: number | null } | null;
  loyalty: { visits: number; rewardName: string; validDays: number | null; startDate: string } | null;
  whatsapp: string | null;
  today: string;
}

export function welcomeSubject(firstName: string) {
  return `Que bom ter você aqui, ${firstName}! 💛`;
}

export function welcomeMessage(d: WelcomeData) {
  const parts = [
    `Seja muito bem-vinda, ${d.firstName}! Fico feliz por você ter escolhido o studio para o seu momento de cuidado.`,
    "Por aqui você encontra:\n✨ um espaço acolhedor, pensado para você se sentir confortável, respeitada e valorizada;\n✨ atendimento exclusivo para mulheres, com privacidade;\n✨ carinho e atenção com você e com a sua autoestima.",
  ];
  if (d.referral) {
    parts.push(
      `💌 Indique uma amiga\n${d.referral.friend ? `Ela ganha ${d.referral.friend} no primeiro agendamento e v` : "V"}ocê ganha ${d.referral.reward} depois que ela for atendida${d.referral.validDays ? ` (válido por ${d.referral.validDays} dias)` : ""}. O seu link pessoal está no botão abaixo.`,
    );
  }
  if (d.loyalty) {
    const from = d.today < d.loyalty.startDate ? `A partir de ${d.loyalty.startDate.split("-").reverse().join("/")}, cada` : "Cada";
    parts.push(
      `🌸 Cartão Fidelidade\n${from} atendimento concluído vale 1 carimbo. Com ${d.loyalty.visits} carimbos, você ganha 1 ${d.loyalty.rewardName} de presente${d.loyalty.validDays ? `, para usar em até ${d.loyalty.validDays} dias` : ""}.`,
    );
  }
  parts.push(`Ficou com alguma dúvida? ${d.whatsapp ? `Chame no WhatsApp ${d.whatsapp} ou pergunte` : "Pergunte"} para a Mel, a nossa assistente no site.`);
  parts.push("Até breve!\nCom carinho,\nJulia Santos");
  return parts.join("\n\n");
}

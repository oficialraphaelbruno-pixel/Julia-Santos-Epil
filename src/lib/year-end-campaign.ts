/** Agradecimento de fim de ano (envio único em 31/12/2026). Sem oferta e, a pedido do studio, sem link de descadastro. */
export const YEAR_END_DATE = "2026-12-31";
export const YEAR_END_TEMPLATE = "campanha_fim_de_ano_2026";

/** Primeiro nome com inicial maiúscula; "Maria" leva o segundo nome. */
export function greetingName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  const take = parts[0]?.toLowerCase() === "maria" && parts[1] && parts[1].length > 2 ? 2 : 1;
  return parts
    .slice(0, take)
    .map((p) => p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1).toLocaleLowerCase("pt-BR"))
    .join(" ");
}

export function yearEndMessage(name: string) {
  return {
    subject: `Obrigada por 2026, ${name}! ✨`,
    title: `Oi, ${name}!`,
    message:
      "Antes de o ano virar, eu quero te agradecer. Muito obrigada por ter confiado no meu trabalho em 2026. Cada atendimento foi muito especial para mim.\n\nPara 2027, estou preparando tudo com muito carinho no studio e trabalhando para trazer novidades, para te atender cada vez melhor.\n\nQue o seu ano novo venha com saúde, paz e muitos motivos para sorrir. A agenda de janeiro já está aberta, e espero te receber muitas vezes em 2027! 💛\n\nCom carinho,\nJulia",
    cta: "Agendar meu horário para 2027",
  };
}

/**
 * Convite de 02/01/2027, aprovado pelo studio, para três clientes específicas que não marcaram
 * receber novidades. Envio único, com botão para ativar as novidades.
 */
export const INVITE_DATE = "2027-01-02";
export const INVITE_TEMPLATE = "campanha_convite_2027";
export const INVITE_CLIENT_IDS = ["937bf708-7e24-4eaf-a160-5b805b46bbeb", "a1262804-fd00-4699-aaae-9e681c511717", "3d3737c1-3d22-4a5c-9c8a-64b1c4b3843e"];

export function inviteMessage(name: string) {
  return {
    subject: `${name}, a agenda de 2027 já está aberta 💛`,
    title: `Oi, ${name}!`,
    message:
      "Passando só para te contar que a agenda de 2027 já está aberta.\n\nE vem muita novidade no studio:\n\n• Cartão fidelidade: a partir de 02/01/2027, a cada 6 atendimentos, o 7º tem Virilha Completa de presente (válido por 30 dias).\n• Vale-presente: para presentear quem você gosta.\n• Indicação: sua amiga ganha 10% no primeiro horário e, depois que ela for atendida, você ganha 15% no seu próximo (válido por 30 dias).\n\nSe quiser ficar por dentro, é só ativar as novidades no botão abaixo.\n\nCom carinho,\nJulia",
    cta: "Quero receber as novidades",
    secondary: "Agendar meu horário",
  };
}

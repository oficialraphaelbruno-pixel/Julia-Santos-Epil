/**
 * Links de apoio que uma resposta do FAQ (ou da Mel) pode indicar.
 * Só páginas que existem de verdade no site — a IA escolhe um destes, nunca inventa URL.
 */
export const FAQ_LINK_KEYS = [
  "descontos",
  "novidades",
  "pagamento",
  "cuidados_pre",
  "cuidados_pos",
  "agendar",
  "consultar",
  "termos",
  "privacidade",
  "instagram",
  "whatsapp",
] as const;
export type FaqLinkKey = (typeof FAQ_LINK_KEYS)[number];

export const FAQ_LINK_LABEL: Record<FaqLinkKey, string> = {
  descontos: "Regras de descontos e cupons",
  novidades: "Receber cupons por e-mail",
  pagamento: "Pagamento e sinal",
  cuidados_pre: "Cuidados antes da epilação",
  cuidados_pos: "Cuidados depois da epilação",
  agendar: "Agendar meu horário",
  consultar: "Consultar meu agendamento",
  termos: "Termos de uso",
  privacidade: "Política de privacidade",
  instagram: "Instagram do studio",
  whatsapp: "Falar no WhatsApp",
};

/** Para que serve cada link (vai para a IA escolher o certo). */
export const FAQ_LINK_HINT: Record<FaqLinkKey, string> = {
  descontos: "como funcionam cupons, descontos e promoções",
  novidades: "inscrição para receber cupons e novidades por e-mail",
  pagamento: "sinal, Pix, cartão, formas de pagamento",
  cuidados_pre: "como se preparar antes da epilação",
  cuidados_pos: "cuidados depois da epilação",
  agendar: "fazer um agendamento pelo site",
  consultar: "consultar, remarcar ou cancelar um agendamento já feito",
  termos: "termos de uso do site e regras gerais",
  privacidade: "dados pessoais, LGPD, privacidade",
  instagram: "fotos, resultados, novidades no Instagram",
  whatsapp: "falar diretamente com a dona",
};

export function isFaqLinkKey(v: unknown): v is FaqLinkKey {
  return typeof v === "string" && (FAQ_LINK_KEYS as readonly string[]).includes(v);
}

/** Endereço do link. Retorna null quando o studio não tem aquilo (ex.: sem Instagram). */
export function faqLinkHref(
  key: FaqLinkKey,
  ctx: { slug: string; instagramUrl?: string | null; whatsappHref?: string | null },
): string | null {
  switch (key) {
    case "descontos":
      return "/duvidas#descontos";
    case "novidades":
      return "/duvidas#novidades";
    case "pagamento":
      return "/duvidas#pagamento";
    case "cuidados_pre":
      return "/duvidas#pre";
    case "cuidados_pos":
      return "/duvidas#pos";
    case "agendar":
      return `/agendar/${ctx.slug}`;
    case "consultar":
      return `/agendar/${ctx.slug}/consultar`;
    case "termos":
      return "/termos";
    case "privacidade":
      return "/privacidade";
    case "instagram":
      return ctx.instagramUrl || null;
    case "whatsapp":
      return ctx.whatsappHref || null;
  }
}

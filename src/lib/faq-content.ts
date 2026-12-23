/**
 * Conteúdo do FAQ e conhecimento da assistente.
 * Regra do projeto: nada é inventado. As respostas automáticas são montadas
 * só com o que está cadastrado no painel (serviços, regras do agendamento,
 * endereço); o resto vem das perguntas escritas pela dona.
 */
import { loyaltyRuleLines } from "@/lib/loyalty-text";
import { formatDuration, formatMoney } from "@/lib/format";
import { formatPixKey, PIX_KEY_TYPE_LABEL } from "@/lib/pix";
import { businessAddress, type AddressFields } from "@/lib/address";

export const FAQ_CATEGORIES = [
  { key: "pre", label: "Antes da epilação", short: "Antes" },
  { key: "pos", label: "Depois da epilação", short: "Depois" },
  { key: "pagamento", label: "Pagamento e sinal", short: "Pagamento" },
  { key: "agendamento", label: "Agendamento, cancelamento e remarcação", short: "Agendamento" },
  { key: "outros", label: "Outras dúvidas", short: "Outras" },
] as const;
export type FaqCategory = (typeof FAQ_CATEGORIES)[number]["key"];
export const FAQ_CATEGORY_LABEL: Record<FaqCategory, string> = Object.fromEntries(FAQ_CATEGORIES.map((c) => [c.key, c.label])) as Record<
  FaqCategory,
  string
>;

export interface FaqItem {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  sort_order: number;
  published: boolean;
  /** Link de apoio (página real do site), ver faq-links.ts. */
  link_key?: string | null;
}

export interface FaqService {
  id?: string;
  name: string;
  price_cents: number;
  duration_minutes: number;
  description: string | null;
  pre_care_text: string | null;
  post_care_text: string | null;
}

/** Como os descontos funcionam no site (fatos do sistema, sem valores inventados). */
export const DISCOUNT_FACTS = [
  "- Os cupons e descontos do studio são enviados por e-mail para quem se inscreve para receber as novidades, e às vezes chegam por um link de divulgação.",
  "- Para usar um cupom: ao agendar pelo site, na revisão, preencha “Tem um cupom de desconto?” com o código. O desconto aparece antes de confirmar.",
  "- Quem abre um link de cupom já chega com o desconto aplicado no agendamento.",
  "- Cada cupom tem regras próprias (validade, procedimentos, valor mínimo e, em geral, uso uma vez por cliente). Se o cupom não valer, o site avisa na hora.",
  "- Vale um cupom por agendamento, e ele não soma com desconto de indicação, presente do Cartão Fidelidade nem vale-presente.",
];

export interface FaqSettings {
  online_enabled: boolean;
  deposit_enabled: boolean;
  deposit_percent: number;
  deposit_deadline_hours: number;
  pix_key: string | null;
  pix_key_type: string | null;
  pix_holder_name: string | null;
  pix_bank: string | null;
  deposit_instructions: string | null;
  cancellation_policy: string | null;
  allow_client_cancel: boolean;
  cancel_min_hours: number;
  allow_client_reschedule: boolean;
  reschedule_min_hours: number;
  /** "infinitepay": sinal por Pix ou cartão com confirmação automática. */
  deposit_provider?: string | null;
  /** Pix ativo no link da InfinitePay; false = link só para cartão e Pix direto na chave. */
  infinitepay_pix?: boolean | null;
}

export interface FaqBusiness extends AddressFields {
  name: string;
  whatsapp_phone: string | null;
  instagram_url: string | null;
  business_hours_note: string | null;
  maps_url: string | null;
}

/** Resposta automática: gerada dos dados do painel (a dona edita na tela indicada em `source`). */
export interface AutoAnswer {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  source: string;
}

export function instagramHandle(url: string | null | undefined) {
  if (!url) return null;
  const h = url.replace(/[?#].*$/, "").replace(/\/$/, "").split("/").pop();
  return h ? `@${h.replace(/^@/, "")}` : null;
}

export function autoAnswers(business: FaqBusiness, settings: FaqSettings | null): AutoAnswer[] {
  const out: AutoAnswer[] = [];
  if (settings) {
    if (settings.deposit_enabled) {
      const parts = [
        settings.deposit_provider === "infinitepay"
          ? `Para garantir o seu horário, é pedido um sinal de ${settings.deposit_percent}% do valor do procedimento, pago por Pix ou cartão de crédito. No Pix não há acréscimo; no cartão (à vista ou parcelado) a taxa da InfinitePay é acrescentada e fica por conta da cliente.`
          : `Para garantir o seu horário, é pedido um sinal de ${settings.deposit_percent}% do valor do procedimento, pago por Pix.`,
        `Depois de agendar, o horário fica reservado por até ${settings.deposit_deadline_hours}h aguardando o pagamento do sinal.`,
        settings.deposit_provider === "infinitepay"
          ? settings.infinitepay_pix
            ? "O sinal faz parte do valor do atendimento. No final do agendamento aparece o botão “Pagar sinal agora”: o pagamento é feito em ambiente seguro da InfinitePay e o horário é confirmado automaticamente, sem precisar enviar comprovante."
            : "O sinal faz parte do valor do atendimento. No final do agendamento aparecem o QR Code e o Pix copia e cola (é só enviar o comprovante pelo WhatsApp) e o botão “Pagar sinal com cartão”, em ambiente seguro da InfinitePay, que confirma o horário automaticamente."
          : "O sinal faz parte do valor do atendimento. A chave Pix e os dados para pagamento aparecem no final do agendamento e no e-mail de confirmação.",
      ];
      if (settings.deposit_instructions?.trim()) parts.push(settings.deposit_instructions.trim());
      out.push({ id: "auto-sinal", category: "pagamento", question: "Como funciona o pagamento do sinal?", answer: parts.join("\n\n"), source: "Agendamento Online" });
    } else {
      out.push({
        id: "auto-sinal",
        category: "pagamento",
        question: "Preciso pagar algo para agendar?",
        answer: "Não. O agendamento online não pede pagamento antecipado.",
        source: "Agendamento Online",
      });
    }
    if (settings.online_enabled) {
      out.push({
        id: "auto-como-agendar",
        category: "agendamento",
        question: "Como faço para agendar?",
        answer:
          "Pelo próprio site, no botão “Agendar”: escolha o procedimento, a data e um horário livre, e informe nome, WhatsApp e e-mail. Não é preciso criar conta. Ao final, você recebe a confirmação por e-mail com um link para consultar, remarcar ou cancelar o seu horário.",
        source: "Agendamento Online",
      });
    }
    const policy = settings.cancellation_policy?.trim();
    const rules: string[] = [];
    if (settings.allow_client_reschedule) rules.push(`remarcar pelo link do agendamento com pelo menos ${settings.reschedule_min_hours}h de antecedência`);
    if (settings.allow_client_cancel) rules.push(`cancelar pelo link do agendamento com pelo menos ${settings.cancel_min_hours}h de antecedência`);
    if (policy || rules.length) {
      out.push({
        id: "auto-cancelamento",
        category: "agendamento",
        question: "Posso cancelar ou remarcar?",
        answer: policy || `Sim. Você pode ${rules.join(" e ")}.`,
        source: "Agendamento Online",
      });
    }
  }
  const address = businessAddress(business);
  if (address) {
    const hours = business.business_hours_note?.trim();
    out.push({
      id: "auto-endereco",
      category: "outros",
      question: "Onde fica o studio?",
      answer: `${address}${hours ? `\n\nHorários: ${hours}` : ""}`,
      source: "Configurações",
    });
  }
  return out;
}

/** Serviços com orientações de cuidados (antes/depois) cadastradas. */
export function careByService(services: FaqService[], kind: "pre" | "pos") {
  return services
    .map((s) => ({ name: s.name, text: (kind === "pre" ? s.pre_care_text : s.post_care_text)?.trim() ?? "" }))
    .filter((s) => s.text);
}

function couponFacts(list: { code: string; label: string; validUntil: string | null; firstBookingOnly: boolean }[]) {
  const rule = "Nunca invente códigos nem descontos e nunca fale de cupom que ainda não começou.";
  if (!list.length) return `Não há cupom que você possa divulgar hoje. ${rule} Se a pessoa pedir desconto, explique como funciona e ofereça o botão "novidades".`;
  const items = list
    .map((c) => `- ${c.code}: ${c.label}${c.firstBookingOnly ? ", só no primeiro agendamento" : ""}${c.validUntil ? `, até ${c.validUntil.split("-").reverse().join("/")}` : ""}.`)
    .join("\n");
  return `Cupons que valem hoje e que você pode informar (somente estes):\n${items}\n${rule}`;
}

/**
 * Bloco de conhecimento da assistente: tudo o que ela pode usar para responder.
 * A chave Pix entra aqui (a dona autorizou a assistente a informá-la).
 */
export function assistantKnowledge(input: {
  business: FaqBusiness;
  settings: FaqSettings | null;
  services: FaqService[];
  faq: FaqItem[];
  extraInfo: string | null;
  siteUrl: string;
  bookingPath: string;
  referral?: { rewardLabel: string; friendLabel: string | null; validDays: number | null } | null;
  loyalty?: { required: number; rewardName: string; rewardValueCents: number; validDays: number | null; startDate: string } | null;
  /** Cupons públicos que valem HOJE (nunca os futuros). */
  couponsToday?: { code: string; label: string; validUntil: string | null; firstBookingOnly: boolean }[];
  gift?: { validDays: number } | null;
}) {
  const { business, settings, services, faq } = input;
  const lines: string[] = [];
  lines.push(`# Studio\nNome: ${business.name}`);
  const address = businessAddress(business);
  if (address) lines.push(`Endereço: ${address}${business.maps_url ? ` (mapa: ${business.maps_url})` : ""}`);
  if (business.business_hours_note?.trim()) lines.push(`Horários: ${business.business_hours_note.trim()}`);
  if (business.whatsapp_phone) lines.push("WhatsApp: disponível pelo botão “Falar no WhatsApp”.");
  const ig = instagramHandle(business.instagram_url);
  if (ig) lines.push(`Instagram: ${ig}`);
  lines.push(`Agendamento online: ${settings?.online_enabled ? `${input.siteUrl}${input.bookingPath}` : "desativado no momento"}`);
  lines.push(
    "Quem já agendou consulta, remarca ou cancela pelo link recebido no e-mail de confirmação ou na página “Consultar meu agendamento” (botão \"consultar\"), informando o e-mail ou WhatsApp e o nome completo usados no agendamento.",
  );

  lines.push("\n# Procedimentos (preço e duração)");
  for (const s of services) {
    lines.push(`- ${s.name}: ${formatMoney(s.price_cents)}, ${formatDuration(s.duration_minutes)}${s.description ? `. ${s.description.trim()}` : ""}`);
  }

  const pre = careByService(services, "pre");
  if (pre.length) {
    lines.push("\n# Cuidados ANTES da epilação, por procedimento");
    for (const c of pre) lines.push(`## ${c.name}\n${c.text}`);
  }
  const pos = careByService(services, "pos");
  if (pos.length) {
    lines.push("\n# Cuidados DEPOIS da epilação, por procedimento");
    for (const c of pos) lines.push(`## ${c.name}\n${c.text}`);
  }

  if (settings) {
    lines.push("\n# Pagamento e sinal");
    if (settings.deposit_enabled) {
      lines.push(`Sinal de ${settings.deposit_percent}% do valor do procedimento, ${settings.deposit_provider === "infinitepay" ? settings.infinitepay_pix ? "por Pix ou cartão de crédito pelo botão “Pagar sinal agora” (InfinitePay, confirmação automática, sem comprovante; no Pix não há acréscimo, no cartão à vista ou parcelado a taxa da InfinitePay é acrescentada e paga pela cliente)" : "por Pix direto na chave abaixo (QR Code ou copia e cola, sem acréscimo; a cliente envia o comprovante pelo WhatsApp) ou por cartão de crédito pelo botão “Pagar sinal com cartão” (InfinitePay, confirmação automática; à vista ou parcelado, a taxa da InfinitePay é acrescentada e paga pela cliente)" : "por Pix"}. O horário fica reservado por até ${settings.deposit_deadline_hours}h aguardando o sinal. O sinal faz parte do valor do atendimento.`);
      if (settings.pix_key) {
        const type = PIX_KEY_TYPE_LABEL[settings.pix_key_type ?? ""] ?? "Pix";
        lines.push(`Chave Pix (${type}): ${formatPixKey(settings.pix_key, settings.pix_key_type)}`);
        if (settings.pix_holder_name) lines.push(`Favorecida: ${settings.pix_holder_name}`);
        if (settings.pix_bank) lines.push(`Banco: ${settings.pix_bank}`);
      }
      if (settings.deposit_instructions?.trim()) lines.push(settings.deposit_instructions.trim());
    } else {
      lines.push("O agendamento online não pede pagamento antecipado.");
    }
    lines.push("\n# Cancelamento e remarcação");
    if (settings.cancellation_policy?.trim()) lines.push(settings.cancellation_policy.trim());
    if (settings.allow_client_reschedule) lines.push(`Remarcação pelo link do agendamento com pelo menos ${settings.reschedule_min_hours}h de antecedência.`);
    if (settings.allow_client_cancel) lines.push(`Cancelamento pelo link do agendamento com pelo menos ${settings.cancel_min_hours}h de antecedência.`);
  }

  const published = faq.filter((f) => f.published);
  if (published.length) {
    lines.push("\n# Perguntas frequentes (respostas do studio)");
    for (const f of published) lines.push(`P: ${f.question.trim()}\nR: ${f.answer.trim()}${f.link_key ? ` (link: ${f.link_key})` : ""}`);
  }
  lines.push(`\n# Descontos e cupons\n${DISCOUNT_FACTS.join("\n")}\n${couponFacts(input.couponsToday ?? [])}`);
  if (input.gift) {
    lines.push("\n# Vale-presente");
    lines.push(
      `Qualquer pessoa pode comprar em ${input.siteUrl}/vale-presente; quem usa precisa ser mulher. O vale é de procedimentos do site, pago na compra, chega por e-mail e também pode ser baixado em imagem. Vale por ${input.gift.validDays} dias depois do pagamento, e o atendimento precisa ser dentro desse prazo. Para usar, a cliente agenda pelo site e digita o código na revisão. Não soma com cupom e não vira dinheiro. Há 7 dias para desistir da compra, se o vale não tiver sido usado.`,
    );
  }
  if (input.referral) {
    const r = input.referral;
    lines.push("\n# Programa de indicação");
    lines.push(
      `Cada cliente tem um link pessoal de indicação (o botão "indicar" gera o link: ela informa o WhatsApp e o e-mail do cadastro). A amiga indicada precisa ser cliente nova (WhatsApp e e-mail ainda não cadastrados)${r.friendLabel ? ` e ganha ${r.friendLabel} no primeiro agendamento` : ""}. Quando a amiga for atendida, quem indicou ganha ${r.rewardLabel} no próximo agendamento online, aplicado automaticamente ao agendar com o mesmo WhatsApp e e-mail do cadastro${r.validDays ? ` (válido por ${r.validDays} dias)` : ""}. Não acumula com cupom e ninguém indica a si mesma.`,
    );
  }
  if (input.loyalty) {
    lines.push("\n# Programa de Fidelidade (Cartão Fidelidade)");
    for (const l of loyaltyRuleLines(input.loyalty)) lines.push(`- ${l}`);
    lines.push(
      `Para saber quantos carimbos tem e quantos faltam, a cliente usa o botão "fidelidade" (ela informa o WhatsApp e o e-mail do cadastro e vê o cartão na hora) ou a página ${input.siteUrl}/fidelidade. Você não sabe os carimbos de ninguém: nunca diga um número de carimbos por conta própria.`,
    );
  }
  if (input.extraInfo?.trim()) lines.push(`\n# Informações extras\n${input.extraInfo.trim()}`);
  return lines.join("\n");
}

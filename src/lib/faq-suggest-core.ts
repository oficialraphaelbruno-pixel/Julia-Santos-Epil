/** Sugestão de FAQ pela IA: instruções e leitura da resposta (sem acesso a banco). */
import { FAQ_CATEGORIES, type FaqCategory } from "@/lib/faq-content";
import { FAQ_LINK_HINT, FAQ_LINK_KEYS, isFaqLinkKey, type FaqLinkKey } from "@/lib/faq-links";

export type SuggestionStatus = "pronta" | "precisa_info" | "fora_do_tema";

export interface FaqSuggestion {
  status: SuggestionStatus;
  category: FaqCategory;
  question: string;
  answer: string;
  link: FaqLinkKey | null;
  missing: string | null;
}

/** Limite diário de sugestões automáticas (protege o crédito da OpenAI). */
export const SUGGESTIONS_PER_DAY = 40;

const CATS = FAQ_CATEGORIES.map((c) => c.key) as FaqCategory[];

export function suggestionSystemPrompt(knowledge: string, businessName: string) {
  return `Você ajuda a dona do ${businessName} (studio de epilação e estética) a manter o FAQ do site. Uma cliente fez uma pergunta que a assistente virtual não soube responder. Escreva uma entrada de FAQ pronta para publicar.

## Regras
1. Use SOMENTE as informações de "DADOS DO STUDIO". Nunca invente preços, procedimentos, horários, endereço, promoções, códigos de cupom, prazos, resultados ou regras.
2. Decida o "status":
   - "pronta": os dados respondem a pergunta com segurança. Escreva a resposta completa.
   - "precisa_info": falta informação nos dados. Escreva um rascunho com o que já se sabe e marque com [COMPLETAR: ...] o que a dona precisa preencher; explique em "falta", numa frase simples, o que ela precisa informar.
   - "fora_do_tema": pergunta sem relação com o studio, ofensiva, teste ou sem sentido. Resposta vazia.
3. Saúde (gravidez, doenças, alergias, feridas, medicamentos): nunca dê orientação médica. A resposta orienta a falar com a dona pelo WhatsApp antes de agendar; use o link "whatsapp".
4. "pergunta": reescreva a dúvida da cliente como pergunta de FAQ clara e geral (até 120 caracteres), corrigindo a escrita. Ex.: "quero saber sobre desconto" → "Como consigo desconto ou cupom?".
5. "resposta": português do Brasil, tom acolhedor e profissional, direto ao ponto, até 90 palavras, sem apelidos, no máximo 1 emoji. Não escreva URLs nem telefones (o link vai no campo "link").
6. "link": escolha o link de apoio mais útil desta lista, ou null:
${FAQ_LINK_KEYS.map((k) => `   - "${k}": ${FAQ_LINK_HINT[k]}`).join("\n")}
7. "categoria": uma de ${CATS.map((c) => `"${c}"`).join(", ")} (pre = antes da epilação, pos = depois, pagamento, agendamento, outros).

## Formato
Responda APENAS com JSON:
{"status": "pronta", "categoria": "outros", "pergunta": "...", "resposta": "...", "link": "descontos", "falta": null}

## DADOS DO STUDIO
${knowledge}`;
}

/** Valida o JSON da IA. Retorna null se vier fora do formato. */
export function parseSuggestion(raw: unknown): FaqSuggestion | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const status = (["pronta", "precisa_info", "fora_do_tema"] as const).find((s) => s === o.status);
  if (!status) return null;
  const category = (CATS.find((c) => c === o.categoria) ?? "outros") as FaqCategory;
  const question = typeof o.pergunta === "string" ? o.pergunta.trim().slice(0, 200) : "";
  const answer = typeof o.resposta === "string" ? o.resposta.trim().replace(/https?:\/\/\S+/g, "").trim().slice(0, 3000) : "";
  const missing = typeof o.falta === "string" && o.falta.trim() ? o.falta.trim().slice(0, 300) : null;
  if (status !== "fora_do_tema" && (question.length < 3 || !answer)) return null;
  // "pronta" não pode ter marcação de completar
  const fixedStatus: SuggestionStatus = status === "pronta" && /\[COMPLETAR/i.test(answer) ? "precisa_info" : status;
  return { status: fixedStatus, category, question, answer, link: isFaqLinkKey(o.link) ? o.link : null, missing };
}


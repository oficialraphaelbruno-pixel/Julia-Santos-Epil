"use server";

import { z } from "zod";
import { getPublicBusiness } from "@/lib/public-data";
import { checkRateLimit } from "@/lib/rate-limit";
import { findClientByPhoneAndEmail, getLoyaltyRules, loyaltyCardFor, type LoyaltyCard } from "@/lib/loyalty";

const schema = z.object({
  slug: z.string().trim().min(1).max(60),
  phone: z.string().trim().min(8, "Informe seu WhatsApp").max(30),
  email: z.string().trim().toLowerCase().pipe(z.email("Confira o e-mail")),
});

export type LoyaltyCardResult = { ok: true; card: LoyaltyCard } | { ok: false; error: string; notFound?: boolean };

/**
 * "Meu Cartão Fidelidade" (página /fidelidade e Mel): a cliente informa WhatsApp E e-mail do
 * cadastro. Qualquer divergência recebe a mesma resposta (não revela quem é cliente).
 */
export async function loyaltyCardAction(input: z.input<typeof schema>): Promise<LoyaltyCardResult> {
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os dados." };
  if (!(await checkRateLimit("fidelidade-cartao", 8, 600))) return { ok: false, error: "Muitas tentativas. Tente de novo em alguns minutos." };
  const business = await getPublicBusiness(p.data.slug);
  if (!business) return { ok: false, error: "Indisponível no momento." };
  if (!(await getLoyaltyRules(business.id))) return { ok: false, error: "O Programa de Fidelidade não está ativo no momento." };
  const client = await findClientByPhoneAndEmail(business.id, p.data.phone, p.data.email);
  const notFound: LoyaltyCardResult = {
    ok: false,
    notFound: true,
    error: "Não encontrei um cadastro com esse WhatsApp e esse e-mail juntos. Use os mesmos dados do seu agendamento.",
  };
  if (!client) return notFound;
  const card = await loyaltyCardFor(client.id, client.firstName);
  return card ? { ok: true, card } : notFound;
}

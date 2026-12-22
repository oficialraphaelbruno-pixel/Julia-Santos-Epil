"use server";

import { z } from "zod";
import { after } from "next/server";
import { getPublicBusiness } from "@/lib/public-data";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/admin";
import { normalizeBrazilPhone } from "@/lib/phone";
import { getGiftCard, getGiftSettings, newGiftCode } from "@/lib/gift-cards";
import { notifyAdmins } from "@/lib/admin-notify";
import { formatMoney } from "@/lib/format";
import { GIFT_CUSTOM_MAX_CENTS, GIFT_CUSTOM_MIN_CENTS } from "@/lib/gift-themes";
import { zodFieldErrors, type ActionResult } from "@/lib/action";

const orderSchema = z
  .object({
    slug: z.string().trim().min(1).max(60),
    campaignId: z.string().uuid().nullable().optional(),
    kind: z.enum(["valor", "procedimento"]),
    amountCents: z.number().int().optional(),
    serviceId: z.string().uuid().optional().nullable(),
    buyerName: z.string().trim().min(2, "Informe seu nome").max(120),
    buyerEmail: z.string().trim().toLowerCase().pipe(z.email("Confira seu e-mail")),
    buyerPhone: z.string().trim().min(8, "Informe seu WhatsApp").max(30),
    recipientName: z.string().trim().min(2, "Informe o nome de quem vai ganhar").max(120),
    recipientEmail: z.union([z.literal(""), z.string().trim().toLowerCase().pipe(z.email("Confira o e-mail de quem vai ganhar"))]).optional().default(""),
    message: z.string().trim().max(400, "Mensagem muito longa (até 400 caracteres)").optional().default(""),
    terms: z.literal(true, { message: "Aceite as condições do vale-presente" }),
  });

/** Cria o pedido do vale (aguardando pagamento) e devolve o id da página de pagamento. */
export async function createGiftOrderAction(input: z.input<typeof orderSchema>): Promise<ActionResult<{ id: string }>> {
  const p = orderSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Confira os dados.", fieldErrors: zodFieldErrors(p.error.issues) };
  const v = p.data;
  const phone = normalizeBrazilPhone(v.buyerPhone);
  if (!phone) return { ok: false, error: "Confira o WhatsApp (com DDD).", fieldErrors: { buyerPhone: "WhatsApp inválido" } };
  if (!(await checkRateLimit("vale-pedido", 5, 600))) return { ok: false, error: "Muitas tentativas. Tente de novo em alguns minutos." };
  const business = await getPublicBusiness(v.slug);
  if (!business) return { ok: false, error: "Empresa não encontrada." };
  const settings = await getGiftSettings(business.id, business.timezone);
  if (!settings) return { ok: false, error: "O vale-presente não está disponível no momento." };
  const campaign = v.campaignId ? settings.campaigns.find((c) => c.id === v.campaignId) : null;
  if (v.campaignId && !campaign) return { ok: false, error: "Essa campanha não está mais disponível." };
  let amount = 0;
  let serviceId: string | null = null;
  let serviceName: string | null = null;
  if (v.kind === "valor") {
    const free = settings.amounts.length > 0 && (v.amountCents ?? 0) >= GIFT_CUSTOM_MIN_CENTS && (v.amountCents ?? 0) <= GIFT_CUSTOM_MAX_CENTS;
    if (!v.amountCents || (!settings.amounts.includes(v.amountCents) && !free))
      return { ok: false, error: `Escolha um valor entre ${formatMoney(GIFT_CUSTOM_MIN_CENTS)} e ${formatMoney(GIFT_CUSTOM_MAX_CENTS)}.` };
    amount = v.amountCents;
  } else {
    const s = settings.services.find((x) => x.id === v.serviceId);
    if (!s) return { ok: false, error: "Escolha um dos procedimentos do vale." };
    amount = s.price_cents;
    serviceId = s.id;
    serviceName = s.name;
  }
  const db = createServiceClient();
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db
      .from("gift_cards")
      .insert({
        business_id: business.id,
        code: newGiftCode(),
        campaign_id: campaign?.id ?? null,
        theme: campaign?.theme ?? "geral",
        kind: v.kind,
        service_id: serviceId,
        service_name: serviceName,
        amount_cents: amount,
        balance_cents: amount,
        buyer_name: v.buyerName,
        buyer_email: v.buyerEmail,
        buyer_phone: phone,
        recipient_name: v.recipientName,
        recipient_email: v.recipientEmail || null,
        message: v.message,
      })
      .select("id")
      .single();
    if (data) return { ok: true, data: { id: data.id as string } };
    if (error?.code !== "23505") return { ok: false, error: "Não foi possível criar o pedido agora. Tente de novo." };
  }
  return { ok: false, error: "Não foi possível criar o pedido agora. Tente de novo." };
}

/** "Já fiz o Pix": avisa o studio para conferir e liberar o vale. */
export async function informGiftPixAction(id: string): Promise<ActionResult> {
  if (!(await checkRateLimit("vale-pix", 5, 600))) return { ok: false, error: "Aguarde alguns minutos." };
  const g = await getGiftCard(id);
  if (!g || g.status !== "aguardando") return { ok: false, error: "Pedido não encontrado ou já confirmado." };
  if (!g.pix_informed_at) {
    await createServiceClient().from("gift_cards").update({ pix_informed_at: new Date().toISOString() }).eq("id", id);
    after(() =>
      notifyAdmins(g.business_id, {
        kind: "deposit_informed",
        title: "Vale-presente: Pix informado",
        body: `${g.buyer_name.split(" ")[0]} informou o Pix do vale ${g.code}. Confira e libere o vale.`,
        url: `/admin/vale-presente/${g.id}`,
      }).catch(() => undefined),
    );
  }
  return { ok: true, message: "Recebemos seu aviso! Assim que o studio conferir o Pix, o vale é enviado por e-mail. 💛" };
}

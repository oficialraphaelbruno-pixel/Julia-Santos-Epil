"use server";

import { z } from "zod";
import { after } from "next/server";
import { getPublicBusiness } from "@/lib/public-data";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/admin";
import { normalizeBrazilPhone } from "@/lib/phone";
import { getGiftCard, getGiftSettings, newGiftCode } from "@/lib/gift-cards";
import { notifyAdmins } from "@/lib/admin-notify";
import { GIFT_MAX_MINUTES } from "@/lib/gift-themes";
import { zodFieldErrors, type ActionResult } from "@/lib/action";

const orderSchema = z
  .object({
    slug: z.string().trim().min(1).max(60),
    campaignId: z.string().uuid().nullable().optional(),
    serviceIds: z.array(z.string().uuid()).min(1, "Escolha pelo menos um procedimento").max(20),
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
  const chosen = settings.services.filter((s) => v.serviceIds.includes(s.id));
  if (chosen.length !== new Set(v.serviceIds).size) return { ok: false, error: "Escolha procedimentos disponíveis para o vale." };
  if (chosen.reduce((n, s) => n + s.duration_minutes, 0) > GIFT_MAX_MINUTES) return { ok: false, error: "Os procedimentos escolhidos passam de 8 horas. Tire algum para continuar." };
  const amount = chosen.reduce((n, s) => n + s.price_cents, 0);
  if (amount < 1000 || amount > 500000) return { ok: false, error: "O total do vale precisa ficar entre R$ 10,00 e R$ 5.000,00." };
  const db = createServiceClient();
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db
      .from("gift_cards")
      .insert({
        business_id: business.id,
        code: newGiftCode(),
        campaign_id: campaign?.id ?? null,
        theme: campaign?.theme ?? "geral",
        kind: "procedimento",
        service_id: chosen.length === 1 ? chosen[0].id : null,
        service_ids: chosen.map((s) => s.id),
        service_name: chosen.map((s) => s.name).join(" + "),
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

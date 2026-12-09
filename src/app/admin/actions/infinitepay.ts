"use server";

import { assertAdmin } from "@/lib/auth";
import { cleanHandle, createCheckoutLink } from "@/lib/infinitepay";
import { SITE_URL } from "@/lib/env";

export type InfinitePayTestResult =
  | { ok: true; url: string; withKey: boolean; handle: string }
  | { ok: false; error: string };

/**
 * Testa a conexão com a InfinitePay criando um link de R$ 1,00 (não cobra nada
 * sozinho). A API Key fica só no servidor; aqui só dizemos se ela foi aceita.
 */
export async function testInfinitePayAction(rawHandle: string): Promise<InfinitePayTestResult> {
  try {
    await assertAdmin({ owner: true, area: "agendamento" });
    const handle = cleanHandle(rawHandle);
    if (!handle) return { ok: false, error: "Informe a InfiniteTag (ex.: caroline-julia-79y) antes de testar." };
    const withKey = Boolean(process.env.INFINITEPAY_API_KEY?.trim());
    const url = await createCheckoutLink({
      handle,
      orderNsu: crypto.randomUUID(),
      amountCents: 100,
      description: "Teste de conexao - pode estornar",
      redirectUrl: `${SITE_URL}/pagamento/retorno?teste=1`,
      webhookUrl: `${SITE_URL}/api/infinitepay/webhook`,
      validUntil: new Date(Date.now() + 2 * 864e5).toISOString(),
    });
    return { ok: true, url, withKey, handle };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = Number(msg.match(/\/links (\d{3})/)?.[1] ?? 0);
    if (msg.includes("external_checkout_not_enabled"))
      return { ok: false, error: "A InfinitePay respondeu que o Checkout Integrado não está habilitado para essa InfiniteTag. Confira a tag e a opção no app (Vendas → Checkout → Configurações)." };
    if (status === 401 || status === 403)
      return { ok: false, error: "A InfinitePay recusou a API Key: ela precisa ser da mesma conta da InfiniteTag. Gere uma nova no app e troque na Vercel (INFINITEPAY_API_KEY)." };
    if (status === 422 || status === 400) return { ok: false, error: `A InfinitePay não aceitou o pedido de teste (${msg.replace(/^InfinitePay \/links \d+: /, "")}).` };
    if (msg.startsWith("InfinitePay")) return { ok: false, error: `A InfinitePay não criou o link (${msg.replace(/^InfinitePay \/links /, "erro ")}).` };
    return { ok: false, error: "Não foi possível falar com a InfinitePay agora. Tente de novo em instantes." };
  }
}

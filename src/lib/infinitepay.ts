import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";

/**
 * InfinitePay — Checkout Integrado (documentação oficial:
 * https://www.infinitepay.io/checkout-documentacao).
 * - POST /links cria o link de pagamento (Pix ou cartão) do sinal.
 * - O aviso (webhook) não é assinado: todo pagamento é conferido em POST /payment_check.
 * - A API Key (opcional, "inchk_...") fica só na variável de ambiente INFINITEPAY_API_KEY.
 */
const API_BASE = (process.env.INFINITEPAY_API_BASE ?? "https://api.checkout.infinitepay.io").replace(/\/$/, "");

export function cleanHandle(raw: string | null | undefined): string | null {
  const h = (raw ?? "").trim().replace(/^\$/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9_.-]{1,59}$/.test(h) ? h : null;
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const key = process.env.INFINITEPAY_API_KEY?.trim();
  if (key) h["X-Api-Key"] = key;
  return h;
}

async function post(path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

function e164(phone: string | null | undefined): string | undefined {
  const d = (phone ?? "").replace(/\D/g, "");
  if (!d) return undefined;
  return d.startsWith("55") ? `+${d}` : `+55${d}`;
}

/** Só https (ou http local, usado nos testes com a InfinitePay falsa). */
function isSafeUrl(v: string) {
  return /^https:\/\//.test(v) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(v);
}

export async function createCheckoutLink(opts: {
  handle: string;
  orderNsu: string;
  amountCents: number;
  description: string;
  redirectUrl: string;
  webhookUrl: string;
  validUntil?: string | null;
  customer?: { name?: string | null; email?: string | null; phone?: string | null };
}): Promise<string> {
  const body: Record<string, unknown> = {
    handle: opts.handle,
    order_nsu: opts.orderNsu,
    items: [{ quantity: 1, price: opts.amountCents, description: opts.description.slice(0, 120) }],
    redirect_url: opts.redirectUrl,
    webhook_url: opts.webhookUrl,
  };
  const c = opts.customer;
  if (c && (c.name || c.email || c.phone)) {
    body.customer = {
      ...(c.name ? { name: c.name } : {}),
      ...(c.email ? { email: c.email } : {}),
      ...(e164(c.phone) ? { phone_number: e164(c.phone) } : {}),
    };
  }
  // Opções só funcionam com a API Key. Sem ela, o link é criado do jeito padrão.
  if (process.env.INFINITEPAY_API_KEY?.trim()) {
    const options: Record<string, unknown> = {
      single_payment: true,
      payment_methods_enabled: ["credit_card", "pix"],
      assured_installments: 0, // taxa do cartão (à vista ou parcelado) fica com a cliente; Pix sem acréscimo
    };
    if (opts.validUntil && new Date(opts.validUntil).getTime() > Date.now() + 60_000) options.valid_until = new Date(opts.validUntil).toISOString();
    body.options = options;
  }
  const { status, data } = await post("/links", body);
  const url = [data.url, data.link, data.checkout_url, data.payment_url].find((v) => typeof v === "string" && isSafeUrl(v));
  if (status >= 300 || !url) {
    throw new Error(`InfinitePay /links ${status}: ${typeof data.error === "string" ? data.error : typeof data.message === "string" ? data.message : "sem link"}`);
  }
  return url as string;
}

export interface PaymentCheck {
  success: boolean;
  paid: boolean;
  amount: number | null;
  paidAmount: number | null;
  installments: number | null;
  captureMethod: string | null;
}

export async function paymentCheck(opts: { handle: string; orderNsu: string; transactionNsu: string; slug: string }): Promise<PaymentCheck> {
  const { data } = await post("/payment_check", {
    handle: opts.handle,
    order_nsu: opts.orderNsu,
    transaction_nsu: opts.transactionNsu,
    slug: opts.slug,
  });
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
  return {
    success: data.success === true,
    paid: data.paid === true,
    amount: num(data.amount),
    paidAmount: num(data.paid_amount),
    installments: num(data.installments),
    captureMethod: typeof data.capture_method === "string" ? data.capture_method : null,
  };
}

/**
 * Link de pagamento do sinal de um agendamento (cria ou reaproveita).
 * Devolve null quando a InfinitePay não está ligada no painel ou se algo falhar
 * (nesse caso o site continua mostrando o Pix manual).
 */
export async function getDepositCheckoutUrl(appointmentId: string): Promise<string | null> {
  return (await getDepositCheckout(appointmentId)).checkoutUrl;
}

/**
 * Link da InfinitePay + se o Pix está ativo nele. Sem chave Pix cadastrada na conta
 * InfinitePay, o checkout só aceita cartão: o site então mostra o Pix direto na chave.
 */
export async function getDepositCheckout(appointmentId: string): Promise<{ checkoutUrl: string | null; checkoutPix: boolean }> {
  let checkoutPix = false;
  const checkoutUrl = await createOrReuseLink(appointmentId, (pix) => (checkoutPix = pix));
  return { checkoutUrl, checkoutPix: Boolean(checkoutUrl) && checkoutPix };
}

async function createOrReuseLink(appointmentId: string, onPix: (pix: boolean) => void): Promise<string | null> {
  try {
    const db = createServiceClient();
    const { data: a } = await db
      .from("appointments")
      .select("id, business_id, reference_code, service_name, starts_at, status, deposit_cents, deposit_full, deposit_status, client:clients(full_name, email, phone)")
      .eq("id", appointmentId)
      .maybeSingle();
    if (!a || a.deposit_status !== "aguardando" || !(a.status === "pending" || a.status === "confirmed") || a.deposit_cents < 100) return null;
    const { data: s } = await db
      .from("booking_settings")
      .select("deposit_provider, infinitepay_handle, infinitepay_pix")
      .eq("business_id", a.business_id)
      .maybeSingle();
    onPix(Boolean(s?.infinitepay_pix));
    const handle = cleanHandle(s?.infinitepay_handle);
    if (s?.deposit_provider !== "infinitepay" || !handle) return null;

    const { data: existing } = await db
      .from("payment_links")
      .select("url")
      .eq("appointment_id", a.id)
      .eq("status", "aberto")
      .eq("amount_cents", a.deposit_cents)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing?.url) return existing.url;

    const orderNsu = crypto.randomUUID();
    const client = (Array.isArray(a.client) ? a.client[0] : a.client) as { full_name?: string; email?: string; phone?: string } | null;
    const url = await createCheckoutLink({
      handle,
      orderNsu,
      amountCents: a.deposit_cents,
      description: `${a.deposit_full ? "Pagamento" : "Sinal"} - ${a.service_name} (${a.reference_code})`,
      redirectUrl: `${SITE_URL}/pagamento/retorno`,
      webhookUrl: `${SITE_URL}/api/infinitepay/webhook`,
      validUntil: a.starts_at,
      customer: { name: client?.full_name, email: client?.email, phone: client?.phone },
    });
    const { error } = await db.from("payment_links").insert({
      id: orderNsu,
      business_id: a.business_id,
      appointment_id: a.id,
      amount_cents: a.deposit_cents,
      url,
    });
    if (error) throw new Error(error.message);
    return url;
  } catch (e) {
    console.error("[infinitepay] não foi possível criar o link do sinal:", e instanceof Error ? e.message : e);
    return null;
  }
}

export interface ConfirmResult {
  ok: boolean;
  appointmentId?: string;
  newlyPaid?: boolean;
  confirmed?: boolean;
  reason?: string;
}

/** Confere o pagamento na InfinitePay e, se aprovado, marca o sinal como pago. */
export async function confirmInfinitePayPayment(input: {
  orderNsu: string | null | undefined;
  transactionNsu: string | null | undefined;
  slug: string | null | undefined;
  receiptUrl?: string | null;
  captureMethod?: string | null;
}): Promise<ConfirmResult> {
  const orderNsu = (input.orderNsu ?? "").trim();
  const transactionNsu = (input.transactionNsu ?? "").trim().slice(0, 120);
  const slug = (input.slug ?? "").trim().slice(0, 120);
  if (!/^[0-9a-f-]{36}$/i.test(orderNsu) || !transactionNsu || !slug) return { ok: false, reason: "dados incompletos" };

  const db = createServiceClient();
  const { data: link } = await db.from("payment_links").select("id, business_id, appointment_id, amount_cents, status").eq("id", orderNsu).maybeSingle();
  if (!link) return { ok: false, reason: "link não encontrado" };
  if (link.status === "pago") return { ok: true, appointmentId: link.appointment_id, newlyPaid: false, confirmed: false };

  const { data: s } = await db.from("booking_settings").select("infinitepay_handle").eq("business_id", link.business_id).maybeSingle();
  const handle = cleanHandle(s?.infinitepay_handle);
  if (!handle) return { ok: false, reason: "InfiniteTag não configurada" };

  const check = await paymentCheck({ handle, orderNsu, transactionNsu, slug });
  if (!check.success || !check.paid) return { ok: false, reason: "pagamento não confirmado pela InfinitePay" };
  if (check.amount !== null && check.amount < link.amount_cents) return { ok: false, reason: "valor menor que o sinal" };

  const receipt = input.receiptUrl && /^https:\/\//.test(input.receiptUrl) ? input.receiptUrl.slice(0, 500) : null;
  const { data, error } = await db.rpc("infinitepay_mark_paid", {
    p_link_id: link.id,
    p_transaction_nsu: transactionNsu,
    p_slug: slug,
    p_capture_method: check.captureMethod ?? input.captureMethod ?? null,
    p_paid_amount: check.paidAmount ?? check.amount,
    p_installments: check.installments,
    p_receipt_url: receipt,
  });
  if (error) return { ok: false, reason: error.message };
  const row = (data as { appointment_id: string; newly_paid: boolean; confirmed: boolean }[])[0];
  return { ok: true, appointmentId: row.appointment_id, newlyPaid: row.newly_paid, confirmed: row.confirmed };
}

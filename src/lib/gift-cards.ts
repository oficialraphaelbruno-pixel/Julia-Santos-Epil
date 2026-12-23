import "server-only";
import { randomInt } from "node:crypto";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";
import { emailConfig, sendEmail } from "@/lib/email";
import { formatDate, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { cleanHandle, createCheckoutLink, paymentCheck } from "@/lib/infinitepay";
import { giftTheme, type GiftTheme } from "@/lib/gift-themes";
import { notifyAdmins } from "@/lib/admin-notify";

export interface GiftCampaign {
  id: string;
  name: string;
  theme: GiftTheme;
  headline: string;
  default_message: string;
}
export interface GiftSettings {
  enabled: boolean;
  services: { id: string; name: string; price_cents: number; duration_minutes: number }[];
  validDays: number;
  campaigns: GiftCampaign[];
}

/** Configuração pública do vale-presente (null = desligado). Campanhas ativas e dentro do período. */
export const getGiftSettings = cache(async (businessId: string, tz = "America/Sao_Paulo"): Promise<GiftSettings | null> => {
  const db = createServiceClient();
  const { data: s } = await db.from("gift_card_settings").select("enabled, service_ids, valid_days").eq("business_id", businessId).maybeSingle();
  if (!s?.enabled) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const ids = (s.service_ids as string[]) ?? [];
  const [{ data: svcs }, { data: camps }] = await Promise.all([
    ids.length
      ? db.from("services").select("id, name, price_cents, duration_minutes").eq("business_id", businessId).eq("status", "active").in("id", ids).order("sort_order")
      : Promise.resolve({ data: [] as { id: string; name: string; price_cents: number; duration_minutes: number }[] }),
    db
      .from("gift_card_campaigns")
      .select("id, name, theme, headline, default_message, starts_on, ends_on")
      .eq("business_id", businessId)
      .eq("active", true)
      .order("sort_order")
      .order("created_at"),
  ]);
  const campaigns = ((camps ?? []) as (GiftCampaign & { starts_on: string | null; ends_on: string | null })[])
    .filter((c) => (!c.starts_on || c.starts_on <= today) && (!c.ends_on || c.ends_on >= today))
    .map(({ id, name, theme, headline, default_message }) => ({ id, name, theme, headline, default_message }));
  return {
    enabled: true,
    services: (svcs ?? []) as GiftSettings["services"],
    validDays: s.valid_days as number,
    campaigns,
  };
});

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newGiftCode() {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `VP-${part()}-${part()}`;
}

export interface GiftCardRow {
  id: string;
  business_id: string;
  code: string;
  theme: GiftTheme;
  kind: "valor" | "procedimento";
  service_name: string | null;
  amount_cents: number;
  balance_cents: number;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  recipient_name: string;
  recipient_email: string | null;
  message: string;
  status: "aguardando" | "ativo" | "usado" | "cancelado";
  payment_method: string | null;
  paid_at: string | null;
  expires_at: string | null;
  pix_informed_at: string | null;
  refunded_at: string | null;
  refund_cents: number | null;
  email_sent_at: string | null;
  checkout_url: string | null;
  created_at: string;
}
export const GIFT_COLUMNS =
  "id, business_id, code, theme, kind, service_name, amount_cents, balance_cents, buyer_name, buyer_email, buyer_phone, recipient_name, recipient_email, message, status, payment_method, paid_at, expires_at, pix_informed_at, email_sent_at, checkout_url, created_at, refunded_at, refund_cents";

export async function getGiftCard(id: string): Promise<GiftCardRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await createServiceClient().from("gift_cards").select(GIFT_COLUMNS).eq("id", id).maybeSingle();
  return (data as GiftCardRow | null) ?? null;
}

export function giftLabel(g: Pick<GiftCardRow, "kind" | "service_name" | "amount_cents">) {
  return g.kind === "procedimento" && g.service_name ? g.service_name : `Vale de ${formatMoney(g.amount_cents)}`;
}

/** Link de pagamento (cartão) da InfinitePay para o vale (cria ou reaproveita). */
export async function giftCheckoutUrl(g: GiftCardRow): Promise<string | null> {
  if (g.status !== "aguardando") return null;
  if (g.checkout_url) return g.checkout_url;
  const db = createServiceClient();
  const { data: s } = await db.from("booking_settings").select("deposit_provider, infinitepay_handle").eq("business_id", g.business_id).maybeSingle();
  const handle = cleanHandle(s?.infinitepay_handle);
  if (s?.deposit_provider !== "infinitepay" || !handle) return null;
  try {
    const url = await createCheckoutLink({
      handle,
      orderNsu: g.id,
      amountCents: g.amount_cents,
      description: `Vale-presente ${g.code} - ${giftLabel(g)}`,
      redirectUrl: `${SITE_URL}/vale-presente/retorno`,
      webhookUrl: `${SITE_URL}/api/infinitepay/webhook`,
      customer: { name: g.buyer_name, email: g.buyer_email, phone: g.buyer_phone },
    });
    await db.from("gift_cards").update({ checkout_url: url }).eq("id", g.id).is("checkout_url", null);
    return url;
  } catch (e) {
    console.error("[vale-presente] link não criado:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Confere o pagamento do vale na InfinitePay e ativa. null = não é um vale. */
export async function confirmGiftInfinitePay(input: { orderNsu: string | null; transactionNsu: string | null; slug: string | null; receiptUrl?: string | null }) {
  const orderNsu = (input.orderNsu ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(orderNsu)) return null;
  const g = await getGiftCard(orderNsu);
  if (!g) return null;
  if (g.status !== "aguardando") return { ok: true, newlyPaid: false, id: g.id };
  const transactionNsu = (input.transactionNsu ?? "").trim().slice(0, 120);
  const slug = (input.slug ?? "").trim().slice(0, 120);
  if (!transactionNsu || !slug) return { ok: false, newlyPaid: false, id: g.id };
  const db = createServiceClient();
  const { data: s } = await db.from("booking_settings").select("infinitepay_handle").eq("business_id", g.business_id).maybeSingle();
  const handle = cleanHandle(s?.infinitepay_handle);
  if (!handle) return { ok: false, newlyPaid: false, id: g.id };
  const check = await paymentCheck({ handle, orderNsu, transactionNsu, slug });
  if (!check.success || !check.paid || (check.amount !== null && check.amount < g.amount_cents)) return { ok: false, newlyPaid: false, id: g.id };
  const receipt = input.receiptUrl && /^https:\/\//.test(input.receiptUrl) ? input.receiptUrl : null;
  const { data: paid } = await db.rpc("gift_card_mark_paid", {
    p_gift_card_id: g.id,
    p_method: check.captureMethod === "pix" ? "pix" : "cartao_credito",
    p_transaction_nsu: transactionNsu,
    p_receipt_url: receipt,
  });
  return { ok: true, newlyPaid: paid === true, id: g.id };
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
}

/** E-mail com o vale (cartão no tema da campanha). */
export function renderGiftEmail(g: GiftCardRow, business: { name: string; slug: string; logo_url: string | null; whatsapp_phone: string | null; timezone: string }, forBuyer: boolean) {
  const t = giftTheme(g.theme);
  const logo = business.logo_url ? (business.logo_url.startsWith("http") ? business.logo_url : `${SITE_URL}${business.logo_url}`) : null;
  const bookUrl = `${SITE_URL}/agendar/${business.slug}?vale=${encodeURIComponent(g.code)}`;
  const validity = g.expires_at ? formatDate(g.expires_at, business.timezone) : null;
  const intro = forBuyer
    ? `Oi, ${esc(g.buyer_name.split(" ")[0])}! Seu vale-presente para <b>${esc(g.recipient_name)}</b> está pronto. ${g.recipient_email ? "Também enviamos para o e-mail dela." : "Encaminhe este e-mail ou mostre o código para ela."}`
    : `Oi, ${esc(g.recipient_name.split(" ")[0])}! <b>${esc(g.buyer_name)}</b> te deu um presente: um momento de cuidado com a gente. 💛`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:${t.bg};font-family:Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:${t.bg};padding:24px 10px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);border-radius:24px;overflow:hidden">
<tr><td style="padding:26px 28px 6px;text-align:center">${logo ? `<img src="${logo}" alt="${esc(business.name)}" height="56" style="height:56px">` : `<p style="font-family:Georgia,serif;font-size:22px;color:${t.accent};margin:0">${esc(business.name)}</p>`}</td></tr>
<tr><td style="padding:6px 28px 0;text-align:center;font-size:15px;color:#4a4238;line-height:1.5">${intro}</td></tr>
<tr><td style="padding:22px 28px">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:${t.soft};border-radius:20px;border:2px solid ${t.accent}">
  <tr><td style="padding:26px 22px;text-align:center">
    <img src="${SITE_URL}/brand/lotus.png" alt="" width="150" style="display:block;margin:0 auto;width:150px;height:auto">
    <p style="margin:12px 0 0;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:${t.accent}">${t.emoji} Vale-presente ${t.emoji}</p>
    <p style="margin:8px 0 0;font-family:Georgia,serif;font-size:26px;color:#2b2620">${esc(giftLabel(g))}</p>
    <p style="margin:14px 0 0;font-size:14px;color:#4a4238">Para <b>${esc(g.recipient_name)}</b> · de <b>${esc(g.buyer_name)}</b></p>
    ${g.message ? `<p style="margin:14px auto 0;max-width:420px;font-family:Georgia,serif;font-style:italic;font-size:16px;color:#3d352c">“${esc(g.message)}”</p>` : ""}
    <p style="margin:18px 0 0;display:inline-block;background:#ffffff;border:1px dashed ${t.accent};border-radius:12px;padding:10px 18px;font-family:Courier,monospace;font-size:22px;letter-spacing:2px;color:${t.accent}">${g.code}</p>
    ${validity ? `<p style="margin:10px 0 0;font-size:12.5px;color:#6b6157">Válido até ${validity}</p>` : ""}
  </td></tr></table>
</td></tr>
<tr><td style="padding:0 28px 8px;text-align:center">
  <a href="${bookUrl}" style="display:inline-block;background:${t.accent};color:#ffffff;text-decoration:none;border-radius:999px;padding:13px 28px;font-size:15px">Agendar com o vale</a>
  <p style="margin:12px 0 0;font-size:13px"><a href="${SITE_URL}/vale-presente/pedido/${g.id}/imagem" style="color:${t.accent}">Baixar o vale em imagem (para enviar pelo WhatsApp)</a></p>
  ${forBuyer ? `<p style="margin:10px 0 0;font-size:12.5px;color:#6b6157">Valor pago: ${formatMoney(g.amount_cents)}. Você tem 7 dias para desistir da compra, se o vale não tiver sido usado.</p>` : ""}
  <p style="margin:14px 0 0;font-size:13px;color:#6b6157;line-height:1.5">Para usar, é só agendar pelo site e digitar o código <b>${g.code}</b> na revisão do agendamento${g.kind === "procedimento" ? `, incluindo ${esc(g.service_name ?? "o procedimento")} (no mesmo dia ou separados)` : ""}. O atendimento precisa acontecer até a validade. O vale não soma com cupom e não vira dinheiro.</p>
</td></tr>
<tr><td style="padding:18px 28px 26px;text-align:center;font-size:12px;color:#9a8f82">${esc(business.name)}${business.whatsapp_phone ? ` · WhatsApp ${formatPhone(business.whatsapp_phone)}` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Envia o vale (presenteada, se tiver e-mail, e cópia para quem comprou). */
export async function sendGiftCardEmails(id: string, force = false) {
  const g = await getGiftCard(id);
  if (!g || (g.status !== "ativo" && g.status !== "usado") || (g.email_sent_at && !force) || !emailConfig().configured) return 0;
  const db = createServiceClient();
  const { data: b } = await db.from("businesses").select("name, slug, logo_url, whatsapp_phone, timezone, email").eq("id", g.business_id).maybeSingle();
  if (!b) return 0;
  const biz = b as { name: string; slug: string; logo_url: string | null; whatsapp_phone: string | null; timezone: string; email: string | null };
  const targets: { to: string; buyer: boolean }[] = [];
  if (g.recipient_email) targets.push({ to: g.recipient_email, buyer: false });
  targets.push({ to: g.buyer_email, buyer: true });
  let sent = 0;
  for (const t of targets) {
    const r = await sendEmail({
      to: t.to,
      subject: t.buyer ? `Seu vale-presente ${g.code} está pronto 🎁 — ${biz.name}` : `${g.buyer_name.split(" ")[0]} te deu um vale-presente 🎁 — ${biz.name}`,
      html: renderGiftEmail(g, biz, t.buyer),
      text: `Vale-presente ${g.code}: ${giftLabel(g)} para ${g.recipient_name}, de ${g.buyer_name}.${g.message ? `\n"${g.message}"` : ""}\nPara usar, agende em ${SITE_URL}/agendar/${biz.slug} e digite o código na revisão.`,
      replyTo: biz.email,
      fromName: biz.name,
    });
    await db.from("message_logs").insert({
      business_id: g.business_id,
      channel: "email",
      template: "vale_presente",
      dedupe_key: null,
      recipient: t.to,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
    });
    if (r.ok) sent++;
  }
  if (sent) await db.from("gift_cards").update({ email_sent_at: new Date().toISOString() }).eq("id", g.id);
  return sent;
}

/** Prévia do vale no agendamento (não consome nada). */
export async function previewGiftCard(businessId: string, code: string, serviceIds: string[], startsAt?: string) {
  const c = code.trim().toUpperCase();
  if (!/^VP-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)) return { ok: false as const, error: "Código de vale-presente inválido." };
  const { data } = await createServiceClient().from("gift_cards").select("id, kind, service_ids, service_name, balance_cents, status, expires_at").eq("business_id", businessId).eq("code", c).maybeSingle();
  if (!data) return { ok: false as const, error: "Não encontramos esse vale-presente. Confira o código." };
  if (data.status === "aguardando") return { ok: false as const, error: "Esse vale ainda está aguardando a confirmação do pagamento." };
  if (data.status !== "ativo" || data.balance_cents <= 0) return { ok: false as const, error: "Esse vale-presente já foi usado." };
  if (data.expires_at && Date.parse(data.expires_at) < Date.now()) return { ok: false as const, error: "Esse vale-presente venceu." };
  const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  if (startsAt && data.expires_at && day(startsAt) > day(data.expires_at)) {
    return { ok: false as const, error: `Seu vale vale até ${formatDate(data.expires_at, "America/Sao_Paulo")}. Escolha um dia até essa data.` };
  }
  let cap = data.balance_cents as number;
  const gifted = (data.service_ids as string[]) ?? [];
  if (data.kind === "procedimento" && gifted.length) {
    const db = createServiceClient();
    const [{ data: combos }, { data: svcs }] = await Promise.all([
      db.from("service_combo_items").select("combo_id, service_id").in("service_id", gifted),
      db.from("services").select("id, price_cents").in("id", gifted),
    ]);
    const { data: used } = await db.from("gift_card_redemptions").select("service_ids").eq("gift_card_id", data.id).is("reversed_at", null);
    const spent = new Set(((used ?? []) as { service_ids: string[] }[]).flatMap((u) => u.service_ids));
    const booked = ((svcs ?? []) as { id: string; price_cents: number }[]).filter((s) => !spent.has(s.id)).filter(
      (s) => serviceIds.includes(s.id) || ((combos ?? []) as { combo_id: string; service_id: string }[]).some((x) => x.service_id === s.id && serviceIds.includes(x.combo_id)),
    );
    if (!booked.length) return { ok: false as const, error: `Esse vale é de ${data.service_name}. Inclua um desses procedimentos no agendamento para usar.` };
    // Só desconta o que foi presenteado, pelo preço de hoje (mesmo que tenha subido).
    cap = booked.reduce((n, s) => n + s.price_cents, 0);
  }
  return { ok: true as const, code: c, balanceCents: cap, label: data.kind === "procedimento" ? (data.service_name as string) : "Vale-presente" };
}

/** Vale pago: envia o vale por e-mail e avisa o painel. */
export async function afterGiftPaid(id: string) {
  await sendGiftCardEmails(id).catch(() => undefined);
  const g = await getGiftCard(id);
  if (g) {
    await notifyAdmins(g.business_id, {
      kind: "deposit_informed",
      title: "Vale-presente vendido 🎁",
      body: `${g.buyer_name.split(" ")[0]} comprou o vale ${g.code} para ${g.recipient_name.split(" ")[0]}.`,
      url: `/admin/vale-presente/${g.id}`,
    }).catch(() => undefined);
  }
}

/** Lembrete por e-mail 7 dias antes de o vale vencer (uma vez por vale). */
export async function sendGiftReminders() {
  if (!emailConfig().configured) return 0;
  const db = createServiceClient();
  const { data } = await db
    .from("gift_cards")
    .select(GIFT_COLUMNS)
    .eq("status", "ativo")
    .is("reminder_sent_at", null)
    .gt("expires_at", new Date().toISOString())
    .lte("expires_at", new Date(Date.now() + 7 * 864e5).toISOString())
    .limit(50);
  let sent = 0;
  for (const g of (data ?? []) as GiftCardRow[]) {
    const { data: b } = await db.from("businesses").select("name, slug, timezone, email").eq("id", g.business_id).maybeSingle();
    if (!b) continue;
    const to = g.recipient_email || g.buyer_email;
    const name = (g.recipient_email ? g.recipient_name : g.buyer_name).split(" ")[0];
    const until = formatDate(g.expires_at!, b.timezone);
    const url = `${SITE_URL}/agendar/${b.slug}?vale=${encodeURIComponent(g.code)}`;
    const line = g.recipient_email
      ? `Seu vale-presente (${giftLabel(g)}) vale até ${until}. O atendimento precisa acontecer até essa data.`
      : `O vale-presente que você comprou para ${g.recipient_name} (${giftLabel(g)}) vale até ${until}. Que tal lembrar ela?`;
    const r = await sendEmail({
      to,
      subject: `Seu vale-presente vence em ${until} — ${b.name}`,
      html: `<div style="font-family:Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#4a4238;line-height:1.6"><p>Oi, ${esc(name)}! 💛</p><p>${esc(line)}</p><p>Código: <b style="font-family:Courier,monospace;color:#92702e">${g.code}</b></p><p><a href="${url}" style="display:inline-block;background:#92702e;color:#ffffff;text-decoration:none;border-radius:999px;padding:12px 26px">Agendar com o vale</a></p><p style="font-size:12px;color:#9a8f82">${esc(b.name)}</p></div>`,
      text: `Oi, ${name}! ${line}\nCódigo: ${g.code}\nAgendar: ${url}`,
      replyTo: b.email,
      fromName: b.name,
    });
    await db.from("message_logs").insert({
      business_id: g.business_id,
      channel: "email",
      template: "vale_lembrete",
      dedupe_key: null,
      recipient: to,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
    });
    if (r.ok) {
      await db.from("gift_cards").update({ reminder_sent_at: new Date().toISOString() }).eq("id", g.id);
      sent++;
    }
  }
  return sent;
}

/** "ativo" com validade passada aparece como vencido. */
export function giftDisplayStatus(g: Pick<GiftCardRow, "status" | "expires_at" | "refunded_at">) {
  if (g.refunded_at) return "devolvido" as const;
  return g.status === "ativo" && g.expires_at && Date.parse(g.expires_at) < Date.now() ? ("vencido" as const) : g.status;
}

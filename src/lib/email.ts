import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { SITE_URL } from "@/lib/env";

export function emailConfig() {
  const host = process.env.SMTP_HOST ?? "";
  const from = process.env.EMAIL_FROM ?? "";
  const missing = [!host && "SMTP_HOST", !from && "EMAIL_FROM"].filter(Boolean) as string[];
  return {
    configured: missing.length === 0,
    missing,
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    user: process.env.SMTP_USER ?? "",
    pass: process.env.SMTP_PASS ?? "",
    from,
  };
}

let transporter: Transporter | null = null;
function getTransport() {
  const c = emailConfig();
  if (!c.configured) return null;
  transporter ??= nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.secure,
    auth: c.user ? { user: c.user, pass: c.pass } : undefined,
  });
  return transporter;
}

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  fromName?: string;
  /** Link de descadastro (cabeçalho List-Unsubscribe: ajuda a não cair no spam). */
  unsubscribeUrl?: string;
  /** Anexos (ex.: PDF da ficha de anamnese). */
  attachments?: { filename: string; content: Uint8Array; contentType: string }[];
}) {
  const t = getTransport();
  if (!t) return { ok: false as const, skipped: true, error: "E-mail não configurado" };
  const c = emailConfig();
  const from = opts.fromName && !c.from.includes("<") ? `"${opts.fromName.replace(/"/g, "")}" <${c.from}>` : c.from;
  try {
    const info = await t.sendMail({
      from,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      replyTo: opts.replyTo ?? undefined,
      ...(opts.unsubscribeUrl ? { list: { unsubscribe: opts.unsubscribeUrl } } : {}),
      ...(opts.attachments?.length
        ? { attachments: opts.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content), contentType: a.contentType })) }
        : {}),
    });
    return { ok: true as const, id: info.messageId as string };
  } catch (e) {
    return { ok: false as const, skipped: false, error: e instanceof Error ? e.message : "Falha no envio" };
  }
}

/** Chave da API do Resend: RESEND_API_KEY ou, se o SMTP já é o do Resend, a mesma senha do SMTP. */
function resendApiKey() {
  if (process.env.RESEND_API_KEY) return process.env.RESEND_API_KEY;
  const c = emailConfig();
  return c.host.includes("resend") && c.pass.startsWith("re_") ? c.pass : "";
}

export type SendResult = Awaited<ReturnType<typeof sendEmail>>;

/**
 * Envia usando um modelo publicado no Resend (editável lá). Se o modelo não existir,
 * não estiver publicado ou o Resend não estiver configurado, devolve fallback=true para
 * o chamador enviar a versão padrão do sistema. Falhas de rede/servidor não caem no
 * padrão (evita e-mail duplicado); o envio é tentado de novo no dia seguinte.
 */
export async function sendResendTemplate(opts: {
  template: string;
  variables: Record<string, string | number>;
  to: string;
  replyTo?: string | null;
  fromName?: string;
  unsubscribeUrl?: string;
  idempotencyKey?: string;
}): Promise<SendResult & { fallback?: boolean }> {
  const key = resendApiKey();
  const c = emailConfig();
  if (!key || !c.configured) return { ok: false, skipped: true, error: "Resend não configurado", fallback: true };
  const from = opts.fromName && !c.from.includes("<") ? `${opts.fromName.replace(/[<>"]/g, "")} <${c.from}>` : c.from;
  try {
    const res = await fetch(`${process.env.RESEND_API_BASE ?? "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from,
        to: [opts.to],
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        template: { id: opts.template, variables: opts.variables },
        ...(opts.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${opts.unsubscribeUrl}>` } } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (res.ok && body.id) return { ok: true, id: body.id };
    const error = `Resend ${res.status}: ${body.message ?? "falha"}`;
    // 4xx de modelo/validação: usa a versão padrão. 401/403/429/5xx: tenta de novo depois.
    const fallback = res.status === 404 || res.status === 422 || res.status === 400;
    return { ok: false, skipped: false, error, fallback };
  } catch (e) {
    return { ok: false, skipped: false, error: e instanceof Error ? e.message : "Falha no envio" };
  }
}

/** Escapa um texto que vai dentro do HTML de um modelo do Resend (variáveis {{{...}}}). */
export function escTemplateVar(s: string) {
  return esc(s);
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** E-mail transacional com a identidade visual (fundo branco + dourado + logomarca). */
export function renderEmailHtml(opts: {
  businessName: string;
  logoUrl: string | null;
  title: string;
  message: string;
  details: [string, string][];
  ctaLabel?: string;
  ctaUrl?: string;
  footer?: string;
  /** Link discreto abaixo do botão (ex.: "Prefiro já agendar"). */
  secondaryLabel?: string;
  secondaryUrl?: string;
  /** Mostra "Não quero mais receber estes e-mails" no rodapé. */
  unsubscribeUrl?: string;
  /** Arte no topo (substitui a logo, que já vem na arte). */
  bannerUrl?: string;
  bannerAlt?: string;
  /** Mede abertura e clique (campanhas e retorno). */
  tracking?: { pixel: string; link: (url: string) => string };
}) {
  const href = (url: string) => (opts.tracking ? opts.tracking.link(url) : url);
  const logo = opts.logoUrl ? (opts.logoUrl.startsWith("http") ? opts.logoUrl : `${SITE_URL}${opts.logoUrl}`) : null;
  // Fundo branco e texto dourado. O "background-image" branco e o color-scheme "light only"
  // evitam que apps em modo escuro (ex.: Gmail no celular) invertam as cores do e-mail.
  const W = "background-color:#ffffff;background-image:linear-gradient(#ffffff,#ffffff)";
  const rows = opts.details
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#8C6D33;font-size:14px">${esc(k)}</td><td style="padding:6px 0;color:#6B4F1D;font-size:14px;font-weight:600;text-align:right">${esc(v)}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<style>:root{color-scheme:light only;supported-color-schemes:light only}</style><title>${esc(opts.title)}</title></head>
<body style="margin:0;${W};font-family:Arial,Helvetica,sans-serif;color:#7A5D24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="${W};padding:32px 12px"><tr><td align="center" bgcolor="#ffffff" style="${W}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:520px;${W};border:1px solid #E3D3B5;border-radius:20px;overflow:hidden">
<tr><td style="height:4px;background:#B68D40;background-image:linear-gradient(90deg,#C9A35F,#B68D40,#92702E)"></td></tr>
${
  opts.bannerUrl
    ? `<tr><td bgcolor="#ffffff" style="padding:0;${W}"><img src="${esc(opts.bannerUrl)}" alt="${esc(opts.bannerAlt ?? `${opts.businessName}: está na hora de se cuidar`)}" width="520" style="display:block;width:100%;height:auto"></td></tr>`
    : `<tr><td align="center" bgcolor="#ffffff" style="padding:28px 28px 8px;${W}">${
    logo ? `<img src="${esc(logo)}" alt="${esc(opts.businessName)}" width="140" style="display:block;width:140px;max-width:60%;height:auto">` : `<div style="font-family:Georgia,serif;font-size:22px;color:#92702E">${esc(opts.businessName)}</div>`
  }</td></tr>`
}
<tr><td bgcolor="#ffffff" style="padding:8px 32px 0;text-align:center;${W}"><h1 style="font-family:Georgia,'Playfair Display',serif;font-weight:400;font-size:24px;margin:12px 0 8px;color:#92702E">${esc(opts.title)}</h1>
<p style="margin:0;font-size:15px;line-height:1.6;color:#7A5D24;white-space:pre-line">${esc(opts.message)}</p></td></tr>
${rows ? `<tr><td bgcolor="#ffffff" style="padding:20px 32px;${W}"><table role="presentation" width="100%" style="border-top:1px solid #E3D3B5;border-bottom:1px solid #E3D3B5;padding:8px 0">${rows}</table></td></tr>` : `<tr><td style="height:24px"></td></tr>`}
${
  opts.ctaUrl
    ? `<tr><td align="center" bgcolor="#ffffff" style="padding:0 32px 28px;${W}"><a href="${esc(href(opts.ctaUrl))}" style="display:inline-block;background-color:#B68D40;background-image:linear-gradient(#B68D40,#B68D40);color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:14px 28px;border-radius:999px">${esc(opts.ctaLabel ?? "Ver agendamento")}</a>${
        opts.secondaryUrl && opts.secondaryLabel
          ? `<p style="margin:14px 0 0;font-size:14px"><a href="${esc(href(opts.secondaryUrl))}" style="color:#92702E;text-decoration:underline">${esc(opts.secondaryLabel)}</a></p>`
          : ""
      }</td></tr>`
    : ""
}
<tr><td bgcolor="#ffffff" style="padding:16px 32px 24px;text-align:center;font-size:12px;color:#8C6D33;border-top:1px solid #F1E7D3;${W}">${esc(opts.footer ?? opts.businessName)}${
    opts.unsubscribeUrl ? `<br><a href="${esc(opts.unsubscribeUrl)}" style="color:#8C6D33;text-decoration:underline">Não quero mais receber estes e-mails</a>` : ""
  }</td></tr>
</table></td></tr></table>${opts.tracking ? `<img src="${esc(opts.tracking.pixel)}" alt="" width="1" height="1" style="display:block;border:0">` : ""}</body></html>`;
}

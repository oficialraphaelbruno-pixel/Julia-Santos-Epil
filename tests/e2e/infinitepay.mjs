/**
 * Sinal pela InfinitePay (ambiente LOCAL). Usa uma InfinitePay falsa em 127.0.0.1:4566 —
 * inicie o site com INFINITEPAY_API_BASE=http://127.0.0.1:4566. Nenhuma cobrança real.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);

const sql = (q) => execFileSync("psql", [DB_URL, "-qAt", "-c", q], { encoding: "utf8" }).trim();
const results = [];
async function step(id, name, fn) {
  try {
    const d = await fn();
    results.push(true);
    console.log(`✅ ${id} — ${name}${d ? ` (${d})` : ""}`);
  } catch (e) {
    results.push(false);
    console.log(`❌ ${id} — ${name} (${e.message.split("\n")[0]})`);
  }
}

// ---- InfinitePay falsa ----
const links = new Map(); // order_nsu -> {body, paid, tx, slug, method}
const calls = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const url = new URL(req.url, "http://127.0.0.1:4566");
    const json = (code, obj) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (req.method === "POST" && url.pathname === "/links") {
      const body = JSON.parse(raw);
      calls.push({ path: "/links", body, apiKey: req.headers["x-api-key"] ?? null });
      if (body.handle !== "caroline-julia-79y") return json(404, { error: "external_checkout_not_enabled" });
      const slug = `slug${links.size + 1}`;
      links.set(body.order_nsu, { body, slug, paid: false });
      return json(200, { url: `http://127.0.0.1:4566/pagar/${body.order_nsu}` });
    }
    if (req.method === "POST" && url.pathname === "/payment_check") {
      const body = JSON.parse(raw);
      calls.push({ path: "/payment_check", body });
      const l = links.get(body.order_nsu);
      const ok = l && l.paid && l.tx === body.transaction_nsu && l.slug === body.slug && body.handle === "caroline-julia-79y";
      if (!ok) return json(200, { success: false });
      return json(200, { success: true, paid: true, amount: l.body.items[0].price, paid_amount: l.body.items[0].price, installments: 1, capture_method: l.method });
    }
    // "Página de pagamento": a cliente escolhe o método e volta ao site
    const m = url.pathname.match(/^\/pagar\/([0-9a-f-]{36})$/);
    if (m && links.has(m[1])) {
      const l = links.get(m[1]);
      const method = url.searchParams.get("m") ?? "pix";
      if (url.searchParams.get("go")) {
        l.paid = true;
        l.tx = `TX${Date.now()}`;
        l.method = method;
        const back = new URL(l.body.redirect_url);
        for (const [k, v] of Object.entries({ order_nsu: m[1], slug: l.slug, transaction_nsu: l.tx, capture_method: method, receipt_url: "https://recibo.exemplo/r" }))
          back.searchParams.set(k, v);
        res.writeHead(302, { Location: back.toString() });
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(`<h1>InfinitePay falsa</h1><a id="pagar-pix" href="?go=1&m=pix">Pagar com Pix</a> <a id="pagar-cartao" href="?go=1&m=credit_card">Cartão</a>`);
    }
    json(404, {});
  });
});
await new Promise((r) => fake.listen(4566, "127.0.0.1", r));

sql("delete from rate_limits");
sql("delete from appointments where reference_code like 'AG-IP%'");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
const before = sql(`select row_to_json(s) from (select deposit_provider, infinitepay_handle, deposit_enabled from booking_settings where business_id='${biz}') s`);
const client = sql(`insert into clients (business_id, full_name, phone, email) values ('${biz}', 'Cliente Sinal ${stamp}', '55319${stamp.padStart(8, "6")}', 'sinal${stamp}@exemplo.com.br') returning id`);
function newAppt(offsetDays) {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  const id = sql(`insert into appointments (business_id, professional_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, deposit_cents, deposit_status, manage_token_hash)
    values ('${biz}', '${prof}', '${client}', date_trunc('day', now()) + interval '${offsetDays} days 13 hours', date_trunc('day', now()) + interval '${offsetDays} days 14 hours',
            'AG-IP${stamp}${offsetDays}', 'Procedimento Teste', 10000, 60, 'pending', 3000, 'aguardando', '${hash}') returning id`);
  return { id, token };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();

await step("I1", "Painel: liga a InfinitePay com a InfiniteTag", async () => {
  await p.goto(`${BASE}/admin/login`);
  await p.fill("#email", EMAIL);
  await p.fill("#password", PASSWORD);
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(`${BASE}/admin`);
  await p.goto(`${BASE}/admin/agendamento-online`);
  const box = p.getByTestId("infinitepay-settings");
  await box.waitFor();
  await p.fill("#bs-ip", "$caroline-julia-79y");
  const sw = box.getByRole("switch").first();
  if ((await sw.getAttribute("aria-checked")) !== "true") await sw.click();
  await p.getByRole("button", { name: /Salvar/ }).last().click();
  await p.getByText("Configurações salvas.").first().waitFor({ timeout: 10000 });
  const row = sql(`select deposit_provider || ' ' || infinitepay_handle from booking_settings where business_id='${biz}'`);
  if (row !== "infinitepay caroline-julia-79y") throw new Error(row);
  sql(`update booking_settings set infinitepay_pix=true where business_id='${biz}'`);
  return row;
});

const a0 = newAppt(20);
await step("I1b", "Sem chave Pix na InfinitePay: Pix direto aberto (QR + copia e cola) e link só para cartão", async () => {
  sql(`update booking_settings set infinitepay_pix=false where business_id='${biz}'`);
  await p.goto(`${BASE}/agendamento/${a0.token}`);
  await p.getByTestId("pix-direto").waitFor();
  if (await p.getByTestId("manual-pix").count()) throw new Error("Pix direto ainda escondido");
  if (!(await p.getByTestId("pix-payload").isVisible())) throw new Error("copia e cola não visível");
  const label = (await p.getByTestId("pay-deposit-link").innerText()).trim();
  if (!/Pagar sinal com cartão/.test(label)) throw new Error(label);
  const note = await p.getByTestId("deposit-fee-note").innerText();
  if (/Pix:/.test(note)) throw new Error(note);
  await p.getByTestId("deposit-card").screenshot({ path: "tests/e2e/screenshots/sinal-pix-direto-cartao.png" });
  sql(`update booking_settings set infinitepay_pix=true where business_id='${biz}'`);
  return `botão: "${label}" · Pix direto aberto`;
});

const a1 = newAppt(21);
await step("I2", "Página do agendamento mostra 'Pagar sinal agora (Pix ou cartão)' e cria o link uma vez só", async () => {
  await p.goto(`${BASE}/agendamento/${a1.token}`);
  const btn = p.getByTestId("pay-deposit-link");
  await btn.waitFor();
  const href = await btn.getAttribute("href");
  if (!href.startsWith("http://127.0.0.1:4566/pagar/")) throw new Error(href);
  await p.getByTestId("manual-pix").waitFor();
  await p.reload();
  await btn.waitFor();
  const n = sql(`select count(*) from payment_links where appointment_id='${a1.id}'`);
  if (n !== "1") throw new Error(`links criados: ${n}`);
  const c = calls.find((x) => x.path === "/links");
  if (c.body.items[0].price !== 3000 || !/\/api\/infinitepay\/webhook$/.test(c.body.webhook_url) || !/\/pagamento\/retorno$/.test(c.body.redirect_url))
    throw new Error(JSON.stringify(c.body));
  if (c.body.options && !process.env.INFINITEPAY_API_KEY) throw new Error("options sem API Key");
  if (process.env.INFINITEPAY_API_KEY && c.body.options?.assured_installments !== 0) throw new Error(`taxa não repassada: ${JSON.stringify(c.body.options)}`);
  const note = await p.getByTestId("deposit-fee-note").innerText();
  if (!/Pix:.*exatamente o valor do sinal/.test(note) || !/taxa da InfinitePay é acrescentada e fica por conta da cliente/.test(note)) throw new Error(note);
  return `R$ 30,00 · ${c.body.items[0].description} · aviso de taxa ok${c.body.options ? ` · assured_installments=${c.body.options.assured_installments}` : ""}`;
});

await step("I3", "Cliente paga por Pix → volta ao site, 'Sinal recebido!' e horário confirmado sozinho", async () => {
  await p.getByTestId("pay-deposit-link").click();
  await p.click("#pagar-pix");
  await p.getByTestId("payment-ok").waitFor({ timeout: 15000 });
  const row = sql(`select status || ' ' || deposit_status from appointments where id='${a1.id}'`);
  if (row !== "confirmed pago") throw new Error(row);
  const pay = sql(`select method || ' ' || amount_cents || ' ' || fee_cents from payments where appointment_id='${a1.id}'`);
  if (pay !== "pix 3000 0") throw new Error(pay);
  return pay;
});

await step("I4", "Aviso (webhook) repetido não duplica o pagamento", async () => {
  const l = sql(`select id || '|' || slug || '|' || transaction_nsu from payment_links where appointment_id='${a1.id}'`).split("|");
  const r = await fetch(`${BASE}/api/infinitepay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_nsu: l[0], invoice_slug: l[1], transaction_nsu: l[2], capture_method: "pix", amount: 3000, paid_amount: 3000 }),
  });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const n = sql(`select count(*) from payments where appointment_id='${a1.id}'`);
  if (n !== "1") throw new Error(`pagamentos: ${n}`);
  return "1 pagamento";
});

const a2 = newAppt(22);
await step("I5", "Webhook de cartão confirma sem a cliente voltar ao site; taxa paga pela cliente (sinal cheio)", async () => {
  await p.goto(`${BASE}/agendamento/${a2.token}`);
  const href = await p.getByTestId("pay-deposit-link").getAttribute("href");
  const nsu = href.split("/").pop();
  const l = links.get(nsu);
  l.paid = true;
  l.tx = "TXCARD1";
  l.method = "credit_card";
  const r = await fetch(`${BASE}/api/infinitepay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_nsu: nsu, invoice_slug: l.slug, transaction_nsu: "TXCARD1", capture_method: "credit_card", amount: 3000 }),
  });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const row = sql(`select a.status || ' ' || a.deposit_status || ' ' || p.method || ' ' || p.amount_cents || ' ' || p.fee_cents from appointments a join payments p on p.appointment_id=a.id where a.id='${a2.id}'`);
  if (row !== "confirmed pago cartao_credito 3000 0") throw new Error(row);
  return row;
});

const a3 = newAppt(23);
await step("I6", "Aviso falso (sem pagamento na InfinitePay) é recusado e nada muda", async () => {
  await p.goto(`${BASE}/agendamento/${a3.token}`);
  const nsu = (await p.getByTestId("pay-deposit-link").getAttribute("href")).split("/").pop();
  const r = await fetch(`${BASE}/api/infinitepay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_nsu: nsu, invoice_slug: links.get(nsu).slug, transaction_nsu: "FALSO", capture_method: "pix", amount: 3000 }),
  });
  const row = sql(`select status || ' ' || deposit_status from appointments where id='${a3.id}'`);
  if (r.status !== 400 || row !== "pending aguardando") throw new Error(`HTTP ${r.status} · ${row}`);
  // voltar ao site com dados inventados também não confirma
  await p.goto(`${BASE}/pagamento/retorno?order_nsu=${nsu}&slug=x&transaction_nsu=FALSO`);
  await p.getByTestId("payment-pending").waitFor();
  return "recusado";
});

await step("I7", "Se a InfinitePay recusar a criação do link, o Pix manual continua aparecendo", async () => {
  sql(`update booking_settings set infinitepay_handle='outra-tag' where business_id='${biz}'`);
  const a4 = newAppt(24);
  await p.goto(`${BASE}/agendamento/${a4.token}`);
  await p.getByTestId("deposit-card").waitFor();
  if (await p.getByTestId("pay-deposit-link").count()) throw new Error("botão apareceu sem link");
  await p.getByTestId("deposit-steps").waitFor();
  return "Pix manual";
});

await step("I8", "Painel: 'Testar conexão' gera o link de R$ 1,00 e a volta mostra 'Teste aprovado'", async () => {
  sql(`update booking_settings set infinitepay_handle='caroline-julia-79y' where business_id='${biz}'`);
  await p.goto(`${BASE}/admin/agendamento-online`);
  await p.getByTestId("infinitepay-test-btn").click();
  const ok = p.getByTestId("infinitepay-test-ok");
  await ok.waitFor({ timeout: 15000 });
  const href = await ok.locator("a").getAttribute("href");
  const c = calls.filter((x) => x.path === "/links").pop();
  if (c.body.items[0].price !== 100 || !c.body.redirect_url.endsWith("/pagamento/retorno?teste=1")) throw new Error(JSON.stringify(c.body));
  await p.goto(href);
  await p.click("#pagar-pix");
  await p.getByText("Teste aprovado!").waitFor({ timeout: 15000 });
  return "R$ 1,00 · aprovado";
});

await step("I9", "Tag errada no teste mostra o aviso de Checkout não habilitado", async () => {
  await p.goto(`${BASE}/admin/agendamento-online`);
  await p.fill("#bs-ip", "tag-errada");
  await p.getByTestId("infinitepay-test-btn").click();
  const t = await p.getByTestId("infinitepay-test-error").innerText();
  if (!/Checkout Integrado não está habilitado/.test(t)) throw new Error(t);
  return "aviso ok";
});

// restaura configurações
const b = JSON.parse(before);
sql(`update booking_settings set deposit_provider='${b.deposit_provider}', infinitepay_handle=${b.infinitepay_handle ? `'${b.infinitepay_handle}'` : "null"} where business_id='${biz}'`);
await browser.close();
fake.close();
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} passaram`);
process.exit(ok === results.length ? 0 : 1);

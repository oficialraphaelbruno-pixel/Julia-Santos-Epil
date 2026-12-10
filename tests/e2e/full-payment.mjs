/**
 * Pagamento do procedimento completo no agendamento online (ambiente LOCAL).
 * Usa uma InfinitePay falsa em 127.0.0.1:4566 — inicie o site com
 * INFINITEPAY_API_BASE=http://127.0.0.1:4566. Nenhuma cobrança real.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import http from "node:http";
import { pickDay } from "./pick-day.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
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
const links = new Map();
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
      calls.push(body);
      links.set(body.order_nsu, { body, slug: `slug${links.size + 1}`, paid: false });
      return json(200, { url: `http://127.0.0.1:4566/pagar/${body.order_nsu}` });
    }
    if (req.method === "POST" && url.pathname === "/payment_check") {
      const body = JSON.parse(raw);
      const l = links.get(body.order_nsu);
      if (!(l && l.paid && l.tx === body.transaction_nsu && l.slug === body.slug)) return json(200, { success: false });
      return json(200, { success: true, paid: true, amount: l.body.items[0].price, paid_amount: l.body.items[0].price, installments: 1, capture_method: "pix" });
    }
    const m = url.pathname.match(/^\/pagar\/([0-9a-f-]{36})$/);
    if (m && links.has(m[1])) {
      const l = links.get(m[1]);
      l.paid = true;
      l.tx = `TX${Date.now()}`;
      const back = new URL(l.body.redirect_url);
      for (const [k, v] of Object.entries({ order_nsu: m[1], slug: l.slug, transaction_nsu: l.tx, capture_method: "pix" })) back.searchParams.set(k, v);
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }
    json(404, {});
  });
});
await new Promise((r) => fake.listen(4566, "127.0.0.1", r));

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const cat = sql(`select id from service_categories where business_id='${biz}' order by sort_order limit 1`);
const svc = sql(`insert into services (business_id, category_id, name, price_cents, duration_minutes) values ('${biz}', '${cat}', 'Axilas P${stamp}', 3500, 30) returning id`);
const before = sql(`select allow_full_payment from booking_settings where business_id='${biz}'`);
sql(`update booking_settings set allow_full_payment=true where business_id='${biz}'`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
let reference = "";

await step("P1", "Revisão mostra a escolha: só o sinal (padrão) ou o valor completo", async () => {
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await pickDay(p, 9);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", "Paula Completo Teste");
  await p.fill("#phone", `(31) 94444-${stamp.slice(0, 4)}`);
  await p.fill("#email", `completo.${stamp}@exemplo.com.br`);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("payment-choice").waitFor();
  const sig = await p.getByTestId("deposit-amount-preview").innerText();
  if (!/17,50/.test(sig)) throw new Error(`sinal: ${sig}`);
  await p.getByTestId("pay-full").click();
  const full = await p.getByTestId("deposit-amount-preview").innerText();
  const txt = await p.getByTestId("deposit-notice").innerText();
  if (!/35,00/.test(full) || !/Pagamento completo/.test(txt)) throw new Error(`${full} · ${txt}`);
  await p.getByTestId("payment-choice").scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${SHOTS}/pagamento-completo-escolha.png` });
  return `sinal R$ 17,50 → completo R$ 35,00`;
});

await step("P2", "Confirma: cobra o valor completo e o link da InfinitePay sai como 'Pagamento'", async () => {
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  reference = (await p.getByTestId("booking-reference").innerText()).trim();
  const row = sql(`select deposit_cents || ' ' || deposit_full || ' ' || deposit_status from appointments where reference_code='${reference}'`);
  if (row !== "3500 true aguardando") throw new Error(row);
  const card = await p.getByTestId("deposit-card").innerText();
  if (!/Pagamento completo/i.test(card) || !/35,00/.test(card)) throw new Error(card);
  const c = calls.at(-1);
  if (c.items[0].price !== 3500 || !c.items[0].description.startsWith("Pagamento - ")) throw new Error(JSON.stringify(c.items));
  await p.screenshot({ path: `${SHOTS}/pagamento-completo-sucesso.png`, fullPage: true });
  return `${reference} · ${c.items[0].description} · R$ 35,00`;
});

await step("P3", "Paga pelo link: 'Pagamento recebido!', horário confirmado e financeiro com o valor completo", async () => {
  await p.getByTestId("pay-deposit-link").click();
  await p.getByTestId("payment-ok").waitFor({ timeout: 15000 });
  const title = await p.getByTestId("payment-ok").innerText();
  const row = sql(`select a.status || ' ' || a.deposit_status || ' ' || p.amount_cents || ' | ' || p.notes from appointments a join payments p on p.appointment_id=a.id where a.reference_code='${reference}'`);
  if (!/Pagamento recebido/.test(title) || row !== "confirmed pago 3500 | Pagamento completo pago pela InfinitePay (Pix)") throw new Error(`${title} · ${row}`);
  return `${title} · ${row}`;
});

await step("P4", "Com a opção desligada no painel, a escolha some (só sinal)", async () => {
  sql(`update booking_settings set allow_full_payment=false where business_id='${biz}'`);
  sql("delete from rate_limits");
  const p2 = await ctx.newPage();
  await p2.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await pickDay(p2, 10);
  const slots = p2.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p2.fill("#fullName", "Paula Sinal Teste");
  await p2.fill("#phone", `(31) 94443-${stamp.slice(0, 4)}`);
  await p2.fill("#email", `sinal.${stamp}@exemplo.com.br`);
  await p2.getByRole("button", { name: "Revisar agendamento" }).click();
  await p2.getByTestId("deposit-notice").waitFor();
  if (await p2.getByTestId("payment-choice").count()) throw new Error("escolha apareceu");
  return "só sinal";
});

await browser.close();
fake.close();
sql(`update booking_settings set allow_full_payment=${before === "t" ? "true" : "false"} where business_id='${biz}'`);
sql(`update appointments set status='cancelled' where reference_code='${reference}'`);
sql(`update services set status='archived' where id='${svc}'`);
const ok = results.filter(Boolean).length;
console.log(`\nPagamento completo: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

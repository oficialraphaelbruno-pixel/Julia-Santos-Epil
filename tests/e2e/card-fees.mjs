/** Taxas de cartão (ambiente LOCAL): tabela, calculadora e taxa no pagamento. */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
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
sql("delete from rate_limits");
sql("delete from appointments where reference_code like 'AG-CF%'");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
const client = sql(`insert into clients (business_id, full_name, phone) values ('${biz}', 'Cliente Taxa ${stamp}', '55319${stamp.padStart(8, "5")}') returning id`);
const appt = sql(`insert into appointments (business_id, professional_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status)
  values ('${biz}', '${prof}', '${client}', date_trunc('day', now()) + interval '25 days 15 hours', date_trunc('day', now()) + interval '25 days 16 hours', 'AG-CF${stamp}', 'Procedimento Taxa', 20000, 60, 'confirmed') returning id`);

const browser = await chromium.launch();
const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await p.goto(`${BASE}/admin/login`);
await p.fill("#email", "julia.teste@exemplo.com.br");
await p.fill("#password", "TesteLocal2026");
await p.getByRole("button", { name: "Entrar" }).click();
await p.waitForURL(`${BASE}/admin`);

await step("T1", "Tabela já vem com as taxas da Julia (link 4,20% / 6,09%)", async () => {
  await p.goto(`${BASE}/admin/financeiro`);
  await p.getByTestId("link-taxas").click();
  await p.getByTestId("fees-link").waitFor();
  const v1 = await p.getByTestId("fee-link|todas|credito|1").inputValue();
  const v2 = await p.getByTestId("fee-link|todas|credito|2").inputValue();
  if (v1 !== "4,20" || v2 !== "6,09") throw new Error(`${v1} / ${v2}`);
  return `${v1}% · ${v2}%`;
});

await step("T2", "Calculadora: R$ 100 no link 1x → líquido R$ 95,80; para receber R$ 100, cobrar R$ 104,39", async () => {
  await p.fill("#calc-amount", "100");
  await p.selectOption("#calc-channel", "link");
  const txt = (await p.getByTestId("calc-result").innerText()).replace(/\s+/g, " ");
  if (!/95,80/.test(txt) || !/104,39/.test(txt)) throw new Error(txt);
  return txt.slice(0, 90);
});

await step("T3", "Alterar uma taxa e salvar grava no banco", async () => {
  await p.getByTestId("fee-link|todas|credito|3").fill("7,50");
  await p.getByTestId("save-fees").click();
  await p.waitForTimeout(1500);
  const r = sql(`select rate from card_fee_rates where business_id='${biz}' and channel='link' and installments=3`);
  if (r !== "7.50") throw new Error(r);
  sql(`delete from card_fee_rates where business_id='${biz}' and channel='link' and installments=3`);
  return "7,50%";
});

await step("T4", "Pagamento no cartão (InfiniteTap Visa 1x) registra taxa e líquido", async () => {
  await p.goto(`${BASE}/admin/agenda/${appt}`);
  await p.getByRole("button", { name: "Registrar pagamento" }).click();
  await p.fill("#pg-amount", "200,00");
  await p.selectOption("#pg-method", "cartao_credito");
  await p.getByTestId("card-details").waitFor();
  const prev = await p.getByTestId("card-fee-preview").innerText();
  await p.getByRole("button", { name: "Registrar", exact: true }).click();
  await p.waitForTimeout(1500);
  const r = sql(`select card_channel || ' ' || card_brand || ' ' || fee_rate || ' ' || fee_cents from payments where appointment_id='${appt}'`);
  if (r !== "tap visa 3.15 630") throw new Error(`${r} · ${prev}`);
  return `${r} · ${prev.replace(/\s+/g, " ")}`;
});

await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} passaram`);
process.exit(ok === results.length ? 0 : 1);

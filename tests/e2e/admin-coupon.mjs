/**
 * Cupom no agendamento manual pelo painel (ambiente LOCAL, após `npm run test:e2e`).
 * Ex.: a cliente pede para a Julia agendar por ela e tem um cupom ativo.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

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

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const CODE = `PAINEL${stamp}`;
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const svc = sql(`insert into services (business_id, name, price_cents, duration_minutes) values ('${biz}', 'Procedimento Cupom ${stamp}', 10000, 30) returning id`);
sql(`insert into coupons (business_id, code, discount_type, discount_value, once_per_client) values ('${biz}', '${CODE}', 'percent', 15, true)`);
const phone = `55319${stamp.padStart(8, "7")}`;
const client = sql(`insert into clients (business_id, full_name, phone) values ('${biz}', 'Gabriella ${stamp}', '${phone}') returning id`);
// dia livre, daqui a 20–40 dias, às 10:00 (encaixe garante o horário mesmo fora do expediente)
const day = sql(`select to_char((now() at time zone 'America/Sao_Paulo')::date + 20 + (${Number(stamp) % 20}), 'YYYY-MM-DD')`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
await p.goto(`${BASE}/admin/login`);
await p.fill("#email", EMAIL);
await p.fill("#password", PASSWORD);
await p.getByRole("button", { name: "Entrar" }).click();
await p.waitForURL(`${BASE}/admin`);

async function openNew() {
  await p.goto(`${BASE}/admin/agenda/novo?cliente=${client}&servico=${svc}&data=${day}&hora=10:00`);
  await p.getByTestId("admin-coupon").waitFor();
  await p.getByLabel("Encaixe", { exact: false }).check().catch(() => p.locator("input[type=checkbox]").first().check());
}

await step("C1", "Agendamento pelo painel mostra os cupons ativos e o desconto antes de salvar", async () => {
  await openNew();
  await p.selectOption("#ap-coupon", CODE);
  const preview = await p.getByTestId("admin-coupon-preview").innerText();
  if (!/R\$\s?100,00.*R\$\s?15,00.*R\$\s?85,00/s.test(preview)) throw new Error(`prévia inesperada: ${preview}`);
  return preview.replace(/\s+/g, " ");
});

let apptId = "";
await step("C2", "Ao criar, o agendamento é salvo com o cupom e o valor com desconto", async () => {
  await p.getByRole("button", { name: "Criar agendamento" }).click();
  await p.waitForURL(/\/admin\/agenda\/[0-9a-f-]{36}$/, { timeout: 15000 });
  apptId = p.url().split("/").pop();
  const row = sql(`select coupon_code||'|'||discount_cents||'|'||price_cents||'|'||original_price_cents from appointments where id='${apptId}'`);
  if (row !== `${CODE}|1500|8500|10000`) throw new Error(`banco: ${row}`);
  await p.getByText(CODE).first().waitFor();
  return row;
});

await step("C3", "Mesma cliente não usa de novo um cupom de uso único (e nada é salvo)", async () => {
  const before = sql(`select count(*) from appointments where client_id='${client}'`);
  await openNew();
  await p.fill("#ap-time", "15:00");
  await p.selectOption("#ap-coupon", CODE);
  await p.getByRole("button", { name: "Criar agendamento" }).click();
  await p.getByText("Esta cliente já usou este cupom.").first().waitFor({ timeout: 10000 });
  const after = sql(`select count(*) from appointments where client_id='${client}'`);
  if (before !== after) throw new Error("agendamento foi salvo mesmo com cupom recusado");
  return "mensagem clara para a Julia";
});

await step("C4", "Editar o agendamento mantém o cupom; remover volta ao valor cheio", async () => {
  await p.goto(`${BASE}/admin/agenda/${apptId}?editar=1`);
  await p.getByTestId("admin-coupon").waitFor();
  if ((await p.inputValue("#ap-coupon")) !== CODE) throw new Error("cupom não veio preenchido");
  await p.selectOption("#ap-coupon", "");
  if ((await p.inputValue("#ap-price")) !== "100,00") throw new Error(`valor não voltou ao cheio: ${await p.inputValue("#ap-price")}`);
  await p.getByRole("button", { name: "Salvar alterações" }).click();
  await p.waitForURL(new RegExp(`/admin/agenda/${apptId}$`), { timeout: 15000 });
  const row = sql(`select coalesce(coupon_code,'-')||'|'||discount_cents||'|'||price_cents from appointments where id='${apptId}'`);
  if (row !== "-|0|10000") throw new Error(`banco: ${row}`);
  return row;
});

await step("C5", "Etiqueta ⭐ Parceiro VIP na ficha libera o mesmo cupom quantas vezes for preciso", async () => {
  await p.goto(`${BASE}/admin/clientes/${client}`);
  await p.getByRole("button", { name: "Editar" }).click();
  await p.getByTestId("cl-permuta").locator("input").check();
  await p.getByRole("button", { name: "Salvar cliente" }).click();
  await p.getByTestId("badge-permuta").first().waitFor({ timeout: 10000 });
  if (sql(`select permuta from clients where id='${client}'`) !== "t") throw new Error("permuta não salvou");
  for (const hora of ["15:00", "16:00"]) {
    await openNew();
    await p.getByTestId("badge-permuta").waitFor();
    await p.fill("#ap-time", hora);
    await p.selectOption("#ap-coupon", CODE);
    await p.getByRole("button", { name: "Criar agendamento" }).click();
    await p.waitForURL(/\/admin\/agenda\/[0-9a-f-]{36}$/, { timeout: 15000 });
  }
  const n = sql(`select count(*) from appointments where client_id='${client}' and coupon_code='${CODE}'`);
  if (n !== "2") throw new Error(`usos com cupom: ${n}`);
  await p.goto(`${BASE}/admin/clientes?filtro=permuta`);
  await p.getByText(`Gabriella ${stamp}`).waitFor();
  return `${n} usos do cupom · filtro Parceiro VIP ok`;
});

await browser.close();
// limpeza
sql(`delete from appointments where client_id='${client}'`);
sql(`delete from coupons where business_id='${biz}' and code='${CODE}'`);
sql(`delete from clients where id='${client}'`);
sql(`delete from services where id='${svc}'`);
console.log(`\nCupom no painel: ${results.filter(Boolean).length}/${results.length} aprovados.`);
process.exit(results.every(Boolean) ? 0 : 1);

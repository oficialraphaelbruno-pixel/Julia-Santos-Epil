/**
 * Cupom com desconto maior em pacote (ambiente LOCAL):
 * 10% normal e 15% quando a cliente fecha um combo + outro procedimento.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { pickDay } from "./pick-day.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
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

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const CODE = `MULHER${stamp}`;
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const cat = sql(`select id from service_categories where business_id='${biz}' order by sort_order limit 1`);
const [combo, perna] = sql(
  `insert into services (business_id, category_id, name, price_cents, duration_minutes, is_combo) values
   ('${biz}', '${cat}', 'Combo Virilha Bumbum B${stamp}', 10000, 60, true),
   ('${biz}', '${cat}', 'Perna B${stamp}', 9000, 60, false) returning id`,
).split("\n");
const client = sql(`insert into clients (business_id, full_name, phone) values ('${biz}', 'Bruna Pacote ${stamp}', '55319${stamp.padStart(8, "5")}') returning id`);

const browser = await chromium.launch();
const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);

await step("B1", "Painel: cria o cupom com 10% e 15% em 'combo + outro procedimento'", async () => {
  await ap.goto(`${BASE}/admin/cupons`);
  await ap.getByRole("button", { name: "Novo cupom" }).click();
  await ap.fill("#cp-code", CODE);
  await ap.fill("#cp-value", "10");
  // uso livre por cliente (o teste usa a mesma cliente mais de uma vez)
  await ap.getByText("Cada cliente pode usar só 1 vez").locator("..").getByRole("switch").click();
  await ap.getByTestId("cupom-pacote-switch").click();
  await ap.fill("#cp-bonus-value", "15");
  await ap.getByTestId("cupom-pacote").scrollIntoViewIfNeeded();
  await ap.screenshot({ path: `${SHOTS}/cupom-pacote-form.png` });
  await ap.getByTestId("salvar-cupom").click();
  await ap.getByText("Cupom criado.").first().waitFor({ timeout: 10000 });
  const row = sql(`select discount_value || ' ' || bonus_condition || ' ' || bonus_discount_value || ' ' || once_per_client from coupons where code='${CODE}'`);
  if (row !== "10 combo_mais_avulso 15 false") throw new Error(row);
  const card = await ap.getByText(CODE).first().locator("xpath=ancestor::div[contains(@class,'card') or contains(@class,'rounded')][1]").innerText();
  if (!card.includes("10% de desconto (15% em combo + outro procedimento)")) throw new Error(card);
  return "10% · 15% em combo + avulso";
});

await step("B2", "Painel: o desconto maior precisa ser maior que o normal", async () => {
  await ap.getByRole("button", { name: "Novo cupom" }).click();
  await ap.fill("#cp-code", `ERRO${stamp}`);
  await ap.fill("#cp-value", "20");
  await ap.getByTestId("cupom-pacote-switch").click();
  await ap.fill("#cp-bonus-value", "15");
  await ap.getByTestId("salvar-cupom").click();
  await ap.getByText("O desconto do pacote precisa ser maior que o desconto normal.").first().waitFor({ timeout: 10000 });
  await ap.keyboard.press("Escape");
  return "recusado";
});

const cliente = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
async function review(serviceIds, phone) {
  const p = await cliente.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil`);
  for (const id of serviceIds) await p.getByTestId(`escolher-${id}`).click();
  await p.getByTestId("servicos-continuar").click();
  await pickDay(p, 13);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", "Bruna Pacote Teste");
  await p.fill("#phone", phone);
  await p.fill("#email", `pacote.${stamp}@exemplo.com.br`);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("coupon-box").waitFor();
  await p.fill("#coupon", CODE);
  await p.getByTestId("apply-coupon").click();
  await p.getByText("aplicado").waitFor({ timeout: 10000 });
  return p;
}

await step("B3", "Site: só a Perna → 10% (R$ 9,00 de desconto)", async () => {
  const p = await review([perna], `(31) 92222-${stamp.slice(0, 4)}`);
  const t = (await p.getByTestId("booking-summary").innerText()).replace(/\s+/g, " ");
  if (!t.includes("− R$ 9,00") || !t.includes("R$ 81,00")) throw new Error(t);
  await p.close();
  return "R$ 90,00 → R$ 81,00";
});

await step("B4", "Site: Combo Virilha + Bumbum + Perna → 15% (R$ 28,50 de desconto)", async () => {
  const p = await review([combo, perna], `(31) 92223-${stamp.slice(0, 4)}`);
  const t = (await p.getByTestId("booking-summary").innerText()).replace(/\s+/g, " ");
  if (!t.includes("− R$ 28,50") || !t.includes("R$ 161,50")) throw new Error(t);
  await p.screenshot({ path: `${SHOTS}/cupom-pacote-site.png`, fullPage: true });
  await p.close();
  return "R$ 190,00 → R$ 161,50";
});

await step("B5", "Só o combo (sem avulso) continua 10%", async () => {
  const r = sql(`select discount_cents from coupon_check_multi('${biz}', '${CODE}', array['${combo}']::uuid[], null, false)`);
  if (r !== "1000") throw new Error(r);
  return "R$ 10,00 de desconto";
});

await step("B6", "Agendamento manual no painel: Combo + Perna com o cupom aplica 15% e salva certo", async () => {
  const day = sql(`select to_char((now() at time zone 'America/Sao_Paulo')::date + 24, 'YYYY-MM-DD')`);
  await ap.goto(`${BASE}/admin/agenda/novo?cliente=${client}&servico=${combo}&data=${day}&hora=13:00`);
  await ap.getByTestId("ap-extra-add").selectOption(perna);
  await ap.getByTestId("ap-extra-item").first().waitFor();
  await ap.selectOption("#ap-coupon", CODE);
  const prev = await ap.getByTestId("admin-coupon-preview").innerText();
  if (!/R\$\s?190,00 − R\$\s?28,50/.test(prev)) throw new Error(prev);
  await ap.getByRole("checkbox").last().check(); // encaixe, para não depender da grade do dia
  await ap.getByRole("button", { name: "Criar agendamento" }).click();
  await ap.waitForURL(/\/admin\/agenda\/[0-9a-f-]{36}$/, { timeout: 15000 });
  const id = ap.url().split("/").pop();
  const row = sql(`select coupon_code || '|' || discount_cents || '|' || price_cents from appointments where id='${id}'`);
  sql(`update appointments set status='cancelled' where id='${id}'`);
  if (row !== `${CODE}|2850|16150`) throw new Error(row);
  return row;
});

await browser.close();
sql(`delete from coupons where code in ('${CODE}', 'ERRO${stamp}')`);
sql(`update services set status='archived' where id in ('${combo}', '${perna}')`);
const ok = results.filter(Boolean).length;
console.log(`\nCupom com desconto de pacote: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

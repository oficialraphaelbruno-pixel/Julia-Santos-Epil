/** Atendimento exclusivo para mulheres: nome masculino não prossegue no agendamento (ambiente LOCAL). */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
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

sql("delete from rate_limits");
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const before = sql(`select coalesce(terms_of_use, '<<NULL>>') from businesses where id='${biz}'`);
const RULE = "O atendimento do studio é exclusivo para mulheres, para preservar a privacidade e o conforto das clientes. Em caso de dúvida, fale com o studio antes de agendar.";
sql(`update businesses set terms_of_use = 'Termos de teste.' || E'\\n\\n' || '${RULE}' where id='${biz}'`);
const svc = sql(`select id from services where business_id='${biz}' and status='active' and show_online order by sort_order limit 1`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });

async function untilData(name, dayIndex) {
  const p = await ctx.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await pickDay(p, dayIndex);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", name);
  await p.fill("#phone", "(31) 93333-1212");
  await p.fill("#email", "teste.mulheres@exemplo.com.br");
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  return p;
}

await step("W1", "Nome masculino (João Pedro) não prossegue e abre o aviso com o trecho dos Termos", async () => {
  const p = await untilData("João Pedro Teste", 11);
  await p.getByTestId("women-only-text").waitFor({ timeout: 10000 });
  const t = await p.getByTestId("women-only-text").innerText();
  if (t !== RULE) throw new Error(t);
  if (await p.getByTestId("booking-summary").count()) throw new Error("foi para a revisão");
  await p.waitForTimeout(700); // fim da animação da janela
  await p.screenshot({ path: `${SHOTS}/so-mulheres.png` });
  await p.getByTestId("women-only-ok").click();
  if (await p.getByTestId("booking-summary").count()) throw new Error("prosseguiu depois do 'Entendi'");
  await p.close();
  return "bloqueado com o texto dos Termos";
});

await step("W2", "Nome feminino segue normalmente para a revisão", async () => {
  const p = await untilData("Maria Teste Mulheres", 11);
  await p.getByTestId("booking-summary").waitFor({ timeout: 10000 });
  if (await p.getByTestId("women-only-text").count()) throw new Error("aviso apareceu");
  await p.close();
  return "segue";
});

await step("W3", "Nome usado por homens e mulheres (Alex) não é barrado", async () => {
  const p = await untilData("Alex Souza Teste", 11);
  await p.getByTestId("booking-summary").waitFor({ timeout: 10000 });
  await p.close();
  return "segue";
});

await step("W4", "Sem a regra nos Termos, nada é bloqueado (não inventa regra)", async () => {
  sql(`update businesses set terms_of_use = 'Termos sem a regra.' where id='${biz}'`);
  const p = await untilData("Carlos Teste", 12);
  await p.getByTestId("booking-summary").waitFor({ timeout: 10000 });
  await p.close();
  return "segue";
});

await browser.close();
sql(before === "<<NULL>>" ? `update businesses set terms_of_use = null where id='${biz}'` : `update businesses set terms_of_use = $q$${before}$q$ where id='${biz}'`);
const ok = results.filter(Boolean).length;
console.log(`\nSó mulheres: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

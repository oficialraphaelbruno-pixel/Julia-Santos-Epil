/** Insights do site (ambiente LOCAL): visitas, cliques e painel. */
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
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
sql("delete from rate_limits");
sql("delete from site_events");
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const count = (w) => Number(sql(`select count(*) from site_events where business_id='${biz}' ${w}`));
const wait = async (fn, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
};

const browser = await chromium.launch();

await step("S1", "Visita vinda do Instagram conta visualização, visita e origem; celular", async () => {
  const ctx = await browser.newContext({ userAgent: IPHONE, viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/?utm_source=instagram`);
  await wait(() => count("and kind='pageview'") >= 1);
  await p.goto(`${BASE}/duvidas`);
  if (!(await wait(() => count("and kind='pageview'") >= 2))) throw new Error(`views: ${count("and kind='pageview'")}`);
  const r = sql(`select string_agg(distinct source||'/'||device, ',') from site_events where kind='pageview' and path='/'`);
  if (r !== "instagram/celular") throw new Error(r);
  const visits = sql(`select count(distinct visitor_hash) from site_events where kind='pageview'`);
  if (visits !== "1") throw new Error(`visitas: ${visits}`);
  await ctx.close();
  return `2 visualizações · 1 visita · ${r}`;
});

await step("S2", "Clique em Agendar e no WhatsApp são contados", async () => {
  const ctx = await browser.newContext({ userAgent: IPHONE.replace("17_0", "17_1"), viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/`);
  await wait(() => count("and kind='pageview'") >= 3);
  await p.locator('a[href^="/agendar/"]:visible').first().click();
  await p.waitForURL(/\/agendar\//);
  if (!(await wait(() => count("and kind='booking_click'") === 1))) throw new Error(`cliques agendar: ${count("and kind='booking_click'")}`);
  await p.goto(`${BASE}/duvidas`);
  const wa = p.locator('a[href*="wa.me"], a[href*="api.whatsapp.com"]').first();
  if (await wa.count()) {
    await wa.evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await wa.click();
    if (!(await wait(() => count("and kind='whatsapp_click'") === 1))) throw new Error("clique WhatsApp não contou");
  }
  await ctx.close();
  return "agendar + WhatsApp";
});

await step("S3", "Robôs e quem está logado no painel não contam", async () => {
  const before = count("");
  const bot = await browser.newContext({ userAgent: "Googlebot/2.1 (+http://www.google.com/bot.html)" });
  await (await bot.newPage()).goto(`${BASE}/`);
  await bot.close();
  const adm = await browser.newContext({ userAgent: IPHONE.replace("17_0", "17_2") });
  const q = await adm.newPage();
  await q.goto(`${BASE}/admin/login`);
  await q.fill("#email", "julia.teste@exemplo.com.br");
  await q.fill("#password", "TesteLocal2026");
  await q.getByRole("button", { name: "Entrar" }).click();
  await q.waitForURL(`${BASE}/admin`);
  await q.goto(`${BASE}/`);
  await q.waitForTimeout(2000);
  const after = count("");
  if (after !== before) throw new Error(`contou ${after - before} evento(s)`);

  // S4 no mesmo login: painel mostra os números
  await q.goto(`${BASE}/admin/insights?periodo=7`);
  const visitas = await q.getByTestId("ins-visitas-valor").innerText();
  const agendar = await q.getByTestId("ins-agendar-valor").innerText();
  const resumo = await q.getByTestId("insights-resumo").innerText();
  const origem = await q.getByTestId("insights-origem").innerText();
  await q.screenshot({ path: "tests/e2e/screenshots/insights.png", fullPage: true });
  await adm.close();
  if (visitas !== "2" || agendar !== "1" || !/Instagram/.test(origem)) throw new Error(`visitas ${visitas} · agendar ${agendar} · ${origem}`);
  return `painel: ${resumo.replace(/\s+/g, " ").slice(0, 120)}`;
});

await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} passaram`);
process.exit(ok === results.length ? 0 : 1);

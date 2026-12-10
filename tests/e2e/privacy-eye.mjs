/** Olhinho do painel: esconder/mostrar números e nomes na página principal (ambiente LOCAL). */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);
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
const browser = await chromium.launch();
const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
await p.goto(`${BASE}/admin/login`);
await p.fill("#email", EMAIL);
await p.fill("#password", PASSWORD);
await p.getByRole("button", { name: "Entrar" }).click();
await p.waitForURL(`${BASE}/admin`);
const blur = (sel) => p.locator(sel).first().evaluate((el) => getComputedStyle(el).filter);
const money = '[data-testid="money-Faturamento recebido"]';

await step("E1", "Ao abrir, os dados aparecem normalmente e o botão diz 'Esconder dados'", async () => {
  await p.getByTestId("privacy-toggle").waitFor();
  const f = await blur(money);
  const label = await p.getByTestId("privacy-toggle").innerText();
  if (f !== "none" || !/Esconder dados/.test(label)) throw new Error(`${f} · ${label}`);
  await p.screenshot({ path: `${SHOTS}/painel-olho-aberto.png` });
  return label;
});

await step("E2", "Clicar no olhinho embaça faturamento, números e nomes", async () => {
  await p.getByTestId("privacy-toggle").click();
  await p.waitForTimeout(400);
  const checks = [money, '[data-testid^="stat-"]', '[data-testid="money-Ticket médio"]'];
  for (const c of checks) if (!/blur/.test(await blur(c))) throw new Error(`${c} sem blur`);
  const n = await p.locator("[data-sensitive]").count();
  await p.screenshot({ path: `${SHOTS}/painel-olho-fechado.png` });
  return `${n} itens escondidos`;
});

await step("E3", "Recarregar a página mantém os dados escondidos", async () => {
  await p.reload();
  await p.getByTestId("privacy-toggle").waitFor();
  if (!/blur/.test(await blur(money))) throw new Error("voltou a aparecer");
  if (!/Mostrar dados/.test(await p.getByTestId("privacy-toggle").innerText())) throw new Error("rótulo");
  return "continua escondido";
});

await step("E4", "Clicar de novo mostra tudo", async () => {
  await p.getByTestId("privacy-toggle").click();
  await p.waitForTimeout(400); // fim da animação do embaçado
  if ((await blur(money)) !== "none") throw new Error("ainda embaçado");
  return "visível";
});

await step("E5", "Com o olhinho fechado, Financeiro, Clientes, E-mails, Insights e Agenda também ficam embaçados", async () => {
  await p.getByTestId("privacy-toggle").click(); // fecha de novo
  await p.waitForTimeout(300);
  const out = [];
  for (const path of ["/admin/financeiro", "/admin/clientes", "/admin/emails", "/admin/insights", "/admin/agenda?view=lista"]) {
    await p.goto(`${BASE}${path}`);
    await p.getByTestId("privacy-toggle").waitFor();
    const n = await p.locator("[data-sensitive]").count();
    if (!n) throw new Error(`${path}: nada marcado`);
    if (!/blur/.test(await p.locator("[data-sensitive]").first().evaluate((el) => getComputedStyle(el).filter))) throw new Error(`${path}: sem blur`);
    if (!/Mostrar dados/.test(await p.getByTestId("privacy-toggle").innerText())) throw new Error(`${path}: botão`);
    out.push(`${path.split("/")[2].split("?")[0]} ${n}`);
  }
  await p.goto(`${BASE}/admin/financeiro`);
  await p.screenshot({ path: `${SHOTS}/painel-olho-financeiro.png` });
  await p.goto(`${BASE}/admin/clientes`);
  await p.screenshot({ path: `${SHOTS}/painel-olho-clientes.png` });
  const cid = await p.locator('a[href^="/admin/clientes/"]').filter({ hasNot: p.locator('[href$="novo"]') }).first().getAttribute("href");
  await p.goto(`${BASE}${cid}`);
  if (!/blur/.test(await p.locator("[data-sensitive]").first().evaluate((el) => getComputedStyle(el).filter))) throw new Error("ficha: sem blur");
  out.push("ficha da cliente ok");
  return out.join(" · ");
});

await step("E6", "Abrir os dados numa página vale para todas", async () => {
  await p.getByTestId("privacy-toggle").click();
  await p.waitForTimeout(400);
  await p.goto(`${BASE}/admin/financeiro`);
  await p.getByTestId("privacy-toggle").waitFor();
  await p.waitForTimeout(400);
  if ((await p.locator("[data-sensitive]").first().evaluate((el) => getComputedStyle(el).filter)) !== "none") throw new Error("continua embaçado");
  return "visível em todas";
});

await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\nOlhinho do painel: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

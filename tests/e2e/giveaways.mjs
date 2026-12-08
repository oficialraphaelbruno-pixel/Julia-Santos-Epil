/**
 * Sorteios: criar, arte, regulamento/divulgação/resultado com IA (OpenAI simulada), participantes,
 * tela do sorteio com animação, suplente e travas (ambiente LOCAL).
 * Inicie o site com OPENAI_API_KEY=teste-local OPENAI_BASE_URL=http://127.0.0.1:4555/v1 npm start
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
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

// ---------- OpenAI simulada ----------
const prompts = [];
const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const r = JSON.parse(body || "{}");
    const system = r.messages?.[0]?.content ?? "";
    const user = r.messages?.[1]?.content ?? "";
    prompts.push({ system, user });
    let content = { resposta: "Olá!", respondeu: true, acoes: [] };
    if (system.includes("regulamentos")) content = { regulamento: `REGULAMENTO\n1. Quem organiza: studio.\n4. Prêmio: ${user.match(/Prêmio: (.*)/)?.[1]}\n7. Prazo para retirar: [prazo para retirar o prêmio]` };
    else if (system.includes("divulgação")) content = { instagram: "🎁 SORTEIO NO STUDIO! Siga, curta e marque 2 amigas.", whatsapp: "Oi! Tem sorteio no studio 💛" };
    else if (system.includes("anúncio do resultado")) content = { texto: `🎉 Resultado! Parabéns, ${user.match(/Ganhadoras:\n1\. (.*)/)?.[1]}!` };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(content) } }], usage: { prompt_tokens: 800, completion_tokens: 300 } }));
  });
});
await new Promise((r) => mock.listen(4555, "127.0.0.1", r));

mkdirSync("tests/e2e/screenshots", { recursive: true });
sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-5);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
sql(`update business_members set permissions='{}' where business_id='${biz}'`);
const usageBefore = Number(sql(`select coalesce(sum(prompt_tokens + completion_tokens),0) from assistant_usage_daily where business_id='${biz}'`) || 0);
const title = `Sorteio de Natal ${stamp}`;
const names = [
  "Ana Paula Souza - @anapaula",
  "Beatriz Lima - @bia.lima",
  "Carolina Mendes - @carolm",
  "Daniela Rocha - @dani.rocha",
  "Eduarda Alves - @duda.alves",
  "Fernanda Costa - @fe.costa",
  "Gabriela Pinto - @gabi.p",
  "Helena Martins - @helena.m",
  "Isabela Nunes - @isa.nunes",
  "Juliana Ramos - @ju.ramos",
  "Larissa Dias - @lari.dias",
  "Mariana Freitas - @mari.f",
  "Ana Paula Souza - @AnaPaula",
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
let gid = "";

// Arte de teste gerada na hora (não é a arte oficial do studio).
const artPage = await ctx.newPage();
await artPage.setViewportSize({ width: 800, height: 800 });
await artPage.setContent(
  `<div style="width:800px;height:800px;display:grid;place-items:center;background:linear-gradient(135deg,#f6ead2,#c9a35f 60%,#7a5d24);font-family:Georgia;color:#2b1d0a;text-align:center"><div><div style="font-size:120px">🎁</div><div style="font-size:64px">Sorteio</div><div style="font-size:30px;margin-top:12px">arte de teste</div></div></div>`,
);
const art = await artPage.screenshot({ type: "png" });
await artPage.close();

await step("S1", "criar sorteio, enviar arte e preencher as regras", async () => {
  await p.goto(`${BASE}/admin/login`);
  await p.fill("#email", EMAIL);
  await p.fill("#password", PASSWORD);
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(/\/admin(\/)?$/);
  await p.locator("aside").getByRole("link", { name: "Sorteios" }).click();
  await p.getByTestId("sorteio-novo-nome").fill(title);
  await p.getByTestId("sorteio-criar").click();
  await p.waitForURL(/\/admin\/sorteios\/[0-9a-f-]{36}$/);
  gid = p.url().split("/").pop();
  await p.locator("input[type=file]").setInputFiles({ name: "arte.png", mimeType: "image/png", buffer: art });
  await p.getByRole("button", { name: "Trocar" }).waitFor({ timeout: 15000 });
  await p.getByTestId("sorteio-premio").fill("1 sessão de depilação de buço + kit pós");
  await p.getByTestId("sorteio-qtd").fill("2");
  await p.fill("#g-date", "2026-12-20");
  await p.fill("#g-time", "19:00");
  await p.getByTestId("sorteio-como").fill("Seguir o perfil, curtir o post e marcar 2 amigas.");
  await p.getByTestId("sorteio-salvar").click();
  await p.getByText("Sorteio salvo.").waitFor();
  const row = sql(`select prize || '|' || winners_count || '|' || case when art_url like 'http%' then 't' else 'f' end || '|' || to_char(draw_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') from giveaways where id='${gid}'`);
  if (row !== "1 sessão de depilação de buço + kit pós|2|t|20/12 19:00") throw new Error(row);
  return row;
});

await step("S2", "regulamento e divulgação gerados pela IA, sem inventar dados", async () => {
  await p.getByTestId("sorteio-ia-regulamento").click();
  await p.waitForFunction(() => document.querySelector("[data-testid=sorteio-regulamento]")?.value.includes("REGULAMENTO"), null, { timeout: 15000 });
  const rules = await p.getByTestId("sorteio-regulamento").inputValue();
  if (!rules.includes("buço") || !rules.includes("[prazo")) throw new Error(rules);
  await p.getByTestId("sorteio-ia-divulgacao").click();
  await p.waitForFunction(() => document.querySelector("[data-testid=sorteio-divulgacao]")?.value.includes("INSTAGRAM"), null, { timeout: 15000 });
  await p.getByTestId("sorteio-salvar").click();
  await p.getByText("Sorteio salvo.").waitFor();
  const prompt = prompts.find((x) => x.system.includes("regulamentos"));
  if (!prompt.system.includes("Nunca invente") || !prompt.user.includes("Data e hora do sorteio: 20/12/2026")) throw new Error("prompt sem as regras");
  const usage = Number(sql(`select coalesce(sum(prompt_tokens + completion_tokens),0) from assistant_usage_daily where business_id='${biz}'`));
  if (usage - usageBefore < 2200) throw new Error(`consumo não registrado (${usage - usageBefore})`);
  if (!sql(`select rules from giveaways where id='${gid}'`).includes("REGULAMENTO")) throw new Error("não salvou");
  return "consumo registrado no crédito da IA";
});

await step("S3", "colar lista: lê nomes e @, ignora repetida", async () => {
  await p.getByTestId("sorteio-lista").fill(names.join("\n"));
  await p.getByTestId("sorteio-adicionar").click();
  await p.getByText("12 participante(s) adicionada(s) · 1 repetida(s) ignorada(s).").waitFor();
  await p.getByTestId("sorteio-contagem").getByText("12 participantes").waitFor();
  await p.screenshot({ path: "tests/e2e/screenshots/sorteio-painel.png", fullPage: true });
});

let firstWinner = "";
await step("S4", "tela do sorteio: animação, ganhadora registrada e confete", async () => {
  await p.getByTestId("sorteio-abrir-palco").click();
  await p.getByTestId("sorteio-palco").waitFor();
  await p.getByTestId("sorteio-total").getByText("12 participantes").waitFor();
  await p.waitForTimeout(800);
  await p.screenshot({ path: "tests/e2e/screenshots/sorteio-palco-pronto.png" });
  await p.getByTestId("sorteio-sortear").click();
  await p.waitForTimeout(2500);
  await p.screenshot({ path: "tests/e2e/screenshots/sorteio-girando.png" });
  // Já está registrada no banco enquanto gira (a animação só revela).
  const dbName = sql(`select pa.name from giveaway_results r join giveaway_participants pa on pa.id=r.participant_id where r.giveaway_id='${gid}' and r.position=1`);
  if (!dbName) throw new Error("resultado não registrado antes da animação");
  await p.getByTestId("sorteio-ganhadora").waitFor({ timeout: 15000 });
  await p.waitForTimeout(600);
  await p.screenshot({ path: "tests/e2e/screenshots/sorteio-ganhadora.png" });
  const shown = await p.getByTestId("sorteio-nome-ganhadora").textContent();
  const parts = dbName.split(" ");
  const expected = `${parts.slice(0, Math.min(2, parts.length - 1)).join(" ")} ${parts[parts.length - 1][0]}.`;
  if (shown !== expected) throw new Error(`na tela: ${shown} · banco: ${dbName}`);
  firstWinner = dbName;
  return `1ª: ${shown}`;
});

await step("S5", "segunda ganhadora diferente; lista travada após o sorteio", async () => {
  await p.getByTestId("sorteio-proxima").click();
  await p.getByTestId("sorteio-sortear").click();
  await p.getByTestId("sorteio-ganhadora").waitFor({ timeout: 15000 });
  if (await p.getByTestId("sorteio-proxima").count()) throw new Error("ofereceu sortear além do número de ganhadoras");
  await p.getByRole("button", { name: "Concluir" }).click();
  await p.getByTestId("sorteio-resultados").waitFor();
  const rows = sql(`select string_agg(pa.name, ',' order by r.position) from giveaway_results r join giveaway_participants pa on pa.id=r.participant_id where r.giveaway_id='${gid}'`).split(",");
  if (rows.length !== 2 || rows[0] === rows[1] || rows[0] !== firstWinner) throw new Error(rows.join(","));
  await p.getByTestId("sorteio-auditoria").getByText("entre 12 participantes").waitFor();
  if (await p.getByTestId("sorteio-lista").count()) throw new Error("ainda permite colar lista");
  return rows.join(" e ");
});

await step("S6", "desclassificar e sortear suplente", async () => {
  p.once("dialog", (d) => d.accept("Não respondeu em 48h"));
  await p.getByTestId("sorteio-resultados").getByRole("button", { name: "Desclassificar" }).first().click();
  await p.getByTestId("sorteio-suplente").waitFor();
  await p.getByTestId("sorteio-suplente").click();
  await p.getByTestId("sorteio-sortear").getByText("Sortear suplente").waitFor();
  await p.getByTestId("sorteio-sortear").click();
  await p.getByTestId("sorteio-ganhadora").getByText("Suplente sorteada").waitFor({ timeout: 15000 });
  await p.getByRole("button", { name: "Concluir" }).click();
  const r = sql(`select string_agg(position || ':' || status, ',' order by position) from giveaway_results where giveaway_id='${gid}'`);
  if (r !== "1:desclassificada,2:valida,3:valida") throw new Error(r);
  return r;
});

await step("S7", "anúncio do resultado com IA (nomes protegidos)", async () => {
  await p.getByTestId("sorteio-ia-resultado").click();
  await p.waitForFunction(() => document.querySelector("[data-testid=sorteio-resultado-texto]")?.value.includes("Resultado"), null, { timeout: 15000 });
  const prompt = prompts.find((x) => x.system.includes("anúncio do resultado"));
  if (!firstWinner || prompt.user.includes(firstWinner)) throw new Error("mandou nome completo/desclassificada para a IA");
  if (!/Total de participantes: 12/.test(prompt.user) || !/Código de conferência: [0-9a-f]{12}/.test(prompt.user)) throw new Error("sem dados de conferência");
  await p.getByTestId("sorteio-salvar").click();
  await p.getByText("Sorteio salvo.").waitFor();
});

await step("S8", "tela do sorteio no celular", async () => {
  const m = await browser.newContext({ ...devices["iPhone 13"] });
  const mp = await m.newPage();
  await mp.goto(`${BASE}/admin/login`);
  await mp.fill("#email", EMAIL);
  await mp.fill("#password", PASSWORD);
  await mp.getByRole("button", { name: "Entrar" }).click();
  await mp.waitForURL(/\/admin(\/)?$/);
  const g2 = sql(`insert into giveaways (business_id, title, prize, art_url, winners_count) select business_id, 'Celular ${stamp}', prize, art_url, 1 from giveaways where id='${gid}' returning id`);
  sql(`insert into giveaway_participants (business_id, giveaway_id, name, contact, dedupe_key) select business_id, '${g2}', name, contact, dedupe_key from giveaway_participants where giveaway_id='${gid}'`);
  await mp.goto(`${BASE}/admin/sorteios/${g2}`);
  await mp.getByTestId("sorteio-abrir-palco").click();
  await mp.getByTestId("sorteio-sortear").click();
  await mp.getByTestId("sorteio-ganhadora").waitFor({ timeout: 15000 });
  await mp.waitForTimeout(500);
  await mp.screenshot({ path: "tests/e2e/screenshots/sorteio-celular.png" });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) throw new Error("rolagem horizontal");
  await m.close();
  sql(`delete from giveaways where id='${g2}'`);
});

await step("S9", "área bloqueada: não cria nem sorteia", async () => {
  sql(`update business_members set permissions='{"sorteios": false}' where business_id='${biz}'`);
  await p.goto(`${BASE}/admin/sorteios`);
  await p.getByText("Esta área foi bloqueada").waitFor();
  await p.goto(`${BASE}/admin/sorteios/${gid}`);
  if (await p.getByTestId("sorteio-salvar").count()) throw new Error("permitiu editar");
  sql(`update business_members set permissions='{}' where business_id='${biz}'`);
});

await browser.close();
mock.close();
sql(`delete from giveaways where title like 'Sorteio de Natal %' and id <> '${gid}' and created_at < now() - interval '1 hour'`);
const ok = results.filter(Boolean).length;
console.log(`\nSorteios: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

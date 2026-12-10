/**
 * Quiz da pele (leads), página de pós-atendimento (clientes) e aba "Links para enviar" (ambiente LOCAL).
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);

const sql = (q) => execFileSync("psql", [DB_URL, "-At", "-c", q], { encoding: "utf8" }).trim();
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

mkdirSync("tests/e2e/screenshots", { recursive: true });
sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-5);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
sql(`update business_members set permissions='{}' where business_id='${biz}'`);
sql(`delete from quiz_responses where business_id='${biz}'`);
sql(`insert into services (business_id, name, price_cents, duration_minutes, post_care_text) values ('${biz}', 'Buço ${stamp}', 2500, 15, 'Depois ${stamp}: evite maquiagem na região por 24h.')`);
const browser = await chromium.launch();

async function answerAll(p, picks) {
  await p.getByTestId("quiz-comecar").click();
  for (const idx of picks) {
    const opts = p.getByTestId("quiz-opcao");
    await opts.first().waitFor();
    await opts.nth(idx).click();
    await p.waitForTimeout(450);
  }
  await p.getByTestId("quiz-resultado").waitFor({ timeout: 15000 });
}

await step("Q1", "Lead faz o quiz pelo link da bio (melhores respostas → “Sua pele está pronta”) e o resultado é registrado", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/quiz?origem=instagram`);
  await p.getByText("Descubra se sua pele está pronta para a epilação").waitFor();
  await p.screenshot({ path: "tests/e2e/screenshots/quiz-inicio.png" });
  // opção de maior pontuação em cada pergunta (ex.: "Nunca uso" lâmina, hidrata "Todos os dias")
  await answerAll(p, [3, 3, 0, 0, 3, 3, 0, 0]);
  const res = await p.getByTestId("quiz-resultado").getAttribute("data-result");
  if (res !== "ready") throw new Error(`resultado ${res}`);
  await p.getByText("Sua pele está pronta para uma epilação de excelência.").waitFor();
  const agendar = await p.getByTestId("quiz-agendar").getAttribute("href");
  if (agendar !== "/agendar/julia-santos-epil") throw new Error(`agendar: ${agendar}`);
  const wa = await p.getByTestId("quiz-whatsapp").getAttribute("href");
  if (!wa?.startsWith("https://api.whatsapp.com/send?phone=55")) throw new Error(`whatsapp: ${wa}`);
  await p.screenshot({ path: "tests/e2e/screenshots/quiz-resultado.png", fullPage: true });
  await ctx.close();
  const row = sql(`select result || '|' || score_percent || '|' || source from quiz_responses where business_id='${biz}' order by id desc limit 1`);
  if (row !== "ready|100|instagram") throw new Error(`banco: ${row}`);
  return row;
});

const leadEmail = `lead${stamp}@exemplo.com.br`;
await step("Q2", "Respostas de risco → “pedindo mais cuidado”; lead deixa o e-mail no fim do quiz", async () => {
  const p = await browser.newPage();
  await p.goto(`${BASE}/quiz`);
  // opção de menor pontuação em cada pergunta
  await answerAll(p, [0, 0, 3, 3, 0, 0, 2, 2]);
  if ((await p.getByTestId("quiz-resultado").getAttribute("data-result")) !== "needs_care") throw new Error("faixa errada");
  await p.getByText("O primeiro passo é escolher um cuidado que respeite sua pele.").waitFor();
  const form = p.getByTestId("newsletter-quiz");
  await form.locator("input[type=email]").fill(leadEmail);
  await form.getByRole("button", { name: "Quero receber" }).click();
  await p.getByTestId("newsletter-ok").waitFor();
  await p.close();
  const src = sql(`select source from newsletter_subscribers where email='${leadEmail}'`);
  if (src !== "quiz") throw new Error(`origem: ${src}`);
  return "needs_care; e-mail com origem quiz";
});

await step("P1", "Pós-atendimento personalizado: nome, cuidado do serviço feito já aberto, próximo horário e indicação", async () => {
  sql(`update referral_programs set enabled=true, reward_type='percent', reward_value=10, friend_type='fixed', friend_value=1000, reward_valid_days=60 where business_id='${biz}'`);
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/pos-atendimento?nome=raquel&servico=${encodeURIComponent(`Buço ${stamp}`)}`);
  await p.getByTestId("pos-titulo").getByText("Obrigada por vir, Raquel!").waitFor();
  await p.getByText(`Depois ${stamp}: evite maquiagem na região por 24h.`).waitFor({ state: "visible" });
  if ((await p.getByTestId("pos-agendar").getAttribute("href")) !== "/agendar/julia-santos-epil") throw new Error("agendar");
  await p.getByTestId("pos-indicacao").getByText("você ganha 10% de desconto").waitFor();
  await p.getByTestId("mel-indicacao-form").waitFor();
  await p.screenshot({ path: "tests/e2e/screenshots/pos-atendimento.png", fullPage: true });
  await ctx.close();
  sql(`update referral_programs set enabled=false where business_id='${biz}'`);
  return "nome, cuidado aberto, agendar, indicação";
});

await step("A1", "Painel: aba “Links para enviar” mostra os links e quantas pessoas fizeram o quiz; ficha da cliente tem o botão de pós-atendimento", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const ap = await ctx.newPage();
  await ap.goto(`${BASE}/admin/login`);
  await ap.fill("#email", EMAIL);
  await ap.fill("#password", PASSWORD);
  await ap.getByRole("button", { name: "Entrar" }).click();
  await ap.waitForURL(`${BASE}/admin`);
  await ap.locator("aside").getByRole("link", { name: "Links para enviar" }).click();
  await ap.waitForURL(`${BASE}/admin/links`);
  await ap.getByTestId("link-quiz-instagram").getByText("/quiz?origem=instagram").waitFor();
  const total = await ap.getByTestId("quiz-total").innerText();
  if (total.trim() !== "2") throw new Error(`total quiz: ${total}`);
  await ap.getByTestId("quiz-estatisticas").getByText("instagram (1)").waitFor();
  await ap.screenshot({ path: "tests/e2e/screenshots/links-painel.png", fullPage: true });
  const cid = sql(`insert into clients (business_id, full_name, phone, email, source) values ('${biz}', 'Raquel Pós ${stamp}', '553196${stamp}77', 'raquel${stamp}@exemplo.com.br', 'admin') returning id`).split("\n")[0];
  await ap.goto(`${BASE}/admin/clientes/${cid}`);
  const href = await ap.getByTestId("enviar-pos-atendimento").getAttribute("href");
  const text = decodeURIComponent(new URL(href).searchParams.get("text") ?? "");
  if (!href.startsWith("https://api.whatsapp.com/send?phone=553196") || !text.includes("/pos-atendimento?nome=Raquel")) throw new Error(`link: ${href}`);
  await ctx.close();
  return "links, estatística por origem e botão na ficha";
});

sql(`update services set status='archived' where name='Buço ${stamp}'`);
await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\nQuiz e pós-atendimento: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

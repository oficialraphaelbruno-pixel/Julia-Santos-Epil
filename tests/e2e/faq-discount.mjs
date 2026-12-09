/**
 * "Quero saber sobre desconto" no FAQ (ambiente LOCAL). Usa uma OpenAI simulada em 127.0.0.1:4555 —
 *   OPENAI_API_KEY=teste-local OPENAI_BASE_URL=http://127.0.0.1:4555/v1 npm start
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";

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

let lastSystem = "";
let lastUser = "";
const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const msgs = JSON.parse(body || "{}").messages ?? [];
    lastSystem = msgs.find((m) => m.role === "system")?.content ?? "";
    lastUser = msgs[msgs.length - 1]?.content ?? "";
    const reply = { resposta: "Os cupons chegam por e-mail para quem se inscreve 💛 Quer receber?", respondeu: true, acoes: ["novidades"] };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(reply) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
  });
});
await new Promise((r) => mock.listen(4555, "127.0.0.1", r));

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const assistantBefore = sql(`select enabled from assistant_settings where business_id='${biz}'`);
sql(`update assistant_settings set enabled=true where business_id='${biz}'`);
const mail1 = `desconto${stamp}@exemplo.com.br`;
const mail2 = `meldesc${stamp}@exemplo.com.br`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const p = await ctx.newPage();

await step("D1", "FAQ: 'Quero saber sobre desconto' abre a explicação dos cupons", async () => {
  await p.goto(`${BASE}/duvidas`);
  await p.getByTestId("faq-desconto-abrir").click();
  const txt = await p.getByTestId("faq-desconto-conteudo").innerText();
  if (!/Tem um cupom de desconto\?/.test(txt) || !/um cupom por agendamento/i.test(txt)) throw new Error(txt.slice(0, 200));
  return "explicação ok";
});

await step("D2", "Inscrição pelo FAQ grava o e-mail com a etiqueta 'desconto'", async () => {
  await p.getByTestId("faq-desconto-conteudo").locator("input[type=email]").fill(mail1);
  await p.getByTestId("faq-desconto-conteudo").locator("button[type=submit]").click();
  await p.getByTestId("newsletter-ok").waitFor();
  const r = sql(`select source || ' ' || array_to_string(interests, ',') from newsletter_subscribers where email='${mail1}'`);
  if (r !== "faq desconto") throw new Error(r);
  return r;
});

await step("D3", "'Tirar dúvidas com a Mel' abre a Mel já perguntando sobre descontos (com regras de cupom no conhecimento)", async () => {
  await p.getByTestId("faq-desconto-mel").click();
  await p.getByText("Os cupons chegam por e-mail").first().waitFor({ timeout: 15000 });
  if (!/descontos e cupons/i.test(lastUser)) throw new Error(`pergunta: ${lastUser}`);
  if (!/# Descontos e cupons/.test(lastSystem) || !/Nunca informe nem invente códigos de cupom/.test(lastSystem)) throw new Error("sem regras de desconto no prompt");
  return "Mel respondeu";
});

await step("D4", "E-mail deixado na Mel depois de falar de desconto também recebe a etiqueta", async () => {
  const box = p.getByTestId("mel-action-novidades");
  await box.locator("input[type=email]").fill(mail2);
  await box.locator("button[type=submit]").click();
  await box.getByTestId("newsletter-ok").waitFor();
  const r = sql(`select source || ' ' || array_to_string(interests, ',') from newsletter_subscribers where email='${mail2}'`);
  if (r !== "assistente desconto") throw new Error(r);
  return r;
});

await step("D5", "Painel: filtro '🏷️ Quer saber de descontos' na lista de e-mails", async () => {
  const a = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const q = await a.newPage();
  await q.goto(`${BASE}/admin/login`);
  await q.fill("#email", "julia.teste@exemplo.com.br");
  await q.fill("#password", "TesteLocal2026");
  await q.getByRole("button", { name: "Entrar" }).click();
  await q.waitForURL(`${BASE}/admin`);
  await q.goto(`${BASE}/admin/emails?interesse=desconto&q=${stamp}`);
  const tags = await q.getByTestId("tag-interesse").count();
  if (tags !== 2) throw new Error(`etiquetas: ${tags}`);
  const csv = await (await a.request.get(`${BASE}/admin/exportar/emails.csv?interesse=desconto&q=${stamp}`)).text();
  if (!csv.includes(mail1) || !csv.includes("Quer saber de descontos")) throw new Error(csv.slice(0, 200));
  await a.close();
  return "2 com etiqueta · CSV ok";
});

sql(`update assistant_settings set enabled='${assistantBefore === "t" ? "t" : "f"}' where business_id='${biz}'`);
sql(`delete from newsletter_subscribers where email in ('${mail1}','${mail2}')`);
await browser.close();
mock.close();
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} passaram`);
process.exit(ok === results.length ? 0 : 1);

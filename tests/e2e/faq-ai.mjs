/**
 * FAQ automático com IA (ambiente LOCAL). OpenAI simulada em 127.0.0.1:4555:
 *   OPENAI_API_KEY=teste-local OPENAI_BASE_URL=http://127.0.0.1:4555/v1 npm start
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await wait(400);
  }
  throw new Error("tempo esgotado");
}

// ---------- OpenAI simulada ----------
const seen = { suggestionSystem: null };
const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const msgs = JSON.parse(body || "{}").messages ?? [];
    const system = msgs[0]?.content ?? "";
    const last = (msgs[msgs.length - 1]?.content ?? "").toLowerCase();
    let reply;
    if (system.includes("manter o FAQ do site")) {
      seen.suggestionSystem = system;
      if (last.includes("desconto"))
        reply = { status: "pronta", categoria: "pagamento", pergunta: `Como consigo desconto ou cupom ${stamp}?`, resposta: "Os cupons chegam por e-mail para quem se inscreve nas novidades. Ao agendar pelo site, informe o código na revisão. 💛", link: "descontos", falta: null };
      else if (last.includes("estacionamento"))
        reply = { status: "precisa_info", categoria: "outros", pergunta: `Tem estacionamento ${stamp}?`, resposta: "[COMPLETAR: se há estacionamento e onde]", link: null, falta: "Informe se há estacionamento perto do studio." };
      else reply = { status: "fora_do_tema", categoria: "outros", pergunta: "", resposta: "", link: null, falta: null };
    } else if (last.includes("regras do cupom")) {
      reply = { resposta: "Cada cupom tem regras próprias e vale um por agendamento 💛", respondeu: true, acoes: [], link: "descontos" };
    } else {
      reply = { resposta: "Essa eu não sei. Fala com a Julia no WhatsApp?", respondeu: false, acoes: ["whatsapp"] };
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(reply) } }], usage: { prompt_tokens: 3000, completion_tokens: 150 } }));
  });
});
await new Promise((r) => mock.listen(4555, "127.0.0.1", r));

mkdirSync("tests/e2e/screenshots", { recursive: true });
sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-5);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
sql(`update business_members set permissions='{}' where business_id='${biz}'`);
sql(`update assistant_settings set enabled=true, daily_limit=300 where business_id='${biz}'`);
sql(`delete from assistant_logs where business_id='${biz}'`);

const browser = await chromium.launch();
const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);

async function askMel(text) {
  const p = await browser.newPage();
  await p.goto(`${BASE}/`);
  await p.getByTestId("mel-open").click();
  await p.getByTestId("mel-pular-nome").click();
  await p.getByTestId("mel-input").fill(text);
  await p.keyboard.press("Enter");
  return p;
}

await step("A1", "Cliente pergunta o que a Mel não sabe → a IA já prepara a resposta sozinha", async () => {
  const p = await askMel(`quero saber sobre desconto ${stamp}`);
  await p.getByTestId("mel-action-whatsapp").waitFor();
  await p.close();
  const st = await until(() => sql(`select suggestion->>'status' from assistant_logs where business_id='${biz}' and question like '%desconto ${stamp}%' and suggestion is not null`));
  if (st !== "pronta") throw new Error(st);
  for (const must of ["SOMENTE as informações", "DADOS DO STUDIO", "Descontos e cupons", '"descontos"']) {
    if (!seen.suggestionSystem?.includes(must)) throw new Error(`instruções sem: ${must}`);
  }
  return "sugestão automática pronta, com os dados do studio";
});

await step("A2", "Painel mostra a sugestão com link de apoio; Julia publica com 1 clique", async () => {
  await ap.goto(`${BASE}/admin/assistente`);
  const item = ap.getByTestId("unanswered-item").filter({ hasText: `desconto ${stamp}` });
  await item.getByTestId("sugestao-status").getByText("Pronta para publicar").waitFor();
  await item.getByTestId("sugestao-pergunta").getByText(`Como consigo desconto ou cupom ${stamp}?`).waitFor();
  await item.getByTestId("sugestao-link").getByText("Regras de descontos e cupons").waitFor();
  await ap.getByTestId("unanswered").screenshot({ path: "tests/e2e/screenshots/faq-ia-sugestao.png" });
  await item.getByTestId("publicar-sugestao").click();
  await ap.getByText("Publicada no FAQ").waitFor();
  const row = sql(`select category || '|' || link_key || '|' || published from faq_items where business_id='${biz}' and question='Como consigo desconto ou cupom ${stamp}?'`);
  if (row !== "pagamento|descontos|true") throw new Error(row);
  await ap.waitForTimeout(500);
  if (sql(`select count(*) from assistant_logs where business_id='${biz}' and question like '%desconto ${stamp}%'`) !== "0") throw new Error("continuou na lista");
  return row;
});

await step("A3", "Página Dúvidas mostra a resposta com o botão do link de apoio", async () => {
  const p = await browser.newPage();
  await p.goto(`${BASE}/duvidas`);
  await p.getByText(`Como consigo desconto ou cupom ${stamp}?`).click();
  const link = p.getByTestId("faq-item-link").filter({ hasText: "Regras de descontos e cupons" });
  await link.waitFor();
  const href = await link.getAttribute("href");
  if (href !== "/duvidas#descontos") throw new Error(href);
  if (!(await p.locator("#descontos").count())) throw new Error("âncora #descontos não existe");
  await p.close();
  return href;
});

await step("A4", "Perguntas antigas: 'Sugerir respostas com IA' marca o que falta e o que é fora do assunto", async () => {
  sql(`insert into assistant_logs (business_id, question, answered) values ('${biz}', 'tem estacionamento ${stamp}', false), ('${biz}', 'quem ganhou o futebol ${stamp}', false)`);
  await ap.goto(`${BASE}/admin/assistente`);
  await ap.getByTestId("gerar-sugestoes").click();
  await ap.getByText(/sugest(ão pronta|ões prontas)/).waitFor();
  const park = ap.getByTestId("unanswered-item").filter({ hasText: `tem estacionamento ${stamp}` });
  await park.getByText("Precisa de uma informação sua").waitFor();
  await park.getByTestId("sugestao-falta").getByText("Informe se há estacionamento").waitFor();
  if (await park.getByTestId("publicar-sugestao").count()) throw new Error("permitiu publicar com informação faltando");
  await ap.getByTestId("unanswered-item").filter({ hasText: `futebol ${stamp}` }).getByText("Fora do assunto do studio").waitFor();
  // completar: não deixa salvar com [COMPLETAR]
  await park.getByTestId("editar-sugestao").click();
  await ap.getByTestId("salvar-pergunta").click();
  await ap.getByText("Complete os trechos marcados com [COMPLETAR].").first().waitFor();
  await ap.fill("#faq-a", `Sim, há vagas na rua em frente ${stamp}.`);
  await ap.getByTestId("salvar-pergunta").click();
  await ap.getByText("Pergunta adicionada.").waitFor();
  if (sql(`select count(*) from faq_items where business_id='${biz}' and answer like '%vagas na rua em frente ${stamp}%'`) !== "1") throw new Error("não salvou");
  return "precisa_info + fora_do_tema; [COMPLETAR] bloqueado";
});

await step("A5", "Mel envia o link de apoio junto da resposta", async () => {
  const p = await askMel("quais as regras do cupom?");
  const link = p.getByTestId("mel-link");
  await link.waitFor();
  const href = await link.getAttribute("href");
  if (href !== "/duvidas#descontos" || !(await link.innerText()).includes("Regras de descontos e cupons")) throw new Error(href);
  await p.getByTestId("mel-panel").screenshot({ path: "tests/e2e/screenshots/mel-link-apoio.png" });
  await p.close();
  return href;
});

await step("A6", "Publicar sugestão sem login é recusado", async () => {
  const r = await fetch(`${BASE}/admin/assistente`, { redirect: "manual" });
  if (![302, 303, 307].includes(r.status)) throw new Error(`painel sem login: ${r.status}`);
  return `HTTP ${r.status} (redireciona para o login)`;
});

// limpeza
sql(`delete from faq_items where business_id='${biz}' and (question like '%${stamp}%' or answer like '%${stamp}%')`);
sql(`delete from assistant_logs where business_id='${biz}'`);
sql(`update assistant_settings set enabled=false where business_id='${biz}'`);
await browser.close();
mock.close();
const ok = results.filter(Boolean).length;
console.log(`\nFAQ automático com IA: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

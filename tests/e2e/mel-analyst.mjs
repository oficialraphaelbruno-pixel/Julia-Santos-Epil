/**
 * Mel Analista (painel do ADM Supremo) — ambiente LOCAL.
 * Usa uma OpenAI falsa em 127.0.0.1:4555 (inicie o site com OPENAI_BASE_URL=http://127.0.0.1:4555/v1).
 * A IA falsa pede uma "ferramenta" e monta o relatório com os dados reais devolvidos pelo sistema.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import http from "node:http";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "raphael.teste@exemplo.com.br";
const OWNER = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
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

// ---- OpenAI falsa com "ferramentas" ----
const seen = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    const msgs = body.messages ?? [];
    const sys = msgs[0]?.content ?? "";
    const name = (sys.match(/Comece exatamente com "Olá, ([^!]+)!/) ?? [])[1] ?? "?";
    const last = msgs.at(-1);
    const reply = (message) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: 50, completion_tokens: 30 } }));
    };
    if (last?.role === "tool") {
      const data = JSON.parse(last.content);
      seen.push(data);
      if (data.aniversariantes) {
        const lines = data.aniversariantes.map((a) => `- **${a.dia}** — ${a.cliente}`).join("\n");
        return reply({ content: `Olá, ${name}! 💛 Analisei as aniversariantes do mês ${data.mes}.\n\n**Resumo**\n- São **${data.quantidade}** clientes.\n\n**Lista**\n${lines}\n\n**O que fazer agora**\n- Mande um carinho pelo WhatsApp no dia.` });
      }
      return reply({ content: `Olá, ${name}! 💛 Analisei o financeiro de ${data.periodo}.\n\n**Resumo**\n- Total bruto: **${data.total_bruto}**\n- Taxas de cartão: **${data.total_taxas_cartao}**\n- Líquido: **${data.total_liquido_apos_taxas_e_estornos}**` });
    }
    const q = String(last?.content ?? "").toLowerCase();
    const proximoMes = ((new Date().getMonth() + 1) % 12) + 1;
    const call = q.includes("aniversário")
      ? { name: "aniversariantes", arguments: JSON.stringify({ mes: proximoMes }) }
      : { name: "resumo_financeiro", arguments: "{}" };
    if (!body.tools?.length) return reply({ content: "sem ferramentas" });
    reply({ content: null, tool_calls: [{ id: `call_${Date.now()}`, type: "function", function: call }] });
  });
});
await new Promise((r) => fake.listen(4555, "127.0.0.1", r));

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const nextMonth = String(((new Date().getMonth() + 1) % 12) + 1).padStart(2, "0");
const cli = sql(`insert into clients (business_id, full_name, phone, birthday) values ('${biz}', 'Aniversariante Analista ${stamp}', '55319${stamp.padStart(8, "2")}', '1990-${nextMonth}-07') returning id`);
const prevName = sql(`select coalesce(full_name,'') from profiles p join auth.users u on u.id=p.id where u.email='${ADMIN}'`);
sql(`update profiles set full_name='Rapha' where id=(select id from auth.users where email='${ADMIN}')`);

const browser = await chromium.launch();
async function login(email) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/admin/login`);
  await p.fill("#email", email);
  await p.fill("#password", PASSWORD);
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(`${BASE}/admin`);
  return p;
}

const owner = await login(OWNER);
await step("N1", "Dona do studio (não é ADM Supremo) não vê o menu nem entra na Mel Analista", async () => {
  if (await owner.getByRole("link", { name: "Mel Analista" }).count()) throw new Error("menu aparece");
  await owner.goto(`${BASE}/admin/mel-analista`);
  await owner.waitForURL(/\/admin\?erro=permissao/);
  return "bloqueado";
});

const p = await login(ADMIN);
await step("N2", "ADM Supremo vê 'Mel Analista' no menu e as sugestões de perguntas", async () => {
  await p.getByRole("link", { name: "Mel Analista" }).first().click();
  await p.waitForURL(`${BASE}/admin/mel-analista`);
  const n = await p.getByTestId("analyst-suggestion").count();
  if (n < 4) throw new Error(`${n} sugestões`);
  return `${n} sugestões`;
});

await step("N3", "Pergunta de aniversariantes: a Mel consulta os dados e responde 'Olá, Rapha!' com a lista real", async () => {
  await p.getByTestId("analyst-input").fill("Quais são as clientes que vão fazer aniversário no próximo mês?");
  await p.getByTestId("analyst-send").click();
  const ans = p.getByTestId("analyst-answer").last();
  await ans.waitFor({ timeout: 30000 });
  const t = await ans.innerText();
  if (!t.startsWith("Olá, Rapha!") || !t.includes(`Aniversariante Analista ${stamp}`) || !t.includes(`07/${nextMonth}`)) throw new Error(t.slice(0, 200));
  await p.screenshot({ path: `${SHOTS}/mel-analista.png`, fullPage: true });
  return `${seen.at(-1).quantidade} aniversariante(s) no mês ${nextMonth}`;
});

await step("N4", "Pergunta do banco x painel: usa o resumo financeiro real (bruto, taxas, líquido)", async () => {
  await p.getByTestId("analyst-input").fill("No meu banco está R$ 1.000 e no painel está outro valor. Preciso de um relatório completo.");
  await p.getByTestId("analyst-send").click();
  await p.getByTestId("analyst-answer").nth(1).waitFor({ timeout: 30000 });
  const t = await p.getByTestId("analyst-answer").nth(1).innerText();
  const r = seen.at(-1);
  if (!t.includes(r.total_bruto) || !t.includes("Taxas de cartão")) throw new Error(t.slice(0, 200));
  return `bruto ${r.total_bruto} · taxas ${r.total_taxas_cartao} · líquido ${r.total_liquido_apos_taxas_e_estornos}`;
});

await step("N5", "O consumo da IA entra no controle de crédito da assistente", async () => {
  const n = sql(`select coalesce(sum(prompt_tokens),0) from assistant_usage_daily where business_id='${biz}' and day = (now() at time zone 'America/Sao_Paulo')::date`);
  if (!(Number(n) > 0)) throw new Error(n);
  return `${n} tokens hoje`;
});

await browser.close();
fake.close();
sql(`update profiles set full_name=${prevName ? `'${prevName}'` : "null"} where id=(select id from auth.users where email='${ADMIN}')`);
sql(`delete from clients where id='${cli}'`);
const ok = results.filter(Boolean).length;
console.log(`\nMel Analista: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

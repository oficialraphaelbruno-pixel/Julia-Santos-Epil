/**
 * Concluir atendimento com o acerto do restante (ambiente LOCAL):
 * recebido (entra no caixa), dispensado (não entra) e a trava "recebido + desconto > restante".
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
const MAIL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);
const sql = (q) => execFileSync("psql", [DB_URL, "-qAt", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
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
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
const svc = sql(`select id from services where business_id='${biz}' and status='active' and not is_combo order by sort_order limit 1`);
const client = sql(`insert into clients (business_id, full_name, phone) values ('${biz}', 'Patrícia Acerto ${stamp}', '5531${(9e8 + Number(stamp) * 10 + 5).toString().slice(0, 9)}') returning id`).split("\n")[0];
let seq = 0;
function appt() {
  seq++;
  const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${svc}', '${client}', date_trunc('day', now()) - interval '${seq} days' + interval '2 hours ${seq * 3} minutes', date_trunc('day', now()) - interval '${seq} days' + interval '2 hours ${seq * 3 + 2} minutes', 'AG-AC${stamp}${seq}', 'Combo teste', 8400, 2, 'confirmed', 'admin') returning id`).split("\n")[0];
  sql(`insert into payments (business_id, appointment_id, client_id, kind, method, amount_cents, notes) values ('${biz}', '${a}', '${client}', 'pagamento', 'pix', 4200, 'Sinal do agendamento')`);
  return a;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
await p.goto(`${BASE}/admin/login`);
await p.fill("#email", EMAIL);
await p.fill("#password", PASSWORD);
await p.getByRole("button", { name: "Entrar" }).click();
await p.waitForURL(`${BASE}/admin`);
const cash = (id) => sql(`select coalesce(sum(amount_cents),0) || '|' || coalesce(sum(discount_cents),0) from payments where appointment_id='${id}'`);

await step("Q1", "Concluir com restante → pergunta; 'dispensei' quita sem entrar dinheiro no caixa", async () => {
  const a = appt();
  await p.goto(`${BASE}/admin/agenda/${a}`);
  await p.getByTestId("btn-concluir").click();
  await p.getByTestId("settle-dialog").waitFor();
  await p.screenshot({ path: `${SHOTS}/concluir-restante.png` });
  await p.getByTestId("settle-dispensado").click();
  await p.getByText("Restante dispensado").first().waitFor();
  const st = sql(`select status from appointments where id='${a}'`);
  if (st !== "completed" || cash(a) !== "4200|4200") throw new Error(`${st} ${cash(a)}`);
  await p.getByText("Quitado").first().waitFor();
  return "caixa R$ 42 (só o sinal) · quitado";
});

await step("Q2", "Concluir com 'recebi no Pix' registra o restante no caixa", async () => {
  const a = appt();
  await p.goto(`${BASE}/admin/agenda/${a}`);
  await p.getByTestId("btn-concluir").click();
  await p.getByTestId("settle-pix").click();
  await p.getByText("Restante registrado").first().waitFor();
  if (cash(a) !== "8400|0") throw new Error(cash(a));
  return "caixa R$ 84";
});

await step("Q3", "Concluir com 'vai pagar depois' deixa a receber", async () => {
  const a = appt();
  await p.goto(`${BASE}/admin/agenda/${a}`);
  await p.getByTestId("btn-concluir").click();
  await p.getByTestId("settle-depois").click();
  await p.getByText("a receber").first().waitFor();
  if (cash(a) !== "4200|0" || sql(`select status from appointments where id='${a}'`) !== "completed") throw new Error(cash(a));
  return "restante R$ 42 a receber";
});

await step("Q4", "Registro manual: 'recebido R$ 42 + desconto R$ 42' num restante de R$ 42 é recusado; 0 + desconto funciona", async () => {
  const a = appt();
  await p.goto(`${BASE}/admin/agenda/${a}`);
  await p.getByRole("button", { name: /Registrar pagamento/ }).click();
  await p.fill("#pg-amount", "42,00");
  await p.fill("#pg-disc", "42,00");
  await p.getByRole("button", { name: /^Registrar$|Salvar pagamento|Registrar pagamento/ }).last().click();
  await p.getByText("passam do que falta receber").first().waitFor();
  await p.fill("#pg-amount", "0");
  await p.getByRole("button", { name: /^Registrar$|Salvar pagamento|Registrar pagamento/ }).last().click();
  await p.getByText("Pagamento registrado.").first().waitFor();
  if (cash(a) !== "4200|4200") throw new Error(cash(a));
  return "trava ok";
});

await step("Q5", "Serviço sem texto de cuidados também envia o e-mail, com o convite do Google", async () => {
  const bare = sql(`insert into services (business_id, name, price_cents, duration_minutes) values ('${biz}', 'Combo sem texto ${stamp}', 8400, 30) returning id`).split("\n")[0];
  const url = sql(`select coalesce(google_review_url,'') from businesses where id='${biz}'`);
  sql(`update businesses set google_review_url='https://share.google/teste${stamp}' where id='${biz}'`);
  const to = `pos${stamp}@exemplo.com.br`;
  sql(`update clients set email='${to}' where id='${client}'`);
  try {
    const a = appt();
    sql(`update appointments set service_id='${bare}', service_name='Combo sem texto ${stamp}' where id='${a}'`);
    await p.goto(`${BASE}/admin/agenda/${a}`);
    await p.getByTestId("btn-concluir").click();
    await p.getByTestId("settle-pix").click();
    await p.getByText("Restante registrado").first().waitFor();
    let msg;
    for (let i = 0; i < 20 && !msg; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
      msg = list.messages?.[0];
    }
    if (!msg) throw new Error("e-mail não chegou");
    const full = await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json();
    if (!msg.Subject.startsWith("Obrigada pela sua visita")) throw new Error(msg.Subject);
    if (!full.HTML.includes(`https://share.google/teste${stamp}`)) throw new Error("sem link do Google");
    if (/Seguem os cuidados/.test(full.Text)) throw new Error("prometeu cuidados que não existem");
    return msg.Subject;
  } finally {
    sql(`update businesses set google_review_url=nullif('${url}','') where id='${biz}'`);
    sql(`update services set status='inactive' where id='${bare}'`);
  }
});

await browser.close();
sql(`update appointments set status='cancelled' where reference_code like 'AG-AC${stamp}%'`);
const ok = results.filter(Boolean).length;
console.log(`\nConcluir com acerto do restante: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

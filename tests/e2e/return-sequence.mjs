/**
 * Sequência de retorno: e-mail 1 → quiz (e-mail 2) → e-mail 3 pelas respostas (ambiente LOCAL).
 * Usa o Mailpit do Supabase local (127.0.0.1:54324) e o CRON_SECRET do .env.local.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
const MAILPIT = "http://127.0.0.1:54324";
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);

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
async function waitMail(to, subjectPart, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((x) => x.json()).catch(() => null);
    const m = r?.messages?.find((x) => x.Subject.includes(subjectPart));
    if (m) return fetch(`${MAILPIT}/api/v1/message/${m.ID}`).then((x) => x.json());
    await new Promise((res) => setTimeout(res, 600));
  }
  throw new Error(`e-mail "${subjectPart}" para ${to} não chegou`);
}
async function countMail(to) {
  const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((x) => x.json());
  return (r?.messages ?? []).length;
}
const cron = () => fetch(`${BASE}/api/cron/lembretes`, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }).then((r) => r.json());
const urlIn = (text, re) => (text.match(re) ?? [])[0];

mkdirSync("tests/e2e/screenshots", { recursive: true });
sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-5);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
sql(`update business_members set permissions='{}' where business_id='${biz}'`);
const [svc, svcName] = sql(`select id || '|' || name from services where business_id='${biz}' and status='active' order by created_at limit 1`).split("|");

function newClient(name, minute) {
  const email = `${name.toLowerCase()}${stamp}@exemplo.com.br`;
  const cid = sql(
    `insert into clients (business_id, full_name, phone, email, marketing_consent, marketing_consent_at, source) values ('${biz}', '${name} Retorno', '553197${stamp}${minute}', '${email}', true, now(), 'admin') returning id`,
  ).split("\n")[0];
  sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, status, reference_code, service_name, price_cents, duration_minutes)
       select b.id, p.id, '${svc}', '${cid}', ((now() at time zone 'America/Sao_Paulo')::date - 30 + time '05:${minute}') at time zone 'America/Sao_Paulo',
              ((now() at time zone 'America/Sao_Paulo')::date - 30 + time '05:${minute}' + interval '5 minutes') at time zone 'America/Sao_Paulo', 'completed', 'AG-Q${stamp}${minute}', '${svcName}', 4500, 5
       from businesses b join professionals p on p.business_id=b.id where b.id='${biz}' limit 1`);
  return { cid, email };
}
// libera os horários usados por execuções anteriores deste teste
sql(`update appointments set status='cancelled' where reference_code like 'AG-Q%' and status <> 'cancelled'`);

const browser = await chromium.launch();
const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);

await step("R1", "Painel: Julia liga a sequência com quiz (30 dias, +7 dias, +72h)", async () => {
  sql(`update assistant_settings set followup_return_days=null, followup_quiz_enabled=false where business_id='${biz}'`);
  await ap.goto(`${BASE}/admin/follow-up`);
  const form = ap.getByTestId("followup-settings");
  await form.getByTestId("followup-retorno").click();
  await form.getByTestId("followup-dias").fill("30");
  await form.getByTestId("followup-quiz").click();
  await form.getByTestId("followup-dias-2").fill("7");
  await form.getByTestId("followup-horas-3").fill("72");
  await form.getByTestId("followup-salvar").click();
  await ap.getByText("Sequência ligada: e-mail 30 dias depois, quiz 7 dias depois e o último 72h depois.").waitFor();
  const row = sql(`select followup_return_days || '|' || followup_quiz_enabled || '|' || followup_second_days || '|' || followup_third_hours from assistant_settings where business_id='${biz}'`);
  if (row !== "30|true|7|72") throw new Error(row);
  await form.screenshot({ path: "tests/e2e/screenshots/followup-sequencia.png" });
  return row;
});

const carla = newClient("Carla", "10");
let token = null;
await step("R2", "E-mail 1 (texto aprovado) sai 30 dias depois, com link de sair da lista", async () => {
  await cron();
  const m = await waitMail(carla.email, "Que tal agendar seu próximo horário, Carla? 💛");
  if (!m.Text.includes("Foi um prazer te receber!") || !m.Text.includes("/agendar/julia-santos-epil")) throw new Error("conteúdo");
  const sair = urlIn(m.Text, /http\S+\/retorno\/[A-Za-z0-9_-]{43}\/sair/);
  if (!sair) throw new Error("sem link de sair");
  token = sair.split("/retorno/")[1].split("/")[0];
  if (!m.HTML.includes("Não quero mais receber estes e-mails")) throw new Error("rodapé sem descadastro");
  writeFileSync("tests/e2e/screenshots/email-retorno-1.html", m.HTML);
  if (sql(`select count(*) from return_followups where client_id='${carla.cid}' and email1_at is not null`) !== "1") throw new Error("sequência não registrada");
  return "e-mail 1 + sequência registrada";
});

let quizLink = null;
await step("R3", "7 dias depois sem agendar: e-mail 2 com o quiz e 'Prefiro já agendar'", async () => {
  sql(`update return_followups set email1_at = now() - interval '8 days' where client_id='${carla.cid}'`);
  await cron();
  const m = await waitMail(carla.email, "1 minutinho?");
  quizLink = urlIn(m.Text, /http\S+\/retorno\/[A-Za-z0-9_-]{43}(?=\s)/);
  if (!quizLink || !quizLink.endsWith(token)) throw new Error(`link do quiz: ${quizLink}`);
  if (!m.Text.includes(`?servico=${svc}`)) throw new Error("sem 'prefiro já agendar' com o procedimento");
  writeFileSync("tests/e2e/screenshots/email-retorno-2.html", m.HTML);
  return "quiz enviado";
});

await step("R4", "Cliente responde o quiz no celular: recomendação leva a agendar o mesmo procedimento", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const p = await ctx.newPage();
  await p.goto(quizLink.replace(/^https?:\/\/[^/]+/, BASE));
  await p.getByTestId("retorno-inicio").getByText("Oi, Carla!").waitFor();
  await p.screenshot({ path: "tests/e2e/screenshots/retorno-quiz-inicio.png", fullPage: true });
  await p.getByTestId("retorno-comecar").click();
  const pick = async (label) => {
    await p.getByTestId("retorno-opcao").filter({ hasText: label }).click();
    await p.waitForTimeout(450);
  };
  await pick("Já voltaram a crescer");
  await p.screenshot({ path: "tests/e2e/screenshots/retorno-quiz-pergunta.png", fullPage: true });
  await pick("Ótima, macia");
  await pick("Encontrar um horário na correria");
  await pick(`Repetir ${svcName}`);
  const res = p.getByTestId("retorno-resultado");
  await res.waitFor();
  if ((await res.getAttribute("data-primary")) !== "agendar_mesmo") throw new Error("ação principal");
  const href = await p.getByTestId("retorno-agendar").getAttribute("href");
  if (href !== `/agendar/julia-santos-epil?servico=${svc}`) throw new Error(href);
  await p.screenshot({ path: "tests/e2e/screenshots/retorno-quiz-resultado.png", fullPage: true });
  await ctx.close();
  const saved = sql(`select quiz->>'impede' from return_followups where client_id='${carla.cid}'`);
  if (saved !== "tempo") throw new Error(saved);
  return href;
});

await step("R5", "72h depois sem agendar: e-mail 3 feito a partir das respostas (sem repetir)", async () => {
  sql(`update return_followups set email2_at = now() - interval '73 hours' where client_id='${carla.cid}'`);
  await cron();
  const m = await waitMail(carla.email, "seu horário em um minutinho");
  if (!m.Text.includes("Obrigada por responder o quiz") || !m.Text.includes(`?servico=${svc}`)) throw new Error("conteúdo");
  writeFileSync("tests/e2e/screenshots/email-retorno-3.html", m.HTML);
  await cron();
  await new Promise((r) => setTimeout(r, 1200));
  const n = await countMail(carla.email);
  if (n !== 3) throw new Error(`${n} e-mails`);
  return "3 e-mails no total";
});

await step("R6", "Quem agenda sai da sequência sozinha (não recebe o quiz)", async () => {
  const bia = newClient("Bia", "20");
  await cron();
  await waitMail(bia.email, "Que tal agendar");
  sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, status, reference_code, service_name, price_cents, duration_minutes)
       select b.id, p.id, '${svc}', '${bia.cid}', now() + interval '20 days', now() + interval '20 days 5 minutes', 'pending', 'AG-Q${stamp}21', '${svcName}', 4500, 5
       from businesses b join professionals p on p.business_id=b.id where b.id='${biz}' limit 1`);
  sql(`update return_followups set email1_at = now() - interval '8 days' where client_id='${bia.cid}'`);
  await cron();
  await new Promise((r) => setTimeout(r, 1200));
  if ((await countMail(bia.email)) !== 1) throw new Error("recebeu o quiz mesmo tendo agendado");
  const st = sql(`select stopped_reason from return_followups where client_id='${bia.cid}'`);
  if (st !== "agendou") throw new Error(st);
  return st;
});

await step("R7", "Sem respostas no quiz: e-mail 3 é o convite final com o quiz ainda disponível", async () => {
  const dani = newClient("Dani", "30");
  await cron();
  await waitMail(dani.email, "Que tal agendar");
  sql(`update return_followups set email1_at = now() - interval '8 days' where client_id='${dani.cid}'`);
  await cron();
  await waitMail(dani.email, "1 minutinho?");
  sql(`update return_followups set email2_at = now() - interval '73 hours' where client_id='${dani.cid}'`);
  await cron();
  const m = await waitMail(dani.email, "Última chamadinha, Dani");
  if (!m.Text.includes("Responder o quiz")) throw new Error("sem link do quiz");
  writeFileSync("tests/e2e/screenshots/email-retorno-3-sem-quiz.html", m.HTML);
  return "convite final";
});

await step("R8", "Sair da lista em 1 clique desliga a autorização e encerra a sequência", async () => {
  const p = await browser.newPage();
  await p.goto(`${BASE}/retorno/${token}/sair`);
  if (sql(`select marketing_consent from clients where id='${carla.cid}'`) !== "t") throw new Error("descadastrou só de abrir o link");
  await p.getByTestId("sair-confirmar").click();
  await p.getByTestId("sair-ok").waitFor();
  await p.goto(`${BASE}/retorno/${"x".repeat(43)}`);
  await p.getByText("Este link não está mais disponível").waitFor();
  await p.close();
  const c = sql(`select marketing_consent from clients where id='${carla.cid}'`);
  if (c !== "f") throw new Error(c);
  return "autorização desligada; link inválido tratado";
});

await step("R9", "Painel mostra os números da sequência", async () => {
  await ap.goto(`${BASE}/admin/follow-up`);
  const f = ap.getByTestId("followup-funil");
  await f.getByText("Responderam o quiz").waitFor();
  await f.getByText("Voltaram a agendar").waitFor();
  return "funil visível";
});

// limpeza
sql(`update assistant_settings set followup_return_days=null, followup_quiz_enabled=false where business_id='${biz}'`);
sql(`update appointments set status='cancelled' where reference_code like 'AG-Q${stamp}%'`);
await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\nSequência de retorno: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

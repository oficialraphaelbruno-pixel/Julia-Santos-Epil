/**
 * Mel profissional: ajuda no agendamento (horários reais), pedido de contato, follow-up no painel,
 * reconhecimento de quem volta e lembrete de retorno (ambiente LOCAL).
 * Inicie o site com OPENAI_API_KEY=teste-local OPENAI_BASE_URL=http://127.0.0.1:4555/v1 npm start
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";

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
    await new Promise((res) => setTimeout(res, 700));
  }
  throw new Error(`e-mail "${subjectPart}" para ${to} não chegou`);
}
async function countMail(to, subjectPart) {
  const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((x) => x.json());
  return (r?.messages ?? []).filter((x) => x.Subject.includes(subjectPart)).length;
}

// ---------- OpenAI simulada ----------
let lastRequest = null;
const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    lastRequest = JSON.parse(body || "{}");
    const msgs = lastRequest.messages ?? [];
    const last = (msgs[msgs.length - 1]?.content ?? "").toLowerCase();
    let reply = { resposta: "Claro! Posso te mostrar os horários livres. Para qual serviço? Posso te ajudar com mais alguma coisa?", respondeu: true, acoes: ["horarios"] };
    if (last.includes("indecisa")) reply = { resposta: "Sem problema! Se preferir, a Julia te chama no WhatsApp para te ajudar a escolher.", respondeu: false, acoes: ["contato"] };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(reply) } }], usage: { prompt_tokens: 1000, completion_tokens: 50 } }));
  });
});
await new Promise((r) => mock.listen(4555, "127.0.0.1", r));

mkdirSync("tests/e2e/screenshots", { recursive: true });
sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-5);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
sql(`update business_members set permissions='{}' where business_id='${biz}'`);
sql(`update businesses set email='studio${stamp}@exemplo.com.br' where id='${biz}'`);
sql(`update assistant_settings set enabled=true, daily_limit=300, followup_return_days=null where business_id='${biz}'`);
sql(`update booking_settings set online_enabled=true where business_id='${biz}'`);
const svcName = `Axila Mel ${stamp}`;
const svc = sql(
  `insert into services (business_id, name, price_cents, duration_minutes, post_care_text) values ('${biz}', '${svcName}', 4500, 30, 'Pós ${stamp}: evite desodorante por 24h.') returning id`,
).split("\n")[0];
const browser = await chromium.launch();

async function openMel(p, path = "/") {
  await p.goto(`${BASE}${path}`);
  await p.getByTestId("mel-open").click();
  await p.getByTestId("mel-panel").waitFor();
}

let pickedTime = "";
await step("H1", "“Ver horários disponíveis”: a Mel mostra horários livres de verdade e abre o agendamento já com serviço, dia e hora", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const p = await ctx.newPage();
  await openMel(p);
  await p.getByText("Eu sou a Mel, assistente virtual do studio").waitFor();
  await p.getByTestId("mel-input").fill("Meu nome é Raquel");
  await p.getByTestId("mel-send").click();
  await p.getByText("Prazer, Raquel!").waitFor();
  await p.getByTestId("mel-menu-horarios").click();
  await p.getByTestId("mel-servicos-horarios").getByRole("button", { name: svcName }).click();
  const slot = p.getByTestId("mel-horario").first();
  await slot.waitFor({ timeout: 20000 });
  pickedTime = (await slot.innerText()).trim();
  await p.screenshot({ path: "tests/e2e/screenshots/mel-horarios.png" });
  const href = await slot.getAttribute("href");
  if (!href.includes(`servico=${svc}`) || !/data=\d{4}-\d{2}-\d{2}/.test(href) || !href.includes(`hora=${encodeURIComponent(pickedTime)}`)) throw new Error(`link: ${href}`);
  await slot.click();
  await p.waitForURL(/\/agendar\/julia-santos-epil\?/);
  await p.locator("#fullName").waitFor({ timeout: 20000 });
  await p.fill("#fullName", "Raquel Teste Mel");
  await p.fill("#phone", "(31) 98888-1212");
  await p.fill("#email", `raquel${stamp}@exemplo.com.br`);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByText(new RegExp(`${pickedTime}`)).first().waitFor();
  await p.getByText(svcName).first().waitFor();
  await p.screenshot({ path: "tests/e2e/screenshots/mel-horario-agendamento.png" });
  await ctx.close();
  return `horário ${pickedTime} já selecionado; revisão mostra serviço e hora`;
});

await step("H2", "Pergunta escrita sobre horários: a Mel sugere o botão de horários (e as instruções priorizam o agendamento)", async () => {
  const p = await browser.newPage();
  await openMel(p);
  await p.getByTestId("mel-pular-nome").click();
  await p.getByTestId("mel-input").fill("Tem horário essa semana?");
  await p.getByTestId("mel-send").click();
  const box = p.getByTestId("mel-action-horarios");
  await box.waitFor();
  await box.getByRole("button", { name: svcName }).click();
  await p.getByTestId("mel-horarios").last().waitFor({ timeout: 20000 });
  const system = lastRequest.messages[0].content;
  if (!system.includes("Não use apelidos") || !system.includes('"horarios"')) throw new Error("instruções sem as regras novas");
  await p.close();
  return "botão de horários → horários reais";
});

const leadPhone = `3197${stamp}44`.slice(0, 11);
await step("C1", "Pedido de contato: pessoa indecisa deixa nome e WhatsApp; o pedido é salvo e o studio recebe um e-mail", async () => {
  const p = await browser.newPage();
  await openMel(p);
  await p.getByTestId("mel-input").fill("Fernanda");
  await p.keyboard.press("Enter");
  await p.getByTestId("mel-input").fill("Estou indecisa sobre qual serviço fazer");
  await p.keyboard.press("Enter");
  await p.getByTestId("mel-action-contato").click();
  const form = p.getByTestId("mel-contato-form");
  if ((await form.getByLabel("Seu nome").inputValue()) !== "Fernanda") throw new Error("nome não veio preenchido");
  await form.getByLabel("WhatsApp com DDD").fill(`(${leadPhone.slice(0, 2)}) ${leadPhone.slice(2, 7)}-${leadPhone.slice(7)}`);
  await form.getByLabel("Procedimento de interesse").selectOption(svcName);
  if (!(await form.getByTestId("mel-contato-enviar").isDisabled())) throw new Error("enviou sem autorização");
  await form.getByTestId("mel-contato-consentimento").check();
  await form.getByTestId("mel-contato-enviar").click();
  await p.getByTestId("mel-contato-ok").getByText("Prontinho, Fernanda!").waitFor();
  await p.screenshot({ path: "tests/e2e/screenshots/mel-contato.png" });
  await p.close();
  const row = sql(`select name || '|' || service_name || '|' || status || '|' || coalesce(note,'') from assistant_leads where phone='55${leadPhone}'`);
  if (!row.startsWith(`Fernanda|${svcName}|novo|Estou indecisa`)) throw new Error(`banco: ${row}`);
  await waitMail(`studio${stamp}@exemplo.com.br`, "Novo pedido de contato pela assistente");
  return row.split("|").slice(0, 3).join(" · ");
});

await step("C2", "Painel Follow-up: Julia chama no WhatsApp (vira “contatado”) e, quando a pessoa agenda, vai sozinha para “Agendaram”", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const ap = await ctx.newPage();
  await ap.goto(`${BASE}/admin/login`);
  await ap.fill("#email", EMAIL);
  await ap.fill("#password", PASSWORD);
  await ap.getByRole("button", { name: "Entrar" }).click();
  await ap.waitForURL(`${BASE}/admin`);
  await ap.locator("aside").getByRole("link", { name: "Follow-up" }).click();
  await ap.waitForURL(/\/admin\/follow-up/);
  const item = ap.getByTestId("followup-item").filter({ hasText: `55${leadPhone}`.slice(-4) }).filter({ hasText: "Fernanda" }).first();
  await item.waitFor();
  await item.locator("span", { hasText: /^Novo$/ }).first().waitFor();
  const wa = await item.getByTestId("lead-whatsapp").getAttribute("href");
  if (!wa.startsWith(`https://api.whatsapp.com/send?phone=55${leadPhone}`) || !decodeURIComponent(wa).includes(svcName)) throw new Error(`whatsapp: ${wa}`);
  await ap.screenshot({ path: "tests/e2e/screenshots/followup-painel.png", fullPage: true });
  const [popup] = await Promise.all([ctx.waitForEvent("page"), item.getByTestId("lead-whatsapp").click()]);
  await popup.close();
  await ap.getByText("Marcado como contatado.").waitFor();
  if (sql(`select status from assistant_leads where phone='55${leadPhone}'`) !== "contatado") throw new Error("não marcou contatado");
  // a pessoa agenda pelo site com o mesmo WhatsApp
  const p = await browser.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  const days = p.locator("[role=gridcell]:not([disabled])");
  await days.first().waitFor({ timeout: 15000 });
  await days.nth(Math.min(1, (await days.count()) - 1)).click();
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.last().click();
  await p.fill("#fullName", "Fernanda Lead Teste");
  await p.fill("#phone", `(${leadPhone.slice(0, 2)}) ${leadPhone.slice(2, 7)}-${leadPhone.slice(7)}`);
  await p.fill("#email", `fernanda${stamp}@exemplo.com.br`);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  await p.close();
  if (sql(`select status from assistant_leads where phone='55${leadPhone}'`) !== "agendou") throw new Error("não virou agendou");
  await ap.goto(`${BASE}/admin/follow-up?situacao=agendou`);
  await ap.getByTestId("followup-item").filter({ hasText: "Fernanda" }).first().waitFor();
  await ctx.close();
  return "novo → contatado → agendou (automático)";
});

await step("R1", "Quem volta ao site é reconhecida pelo nome e recebe os horários do serviço que olhou; “Não sou …” apaga", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const p = await ctx.newPage();
  await openMel(p);
  await p.getByTestId("mel-input").fill("Bianca");
  await p.keyboard.press("Enter");
  await p.getByTestId("mel-menu-horarios").click();
  await p.getByTestId("mel-servicos-horarios").getByRole("button", { name: svcName }).click();
  await p.getByTestId("mel-horarios").waitFor({ timeout: 20000 });
  await p.close();
  // outra visita (nova aba): conversa da aba anterior não existe, mas o aparelho lembra
  const p2 = await ctx.newPage();
  await p2.goto(`${BASE}/duvidas`);
  await p2.getByTestId("mel-open").getByText("Oi, Bianca! Posso ajudar?").waitFor().catch(() => {});
  await p2.getByTestId("mel-open").click();
  await p2.getByText(`Que bom te ver de novo, Bianca! 💛 Da última vez você olhou os horários de ${svcName}.`).waitFor();
  await p2.getByTestId("mel-de-volta-horarios").click();
  await p2.getByTestId("mel-horarios").waitFor({ timeout: 20000 });
  await p2.screenshot({ path: "tests/e2e/screenshots/mel-de-volta.png" });
  await p2.getByTestId("mel-close").click();
  await p2.evaluate(() => sessionStorage.clear());
  await p2.reload();
  await p2.getByTestId("mel-open").click();
  await p2.getByTestId("mel-nao-sou").click();
  await p2.getByText("como posso te chamar?").waitFor();
  const mem = await p2.evaluate(() => localStorage.getItem("mel-visitante-v1"));
  if (mem && JSON.parse(mem).name) throw new Error("nome não foi apagado");
  await ctx.close();
  return "boas-vindas com nome + horários do último serviço";
});

const clientEmail = `retorno${stamp}@exemplo.com.br`;
await step("F1", "Lembrete de retorno: Julia liga (30 dias); a cliente atendida há 30 dias recebe o convite uma única vez", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const ap = await ctx.newPage();
  await ap.goto(`${BASE}/admin/login`);
  await ap.fill("#email", EMAIL);
  await ap.fill("#password", PASSWORD);
  await ap.getByRole("button", { name: "Entrar" }).click();
  await ap.waitForURL(`${BASE}/admin`);
  await ap.goto(`${BASE}/admin/follow-up`);
  const form = ap.getByTestId("followup-settings");
  await form.getByTestId("followup-retorno").click();
  await form.getByTestId("followup-dias").fill("30");
  await form.getByTestId("followup-salvar").click();
  await ap.getByText("Lembrete de retorno ligado: 30 dias depois do atendimento.").waitFor();
  await ctx.close();
  if (sql(`select followup_return_days from assistant_settings where business_id='${biz}'`) !== "30") throw new Error("não salvou");
  const cid = sql(
    `insert into clients (business_id, full_name, phone, email, marketing_consent, marketing_consent_at, source) values ('${biz}', 'Carla Retorno', '553196${stamp}12', '${clientEmail}', true, now(), 'admin') returning id`,
  ).split("\n")[0];
  // ambiente local: libera o horário usado por execuções anteriores deste teste
  sql(`update appointments set status='cancelled' where reference_code like 'AG-R%' and service_name like 'Axila Mel %' and status <> 'cancelled'`);
  sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, status, reference_code, service_name, price_cents, duration_minutes)
       select b.id, p.id, '${svc}', '${cid}', ((now() at time zone 'America/Sao_Paulo')::date - 30 + time '07:00') at time zone 'America/Sao_Paulo',
              ((now() at time zone 'America/Sao_Paulo')::date - 30 + time '07:30') at time zone 'America/Sao_Paulo', 'completed', 'AG-R${stamp}', '${svcName}', 4500, 30
       from businesses b join professionals p on p.business_id=b.id where b.id='${biz}' limit 1`);
  const call = () => fetch(`${BASE}/api/cron/lembretes`, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }).then((r) => r.json());
  const r1 = await call();
  const mail = await waitMail(clientEmail, "Que tal agendar seu próximo horário");
  if (!mail.Text.includes("Já faz 30 dias") || !mail.Text.includes("/agendar/julia-santos-epil")) throw new Error("conteúdo do e-mail");
  await call();
  await new Promise((r) => setTimeout(r, 1500));
  if ((await countMail(clientEmail, "Que tal agendar seu próximo horário")) !== 1) throw new Error("e-mail duplicado");
  return `cron: ${JSON.stringify(r1.verificados)}`;
});

await step("P1", "Atendimento concluído: o e-mail de cuidados pós traz o link do pós-atendimento com nome e serviço", async () => {
  const appt = sql(`select a.id from appointments a join clients c on c.id=a.client_id where c.email='fernanda${stamp}@exemplo.com.br' order by a.created_at desc limit 1`);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const ap = await ctx.newPage();
  await ap.goto(`${BASE}/admin/login`);
  await ap.fill("#email", EMAIL);
  await ap.fill("#password", PASSWORD);
  await ap.getByRole("button", { name: "Entrar" }).click();
  await ap.waitForURL(`${BASE}/admin`);
  await ap.goto(`${BASE}/admin/agenda/${appt}`);
  await ap.getByTestId("btn-concluir").click();
  await ap.getByTestId("settle-dialog").waitFor({ timeout: 2000 }).then(() => ap.getByTestId("settle-pix").click()).catch(() => undefined);
  await ap.getByText("Atendimento concluído.").waitFor();
  await ctx.close();
  const mail = await waitMail(`fernanda${stamp}@exemplo.com.br`, "Cuidados após o seu atendimento");
  if (!mail.Text.includes(`/pos-atendimento?nome=Fernanda&servico=${encodeURIComponent(svcName)}`)) throw new Error("link ausente");
  return "link do pós-atendimento no e-mail";
});

// limpeza
sql(`update assistant_settings set enabled=false, followup_return_days=null where business_id='${biz}'`);
sql(`delete from assistant_leads where business_id='${biz}'`);
sql(`update services set status='archived' where id='${svc}'`);
await browser.close();
mock.close();
const ok = results.filter(Boolean).length;
console.log(`\nMel: agenda e follow-up: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

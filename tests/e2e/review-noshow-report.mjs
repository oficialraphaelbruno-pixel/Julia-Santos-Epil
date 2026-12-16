/**
 * Link de avaliação no Google, controle de faltas e resumo do mês (ambiente LOCAL).
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { pickDay } from "./pick-day.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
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
async function mail(to, subjectPart, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((x) => x.json());
    const m = (r.messages ?? []).find((x) => x.Subject.includes(subjectPart));
    if (m) return fetch(`${MAILPIT}/api/v1/message/${m.ID}`).then((x) => x.json());
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`e-mail "${subjectPart}" não chegou para ${to}`);
}

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
const before = sql(`select coalesce(google_review_url,'') || '|' || array_to_string(monthly_report_emails, ',') from businesses where id='${biz}'`);
const svc = sql(`select id from services where business_id='${biz}' and status='active' and show_online and not is_combo order by sort_order limit 1`);
const svcPrice = Number(sql(`select price_cents from services where id='${svc}'`));
sql(`update booking_settings set deposit_enabled=true, no_show_limit=2 where business_id='${biz}'`);

const browser = await chromium.launch();
const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);

await step("G1", "Configurações: link do Google salvo e botão 'Avaliar no Google' no pós-atendimento", async () => {
  await ap.goto(`${BASE}/admin/configuracoes`);
  await ap.getByTestId("pf-review").fill("https://share.google/TesteAvaliacao");
  await ap.getByRole("button", { name: "Salvar dados" }).click();
  await ap.getByText("Dados salvos.").first().waitFor();
  if (sql(`select google_review_url from businesses where id='${biz}'`) !== "https://share.google/TesteAvaliacao") throw new Error("não salvou");
  const p = await browser.newPage();
  await p.goto(`${BASE}/pos-atendimento`);
  const href = await p.getByTestId("pos-google").getByRole("link").getAttribute("href");
  await p.close();
  if (href !== "https://share.google/TesteAvaliacao") throw new Error(href);
  return "botão no pós-atendimento";
});

// cliente com 2 faltas
const phone = `5531${(9e8 + Number(stamp) * 10 + 7).toString().slice(0, 9)}`;
const email = `faltas.${stamp}@exemplo.com.br`;
const client = sql(`insert into clients (business_id, full_name, phone, email) values ('${biz}', 'Débora Faltas Teste', '${phone}', '${email}') returning id`).split("\n")[0];
for (const d of [40, 47]) {
  const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${svc}', '${client}', date_trunc('day', now()) - interval '${d} days' + interval '2 hours', date_trunc('day', now()) - interval '${d} days' + interval '2 hours 20 minutes', 'AG-NS${stamp}${d}', 'X', ${svcPrice}, 20, 'confirmed', 'admin') returning id`).split("\n")[0];
  sql(`update appointments set status='no_show' where id='${a}'`);
}
const display = `(${phone.slice(2, 4)}) ${phone.slice(4, 9)}-${phone.slice(9)}`;

await step("N1", "Cliente com 2 faltas: no site, a revisão pede o valor completo e o agendamento é salvo assim", async () => {
  sql("delete from rate_limits");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await pickDay(p, 9);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", "Débora Faltas Teste");
  await p.fill("#phone", display);
  await p.fill("#email", email);
  await p.locator("#email").blur();
  await p.waitForTimeout(1500);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("noshow-notice").waitFor();
  const prev = await p.getByTestId("deposit-amount-preview").innerText();
  if (!prev.includes((svcPrice / 100).toFixed(2).replace(".", ","))) throw new Error(`prévia ${prev}`);
  await p.getByTestId("deposit-notice").screenshot({ path: `${SHOTS}/faltas-revisao.png` });
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  const ref = (await p.getByTestId("booking-reference").innerText()).trim();
  const row = sql(`select deposit_full || '|' || deposit_cents || '|' || price_cents from appointments where reference_code='${ref}'`);
  const [full, dep, price] = row.split("|");
  if (!["t", "true"].includes(full) || dep !== price) throw new Error(row);
  sql(`update appointments set status='cancelled' where reference_code='${ref}'`);
  await ctx.close();
  return `${ref}: valor completo ${(Number(dep) / 100).toFixed(2)}`;
});

await step("N2", "Painel: aviso de faltas na ficha e 'Perdoar faltas'", async () => {
  await ap.goto(`${BASE}/admin/clientes/${client}`);
  const t = await ap.getByTestId("noshow-badge").innerText();
  if (!t.includes("2 faltas") || !t.includes("pagamento completo")) throw new Error(t);
  ap.once("dialog", (d) => d.accept());
  await ap.getByTestId("noshow-forgive").click();
  await ap.getByText("Faltas perdoadas").first().waitFor();
  await ap.waitForTimeout(800);
  if (await ap.getByTestId("noshow-badge").count()) throw new Error("aviso continuou");
  if (sql(`select client_no_show_count('${client}')`) !== "0") throw new Error("contagem não zerou");
  return "perdoado";
});

await step("M1", "Resumo do mês: prévia no painel e envio para os e-mails cadastrados", async () => {
  const to = `resumo.${stamp}@exemplo.com.br`;
  // a aba do resumo é só do administrador geral
  await ap.goto(`${BASE}/admin/resumo`);
  await ap.waitForURL(/erro=permissao/);
  const adm = await admin.browser().newContext({ viewport: { width: 1366, height: 900 } });
  const ap2 = await adm.newPage();
  await ap2.goto(`${BASE}/admin/login`);
  await ap2.fill("#email", "raphael.teste@exemplo.com.br");
  await ap2.fill("#password", PASSWORD);
  await ap2.getByRole("button", { name: "Entrar" }).click();
  await ap2.waitForURL(`${BASE}/admin`);
  await ap2.goto(`${BASE}/admin/resumo`);
  await ap2.getByTestId("report-emails").fill(to);
  await ap2.getByTestId("report-save").click();
  await ap2.getByText("E-mails do resumo salvos.").first().waitFor();
  const frame = ap2.frameLocator("[data-testid=report-preview]");
  await frame.getByText("Ticket médio por atendimento").waitFor();
  await frame.getByText("Visualizações de página").waitFor();
  await ap2.screenshot({ path: `${SHOTS}/resumo-painel.png`, fullPage: false });
  ap2.once("dialog", (d) => d.accept());
  await ap2.getByTestId("report-send").click();
  await ap2.getByText(/Resumo enviado para 1/).first().waitFor({ timeout: 20000 });
  const m = await mail(to, "Resumo de");
  for (const k of ["Faturamento", "Ticket médio", "O que mais vendeu", "Cupons e descontos", "Ações do mês", "Cliques no WhatsApp", "Cliques no Instagram"]) {
    if (!m.HTML.includes(k)) throw new Error(`faltou "${k}" no e-mail`);
  }
  return `"${m.Subject}"`;
});

await browser.close();
const [g, mails] = before.split("|");
sql(`update businesses set google_review_url=${g ? `'${g}'` : "null"}, monthly_report_emails='{${mails}}' where id='${biz}'`);
const ok = results.filter(Boolean).length;
console.log(`\nAvaliação, faltas e resumo: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

/**
 * Lista de espera (ambiente LOCAL): entrar pela página de agendamento, aviso por e-mail
 * quando um agendamento do dia é cancelado, painel e saída da lista ao agendar.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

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
const svc = sql(`select id from services where business_id='${biz}' and status='active' and show_online and not is_combo order by sort_order limit 1`);
// um dia útil daqui a ~3 semanas (dentro do período de agendamento)
const day = sql(`select to_char(d, 'YYYY-MM-DD') from generate_series(current_date + 18, current_date + 30, interval '1 day') d where extract(isodow from d) between 2 and 5 limit 1`);
const phoneDigits = `5531${(9e8 + Number(stamp) * 10 + 3).toString().slice(0, 9)}`;
const display = `(31) ${phoneDigits.slice(4, 9)}-${phoneDigits.slice(9)}`;
const email = `espera.${stamp}@exemplo.com.br`;

const browser = await chromium.launch();

await step("W1", "Agendamento: cliente entra na lista de espera de um dia", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await p.getByTestId("waitlist-open").click();
  await p.getByTestId("waitlist-day").fill(day);
  await p.getByTestId("waitlist-name").fill("Lívia Espera Teste");
  await p.getByTestId("waitlist-phone").fill(display);
  await p.getByTestId("waitlist-email").fill(email);
  await p.getByTestId("waitlist-form").screenshot({ path: `${SHOTS}/lista-espera-form.png` });
  await p.getByTestId("waitlist-submit").click();
  await p.getByTestId("waitlist-ok").waitFor();
  const row = sql(`select status || '|' || service_names from waitlist_entries where phone='${phoneDigits}' and day='${day}'`);
  if (!row.startsWith("active|")) throw new Error(row);
  await ctx.close();
  return `dia ${day}`;
});

const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);

await step("W2", "Painel: lista de espera mostra a cliente; aviso no sininho", async () => {
  await ap.goto(`${BASE}/admin/lista-de-espera`);
  await ap.getByTestId("waitlist-row").filter({ hasText: "Lívia Espera Teste" }).first().waitFor();
  const n = sql(`select count(*) from admin_notifications where business_id='${biz}' and title='Nova cliente na lista de espera' and created_at > now() - interval '5 minutes'`);
  if (n === "0") throw new Error("sem aviso no sininho");
  await ap.screenshot({ path: `${SHOTS}/lista-espera-painel.png` });
  return "listada";
});

await step("W3", "Cancelamento de um agendamento do dia → e-mail 'Abriu horário' para a cliente da lista", async () => {
  const c = sql(`insert into clients (business_id, full_name, phone) values ('${biz}', 'Outra Cliente ${stamp}', '5531${(8e8 + Number(stamp)).toString().slice(0, 9)}') returning id`).split("\n")[0];
  const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${svc}', '${c}', ('${day}'::date + time '06:00') at time zone 'America/Sao_Paulo', ('${day}'::date + time '06:20') at time zone 'America/Sao_Paulo', 'AG-WL${stamp}', 'X', 5000, 20, 'confirmed', 'admin') returning id`).split("\n")[0];
  await ap.goto(`${BASE}/admin/agenda/${a}`);
  await ap.getByTestId("btn-cancelar").click();
  await ap.getByTestId("btn-confirmar-cancelamento").click();
  const m = await mail(email, "Abriu horário");
  if (!m.HTML.includes("Agendar agora")) throw new Error("sem botão");
  const st = sql(`select status || '|' || notified_count from waitlist_entries where phone='${phoneDigits}' and day='${day}'`);
  if (st !== "notified|1") throw new Error(st);
  return `"${m.Subject}"`;
});

await step("W4", "Cliente agenda nesse dia → sai da lista (status 'Agendou')", async () => {
  sql("delete from rate_limits");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}&data=${day}`);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor({ timeout: 15000 });
  await slots.first().click();
  await p.fill("#fullName", "Lívia Espera Teste");
  await p.fill("#phone", display);
  await p.fill("#email", email);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  const ref = (await p.getByTestId("booking-reference").innerText()).trim();
  await p.waitForTimeout(1500);
  const st = sql(`select status from waitlist_entries where phone='${phoneDigits}' and day='${day}'`);
  sql(`update appointments set status='cancelled' where reference_code='${ref}'`);
  await ctx.close();
  if (st !== "booked") throw new Error(st);
  return `${ref} · saiu da lista`;
});

await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\nLista de espera: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

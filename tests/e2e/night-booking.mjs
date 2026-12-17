/**
 * Agendamento fora do horário (ambiente LOCAL). A janela "noturna" é ajustada para cobrir
 * o horário atual (não dá para mudar o relógio do servidor no teste).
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
const before = sql(`select row_to_json(s) from (select night_confirm_enabled, night_start, night_end, night_until, auto_confirm, deposit_enabled from booking_settings where business_id='${biz}') s`);
// janela que cobre "agora": começa 1 min atrás e termina 2 min atrás (passando da meia-noite)
sql(`update booking_settings set night_confirm_enabled=true,
  night_start=((now() at time zone 'America/Sao_Paulo')::time - interval '1 minute')::time,
  night_end=((now() at time zone 'America/Sao_Paulo')::time - interval '2 minutes')::time,
  night_until='23:59', auto_confirm=true, deposit_enabled=false where business_id='${biz}'`);
const svc = sql(`select id from services where business_id='${biz}' and status='active' and show_online and not is_combo order by sort_order limit 1`);
const tomorrow = sql(`select to_char((now() at time zone 'America/Sao_Paulo')::date + 1, 'YYYY-MM-DD')`);
const email = `noite.${stamp}@exemplo.com.br`;

const browser = await chromium.launch();
let ref = "";
await step("T1", "Agendamento para a manhã seguinte feito 'à noite': aviso na revisão, fica pendente mesmo com confirmação automática", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}&data=${tomorrow}`);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor({ timeout: 15000 });
  await slots.first().click();
  await p.fill("#fullName", "Noemi Noite Teste");
  await p.fill("#phone", `(31) 97${stamp.slice(0, 3)}-${stamp.slice(3)}`.replace(/^\(31\) 97(\d{3})-(\d{3})$/, "(31) 97$1-0$2"));
  await p.fill("#email", email);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("night-notice").waitFor();
  await p.getByTestId("night-notice").screenshot({ path: `${SHOTS}/noite-aviso.png` });
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  await p.getByTestId("night-booked").waitFor();
  ref = (await p.getByTestId("booking-reference").innerText()).trim();
  await ctx.close();
  const row = sql(`select status || '|' || needs_studio_confirmation from appointments where reference_code='${ref}'`);
  if (row !== "pending|true") throw new Error(row);
  return `${ref}: pendente, aguardando o studio`;
});

await step("T2", "E-mail da cliente explica; Julia vê o aviso no agendamento e no sininho", async () => {
  const m = await mail(email, "");
  if (!m.Text.includes("só é confirmado depois que o studio confirmar")) throw new Error(m.Text.slice(0, 200));
  let n = "0";
  for (let i = 0; i < 20 && n === "0"; i++) {
    n = sql(`select count(*) from admin_notifications where business_id='${biz}' and title='Agendamento fora do horário: confirme' and created_at > now() - interval '5 minutes'`);
    if (n === "0") await new Promise((r) => setTimeout(r, 500));
  }
  if (n === "0") throw new Error("sem aviso no sininho");
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const ap = await admin.newPage();
  await ap.goto(`${BASE}/admin/login`);
  await ap.fill("#email", EMAIL);
  await ap.fill("#password", PASSWORD);
  await ap.getByRole("button", { name: "Entrar" }).click();
  await ap.waitForURL(`${BASE}/admin`);
  const id = sql(`select id from appointments where reference_code='${ref}'`);
  await ap.goto(`${BASE}/admin/agenda/${id}`);
  await ap.getByTestId("night-badge").waitFor();
  await ap.getByTestId("btn-confirmar").click();
  await ap.getByText("Agendamento confirmado.").first().waitFor();
  await admin.close();
  if (sql(`select status from appointments where id='${id}'`) !== "confirmed") throw new Error("não confirmou");
  return "aviso + Julia confirmou";
});

await step("T3", "Sinal pago pela InfinitePay não confirma sozinho um agendamento fora do horário", async () => {
  const client = sql(`select client_id from appointments where reference_code='${ref}'`);
  const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
  const r = sql(`with a as (insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source, deposit_cents, deposit_status, needs_studio_confirmation)
      values ('${biz}', '${prof}', '${svc}', '${client}', date_trunc('day', now()) + interval '50 days 2 hours', date_trunc('day', now()) + interval '50 days 2 hours 20 minutes', 'AG-NT${stamp}', 'X', 6000, 20, 'pending', 'admin', 3000, 'aguardando', true) returning id),
    l as (insert into payment_links (business_id, appointment_id, amount_cents, url) select '${biz}', id, 3000, 'https://exemplo/l' from a returning id)
    select (select newly_paid || '|' || confirmed || '|' || appointment_status from public.infinitepay_mark_paid((select id from l), 'TX1', 's', 'pix', 3000, 1, null))`);
  sql(`update appointments set status='cancelled' where reference_code='AG-NT${stamp}'`);
  if (r !== "true|false|pending") throw new Error(r);
  return "sinal pago, continua pendente";
});

await browser.close();
const b = JSON.parse(before);
sql(`update booking_settings set night_confirm_enabled=${b.night_confirm_enabled}, night_start='${b.night_start}', night_end='${b.night_end}', night_until='${b.night_until}', auto_confirm=${b.auto_confirm}, deposit_enabled=${b.deposit_enabled} where business_id='${biz}'`);
if (ref) sql(`update appointments set status='cancelled' where reference_code='${ref}'`);
const ok = results.filter(Boolean).length;
console.log(`\nAgendamento fora do horário: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

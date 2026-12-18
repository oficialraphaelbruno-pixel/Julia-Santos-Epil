/**
 * Programa de Fidelidade (cartão de carimbos) — ambiente LOCAL.
 * Regras, painel, página /fidelidade, agendamento com presente, Mel, e-mail de cartão completo e conclusão automática.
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
// limpa agendamentos de teste de rodadas anteriores (liberam os horários)
sql(`update appointments set status='cancelled' where reference_code like 'AG-F%' and client_id in (select id from clients where full_name like 'Carla % Fidelidade')`);
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
const before = sql(`select row_to_json(p) from (select enabled, start_date, visits_required, reward_service_id, reward_valid_days, auto_complete from loyalty_programs where business_id='${biz}') p`);
const other = sql(`select id from services where business_id='${biz}' and status='active' and show_online and not is_combo order by sort_order limit 1`);
const otherName = sql(`select name from services where id='${other}'`);
const reward = sql(`insert into services (business_id, name, price_cents, duration_minutes, show_online) values ('${biz}', 'Virilha Fidelidade ${stamp}', 7000, 30, true) returning id`).split("\n")[0];
const rewardName = `Virilha Fidelidade ${stamp}`;
sql(`update loyalty_programs set enabled=true, start_date=current_date - 120, visits_required=5, reward_service_id='${reward}', reward_valid_days=180, auto_complete=false where business_id='${biz}'`);

/** Cliente com N atendimentos concluídos (passado, horários fora do expediente para não colidir). */
let seq = 0;
function clientWith(n, label) {
  seq++;
  const phone = `5531${(9e8 + Number(stamp) * 10 + seq).toString().slice(0, 9)}`;
  const email = `fid.${label}.${stamp}@exemplo.com.br`;
  const id = sql(`insert into clients (business_id, full_name, phone, email) values ('${biz}', 'Carla ${label} Fidelidade', '${phone}', '${email}') returning id`).split("\n")[0];
  for (let i = 1; i <= n; i++) {
    const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
      values ('${biz}', '${prof}', '${other}', '${id}', date_trunc('day', now()) - interval '${110 - i * 6 - seq} days' + interval '3 hours',
              date_trunc('day', now()) - interval '${110 - i * 6 - seq} days' + interval '3 hours 20 minutes', 'AG-F${label.slice(0, 2).toUpperCase()}${stamp.slice(-3)}${i}', 'X', 5000, 20, 'confirmed', 'admin') returning id`).split("\n")[0];
    sql(`update appointments set status='completed', completed_at=now() where id='${a}'`);
  }
  return { id, phone, email, display: `(${phone.slice(2, 4)}) ${phone.slice(4, 9)}-${phone.slice(9)}` };
}
const gift = clientWith(5, "presente");
const four = clientWith(4, "quatro");

const browser = await chromium.launch();
const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);

await step("F1", "Painel: aba Fidelidade com regras, cartões e presente disponível", async () => {
  await ap.goto(`${BASE}/admin/fidelidade`);
  await ap.getByTestId("loyalty-settings").waitFor();
  const rules = await ap.getByTestId("loyalty-rules").innerText();
  if (!rules.includes(`A cada 5 atendimentos`) || !rules.includes(rewardName)) throw new Error(rules.slice(0, 120));
  await ap.getByRole("button", { name: "Salvar programa" }).click();
  await ap.getByText("Programa de fidelidade salvo e ativo.").first().waitFor();
  const row = ap.getByTestId("loyalty-row").filter({ hasText: "Carla presente Fidelidade" });
  await row.getByText("Presente disponível").waitFor();
  const four4 = await ap.getByTestId("loyalty-row").filter({ hasText: "Carla quatro Fidelidade" }).innerText();
  if (!four4.includes("4 de 5")) throw new Error(four4);
  await ap.screenshot({ path: `${SHOTS}/fidelidade-painel.png`, fullPage: true });
  return "regras + 2 cartões";
});

await step("F2", "Página /fidelidade: cliente vê o cartão com WhatsApp + e-mail; dados errados não revelam nada", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/fidelidade`);
  await p.getByTestId("fidelidade-regras").waitFor();
  await p.getByTestId("loyalty-phone").fill(four.display);
  await p.getByTestId("loyalty-email").fill("outra@exemplo.com.br");
  await p.getByTestId("loyalty-lookup-submit").click();
  await p.getByTestId("loyalty-lookup-error").waitFor();
  await p.getByTestId("loyalty-email").fill(four.email);
  await p.getByTestId("loyalty-lookup-submit").click();
  const t = await p.getByTestId("loyalty-card-progress").innerText();
  if (!/4 de 5/.test(t) || !/Falta 1/.test(t)) throw new Error(t);
  if ((await p.locator("[data-stamped=true]").count()) !== 4) throw new Error("carimbos errados");
  await p.screenshot({ path: `${SHOTS}/fidelidade-pagina.png`, fullPage: true });
  await ctx.close();
  return "4 de 5, falta 1";
});

let reference = "";
await step("F3", "Agendamento: cliente com presente inclui a virilha de presente e o valor sai descontado", async () => {
  sql("delete from rate_limits");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${other}`);
  await pickDay(p, 12);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", "Carla presente Fidelidade");
  await p.fill("#phone", gift.display);
  await p.fill("#email", gift.email);
  await p.locator("#email").blur();
  const banner = p.getByTestId("loyalty-banner");
  await banner.waitFor({ timeout: 10000 });
  if ((await banner.getAttribute("data-state")) !== "available") throw new Error(await banner.getAttribute("data-state"));
  await p.getByTestId("loyalty-banner").screenshot({ path: `${SHOTS}/fidelidade-faixa-presente.png` });
  await p.getByTestId("loyalty-include").click();
  await p.getByText("Incluímos a").first().waitFor();
  await pickDay(p, 12);
  await slots.first().waitFor();
  await slots.first().click();
  if ((await p.locator("#email").inputValue()) !== gift.email) throw new Error("perdeu os dados");
  await p.getByTestId("loyalty-banner").first().waitFor();
  if ((await p.getByTestId("loyalty-banner").first().getAttribute("data-state")) !== "applied") throw new Error("faixa não virou 'aplicado'");
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  const summary = await p.getByTestId("booking-summary").innerText();
  if (!summary.includes("Presente fidelidade") || !summary.includes("70,00")) throw new Error(summary);
  await p.getByTestId("booking-summary").screenshot({ path: `${SHOTS}/fidelidade-resumo.png` });
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  reference = (await p.getByTestId("booking-reference").innerText()).trim();
  const row = sql(`select a.loyalty_discount_cents || '|' || a.price_cents || '|' || a.deposit_cents || '|' || r.status from appointments a join loyalty_rewards r on r.id=a.loyalty_reward_id where a.reference_code='${reference}'`);
  const otherPrice = Number(sql(`select price_cents from services where id='${other}'`));
  const [disc, price, dep, st] = row.split("|");
  if (disc !== "7000" || Number(price) !== otherPrice || st !== "used") throw new Error(row);
  if (Number(dep) !== Math.round((otherPrice * Number(sql(`select deposit_percent from booking_settings where business_id='${biz}'`))) / 100) && dep !== "0") throw new Error(`sinal ${dep}`);
  await ctx.close();
  return `${reference}: −R$ 70,00, sinal ${(Number(dep) / 100).toFixed(2)}`;
});

await step("F4", "Painel do agendamento: remover e usar de novo o presente", async () => {
  const id = sql(`select id from appointments where reference_code='${reference}'`);
  await ap.goto(`${BASE}/admin/agenda/${id}`);
  await ap.getByTestId("loyalty-applied").waitFor();
  await ap.getByTestId("loyalty-unapply").click();
  await ap.getByTestId("loyalty-available").waitFor();
  if (sql(`select loyalty_discount_cents from appointments where id='${id}'`) !== "0") throw new Error("não removeu");
  await ap.getByTestId("loyalty-apply").click();
  await ap.getByTestId("loyalty-applied").waitFor();
  await ap.getByTestId("loyalty-applied").screenshot({ path: `${SHOTS}/fidelidade-agendamento-painel.png` });
  return "remover/usar ok";
});

await step("F5", "5º atendimento concluído → e-mail 'Cartão Fidelidade completo' e cartão na ficha da cliente", async () => {
  const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${other}', '${four.id}', date_trunc('day', now()) - interval '3 days' + interval '2 hours', date_trunc('day', now()) - interval '3 days' + interval '2 hours 20 minutes', 'AG-FQ${stamp}', '${otherName}', 5000, 20, 'confirmed', 'admin') returning id`).split("\n")[0];
  await ap.goto(`${BASE}/admin/agenda/${a}`);
  await ap.getByTestId("btn-concluir").click();
  await ap.getByTestId("settle-dialog").waitFor({ timeout: 2000 }).then(() => ap.getByTestId("settle-pix").click()).catch(() => undefined);
  await ap.getByText("Atendimento concluído.").first().waitFor();
  const m = await mail(four.email, "Cartão Fidelidade está completo");
  if (!m.Text.includes(rewardName)) throw new Error(m.Text.slice(0, 200));
  await ap.goto(`${BASE}/admin/clientes/${four.id}`);
  const card = await ap.getByTestId("loyalty-client-card").innerText();
  if (!card.includes("de presente disponível")) throw new Error(card);
  return `e-mail "${m.Subject}"`;
});

await step("F6", "Ajuste manual de carimbo com motivo", async () => {
  const c = clientWith(1, "ajuste");
  await ap.goto(`${BASE}/admin/clientes/${c.id}`);
  await ap.getByTestId("loyalty-adjust").click();
  await ap.getByLabel("Mais").click();
  await ap.getByTestId("loyalty-reason").fill("Atendimentos antes do sistema");
  await ap.getByTestId("loyalty-adjust-save").click();
  await ap.getByText("carimbo(s) adicionado(s)").first().waitFor();
  await ap.getByText("3 de 5 carimbos").waitFor();
  return "1 + 2 = 3 carimbos";
});

await step("F7", "Mel: menu 'Cartão fidelidade' mostra os carimbos da cliente", async () => {
  sql("delete from rate_limits");
  const melBefore = sql(`select enabled from assistant_settings where business_id='${biz}'`);
  sql(`update assistant_settings set enabled=true where business_id='${biz}'`);
  try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/`);
  await p.getByTestId("mel-open").click();
  await p.getByTestId("mel-panel").waitFor();
  await p.getByTestId("mel-pular-nome").click();
  await p.getByTestId("mel-menu-fidelidade").click();
  const form = p.getByTestId("mel-panel").getByTestId("loyalty-lookup");
  await form.getByTestId("loyalty-phone").fill(four.display);
  await form.getByTestId("loyalty-email").fill(four.email);
  await form.getByTestId("loyalty-lookup-submit").click();
  await p.getByTestId("mel-panel").getByTestId("loyalty-card-reward").waitFor();
  await p.getByTestId("mel-panel").screenshot({ path: `${SHOTS}/fidelidade-mel.png` });
  await ctx.close();
  return "presente mostrado na Mel";
  } finally {
    sql(`update assistant_settings set enabled=${melBefore === "t"} where business_id='${biz}'`);
  }
});

await step("F8", "Conclusão automática: confirmado de dia encerrado vira 'Concluído' e vale carimbo", async () => {
  const c = clientWith(0, "auto");
  sql(`update loyalty_programs set auto_complete=true where business_id='${biz}'`);
  const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${other}', '${c.id}', date_trunc('day', now()) - interval '1 day' + interval '1 hour', date_trunc('day', now()) - interval '1 day' + interval '1 hour 20 minutes', 'AG-FA${stamp}', 'X', 5000, 20, 'confirmed', 'admin') returning id`).split("\n")[0];
  await new Promise((r) => setTimeout(r, 61000)); // a checagem roda no máximo 1x por minuto
  await ap.goto(`${BASE}/admin`);
  const st = sql(`select status from appointments where id='${a}'`);
  if (st !== "completed") throw new Error(st);
  const stamps = sql(`select card_stamps from loyalty_status('${c.id}')`);
  if (stamps !== "1") throw new Error(`carimbos ${stamps}`);
  return "concluído sozinho · 1 carimbo";
});

await browser.close();
const b = JSON.parse(before);
sql(`update loyalty_programs set enabled=${b.enabled}, start_date='${b.start_date}', visits_required=${b.visits_required}, reward_service_id=${b.reward_service_id ? `'${b.reward_service_id}'` : "null"}, reward_valid_days=${b.reward_valid_days ?? "null"}, auto_complete=${b.auto_complete} where business_id='${biz}'`);
sql(`update appointments set status='cancelled' where reference_code='${reference}'`);
const ok = results.filter(Boolean).length;
console.log(`\nFidelidade: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

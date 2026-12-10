/**
 * Agendamento com mais de um procedimento (ambiente LOCAL).
 * Usa uma InfinitePay falsa em 127.0.0.1:4566 — inicie o site com
 * INFINITEPAY_API_BASE=http://127.0.0.1:4566. Nenhuma cobrança real.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import http from "node:http";
import { pickDay } from "./pick-day.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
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

// ---- InfinitePay falsa ----
const links = new Map();
const calls = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const url = new URL(req.url, "http://127.0.0.1:4566");
    const json = (code, obj) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (req.method === "POST" && url.pathname === "/links") {
      const body = JSON.parse(raw);
      calls.push(body);
      links.set(body.order_nsu, { body, slug: `slug${links.size + 1}`, paid: false });
      return json(200, { url: `http://127.0.0.1:4566/pagar/${body.order_nsu}` });
    }
    if (req.method === "POST" && url.pathname === "/payment_check") {
      const body = JSON.parse(raw);
      const l = links.get(body.order_nsu);
      if (!(l && l.paid && l.tx === body.transaction_nsu && l.slug === body.slug)) return json(200, { success: false });
      return json(200, { success: true, paid: true, amount: l.body.items[0].price, paid_amount: l.body.items[0].price, installments: 1, capture_method: "pix" });
    }
    const m = url.pathname.match(/^\/pagar\/([0-9a-f-]{36})$/);
    if (m && links.has(m[1])) {
      const l = links.get(m[1]);
      l.paid = true;
      l.tx = `TX${Date.now()}`;
      const back = new URL(l.body.redirect_url);
      for (const [k, v] of Object.entries({ order_nsu: m[1], slug: l.slug, transaction_nsu: l.tx, capture_method: "pix" })) back.searchParams.set(k, v);
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }
    json(404, {});
  });
});
await new Promise((r) => fake.listen(4566, "127.0.0.1", r));

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const cat = sql(`select id from service_categories where business_id='${biz}' order by sort_order limit 1`);
const [virilha, buco] = sql(
  `insert into services (business_id, category_id, name, price_cents, duration_minutes) values
   ('${biz}', '${cat}', 'Virilha M${stamp}', 7000, 60), ('${biz}', '${cat}', 'Buço M${stamp}', 2000, 25) returning id`,
).split("\n");
sql(`insert into coupons (business_id, code, discount_type, discount_value, service_ids, active) values
     ('${biz}', 'BUCO${stamp}', 'percent', 50, array['${buco}']::uuid[], true),
     ('${biz}', 'TUDO${stamp}', 'percent', 10, null, true)`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
let reference = "";
let token = "";
let apptId = "";

await step("M1", "Cliente escolhe Virilha + Buço: a barra soma tempo e valor", async () => {
  await p.goto(`${BASE}/agendar/julia-santos-epil`);
  await p.getByTestId(`escolher-${virilha}`).click();
  await p.getByTestId(`escolher-${buco}`).click();
  const total = await p.getByTestId("servicos-total").innerText();
  const dur = await p.getByTestId("servicos-duracao").innerText();
  const names = await p.getByTestId("servicos-nomes").innerText();
  if (!/90,00/.test(total) || !/1h\s?25/.test(dur) || names !== `Virilha M${stamp} + Buço M${stamp}`) throw new Error(`${names} · ${total} · ${dur}`);
  await p.getByTestId(`escolher-${virilha}`).scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${SHOTS}/multi-servicos-escolha.png` });
  return `${names} · ${total.replace(/\s+/g, " ")} · ${dur.trim()}`;
});

await step("M2", "Tocar de novo tira o procedimento; adicionar de volta e continuar", async () => {
  await p.getByTestId(`escolher-${buco}`).click();
  if (!/70,00/.test(await p.getByTestId("servicos-total").innerText())) throw new Error("não removeu");
  await p.getByTestId(`escolher-${buco}`).click();
  await p.getByTestId("servicos-continuar").click();
  await p.getByText("Escolha a data").waitFor();
  const sub = await p.locator("h1 + p").first().innerText();
  if (!sub.includes("1h25") && !sub.includes("1h 25")) throw new Error(sub);
  return sub;
});

let slotTime = "";
await step("M3", "Revisão mostra cada procedimento, duração total, valor total e o sinal de 50% do total", async () => {
  await pickDay(p, 8);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  slotTime = (await slots.first().textContent()).trim();
  await slots.first().click();
  await p.fill("#fullName", "Marina Multi Teste");
  await p.fill("#phone", `(31) 95555-${stamp.slice(0, 4)}`);
  await p.fill("#email", `multi.${stamp}@exemplo.com.br`);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  const summary = p.getByTestId("booking-summary");
  await summary.waitFor();
  const text = await summary.innerText();
  for (const t of [`Virilha M${stamp} + Buço M${stamp}`, "Duração total", "1h25", "Valor total", "R$ 90,00", "R$ 70,00", "R$ 20,00"])
    if (!text.replace(/\s+/g, " ").includes(t)) throw new Error(`faltou "${t}": ${text}`);
  const dep = await p.getByTestId("deposit-notice").innerText();
  if (!/45,00/.test(dep)) throw new Error(dep);
  await p.screenshot({ path: `${SHOTS}/multi-servicos-revisao.png`, fullPage: true });
  return "R$ 90,00 · sinal R$ 45,00";
});

await step("M4", "Cupom só do Buço (50%) desconta só o Buço; o sinal acompanha", async () => {
  await p.fill("#coupon", `BUCO${stamp}`);
  await p.getByTestId("apply-coupon").click();
  await p.getByText("aplicado").waitFor();
  const text = (await p.getByTestId("booking-summary").innerText()).replace(/\s+/g, " ");
  if (!text.includes("R$ 10,00") || !text.includes("R$ 80,00")) throw new Error(text);
  const dep = await p.getByTestId("deposit-notice").innerText();
  if (!/40,00/.test(dep)) throw new Error(dep);
  // Cupom geral de 10% vale sobre a soma (conferido direto no banco)
  const geral = sql(`select discount_cents || ' ' || final_cents from coupon_check_multi('${biz}', 'TUDO${stamp}', array['${virilha}','${buco}']::uuid[], null, false)`);
  if (geral !== "900 8100") throw new Error(`cupom geral: ${geral}`);
  return "Buço −R$ 10,00 → R$ 80,00 · sinal R$ 40,00; cupom geral 10% = −R$ 9,00";
});

await step("M5", "Confirma: salva os 2 procedimentos, valor e sinal certos, e ocupa 1h30 na agenda (tempo real arredondado)", async () => {
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  reference = (await p.getByTestId("booking-reference").innerText()).trim();
  token = (await p.getByTestId("manage-link").getAttribute("href")).split("/").pop();
  const row = sql(
    `select id || '|' || service_name || '|' || price_cents || '|' || duration_minutes || '|' || (extract(epoch from ends_at - starts_at)/60)::int || '|' || deposit_cents || '|' || (extras->0->>'kind') || '|' || coalesce(coupon_code,'') from appointments where reference_code='${reference}'`,
  ).split("|");
  apptId = row[0];
  const expect = [`Virilha M${stamp} + Buço M${stamp}`, "8000", "85", "90", "4000", "servico", `BUCO${stamp}`];
  const got = row.slice(1);
  if (got.join("|") !== expect.join("|")) throw new Error(got.join(" · "));
  await p.screenshot({ path: `${SHOTS}/multi-servicos-sucesso.png`, fullPage: true });
  return `${reference} · ${got.slice(0, 5).join(" · ")}`;
});

await step("M6", "O tempo do atendimento fica bloqueado para outras clientes", async () => {
  const start = sql(`select starts_at from appointments where id='${apptId}'`);
  const day = sql(`select (starts_at at time zone 'America/Sao_Paulo')::date from appointments where id='${apptId}'`);
  const taken = sql(
    `select count(*) from get_available_slots_v2('${biz}', '${buco}', '${day}', 0, null, true) where slot_start in ('${start}'::timestamptz, '${start}'::timestamptz + interval '1 hour')`,
  );
  if (taken !== "0") throw new Error(`${taken} horário(s) ainda livres`);
  return "horário e hora seguinte indisponíveis";
});

await step("M7", "Sinal pela InfinitePay: link com o valor do sinal do total e os 2 procedimentos; Pix confirma", async () => {
  const btn = p.getByTestId("pay-deposit-link");
  await btn.waitFor();
  const c = calls.at(-1);
  if (c.items[0].price !== 4000 || !c.items[0].description.includes(`Virilha M${stamp} + Buço M${stamp}`)) throw new Error(JSON.stringify(c.items));
  await btn.click();
  await p.getByTestId("payment-ok").waitFor({ timeout: 15000 });
  const row = sql(`select status || ' ' || deposit_status from appointments where id='${apptId}'`);
  if (row !== "confirmed pago") throw new Error(row);
  return `${c.items[0].description} · R$ 40,00 · ${row}`;
});

await step("M8", "Reagendar pelo link mantém os 2 procedimentos e o tempo de 1h30", async () => {
  const hash = createHash("sha256").update(token).digest("hex");
  const newStart = sql(
    `select slot_start from get_available_slots_v3('${biz}', array['${virilha}','${buco}']::uuid[], (select (starts_at at time zone 'America/Sao_Paulo')::date + 2 from appointments where id='${apptId}'), 0, '${apptId}', true) order by 1 limit 1`,
  );
  if (!newStart) throw new Error("sem horário para reagendar");
  sql(`select * from reschedule_booking_by_token('${hash}', '${newStart}')`);
  const row = sql(`select (extract(epoch from ends_at - starts_at)/60)::int || ' ' || duration_minutes from appointments where id='${apptId}'`);
  if (row !== "90 85") throw new Error(row);
  return row;
});

await step("M9", "Tempo real: 1 procedimento de 1h ocupa 1h; Buço + Virilha (1h25) ocupa 1h30", async () => {
  const day = sql(`select (now() at time zone 'America/Sao_Paulo')::date + 12`);
  const one = sql(`select (extract(epoch from slot_end - slot_start)/60)::int from get_available_slots_v2('${biz}', '${virilha}', '${day}', 0, null, true) limit 1`);
  const two = sql(`select (extract(epoch from slot_end - slot_start)/60)::int from get_available_slots_v3('${biz}', array['${buco}','${virilha}']::uuid[], '${day}', 0, null, true) limit 1`);
  if (one !== "60" || two !== "90") throw new Error(`${one} / ${two}`);
  return `1 procedimento: ${one} min · 2 procedimentos: ${two} min`;
});

await browser.close();
fake.close();
sql(`update appointments set status='cancelled' where id='${apptId}'`);
sql(`delete from coupons where code in ('BUCO${stamp}', 'TUDO${stamp}')`);
sql(`update services set status='archived' where id in ('${virilha}', '${buco}')`);
const ok = results.filter(Boolean).length;
console.log(`\nVários procedimentos: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

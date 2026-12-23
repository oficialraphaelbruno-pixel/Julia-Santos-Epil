/**
 * Vale-presente digital (ambiente LOCAL). InfinitePay falsa em 127.0.0.1:4566
 * (inicie o site com INFINITEPAY_API_BASE=http://127.0.0.1:4566). Nenhuma cobrança real.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import http from "node:http";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const OWNER = "julia.teste@exemplo.com.br";
const PLATFORM = "raphael.teste@exemplo.com.br";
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

// InfinitePay falsa
const links = new Map();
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
      const slug = `vslug${links.size + 1}`;
      links.set(body.order_nsu, { body, slug, paid: false });
      return json(200, { url: `http://127.0.0.1:4566/pagar/${body.order_nsu}` });
    }
    if (req.method === "POST" && url.pathname === "/payment_check") {
      const body = JSON.parse(raw);
      const l = links.get(body.order_nsu);
      const ok = l && l.paid && l.tx === body.transaction_nsu && l.slug === body.slug;
      if (!ok) return json(200, { success: false });
      return json(200, { success: true, paid: true, amount: l.body.items[0].price, paid_amount: l.body.items[0].price, installments: 1, capture_method: "credit_card" });
    }
    const m = url.pathname.match(/^\/pagar\/([0-9a-f-]{36})$/);
    if (m && links.has(m[1])) {
      const l = links.get(m[1]);
      l.paid = true;
      l.tx = `TX${Date.now()}`;
      const back = new URL(l.body.redirect_url);
      for (const [k, v] of Object.entries({ order_nsu: m[1], slug: l.slug, transaction_nsu: l.tx, capture_method: "credit_card" })) back.searchParams.set(k, v);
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
const before = sql(`select row_to_json(s) from (select deposit_provider, infinitepay_handle, infinitepay_pix from booking_settings where business_id='${biz}') s`);
sql(`update booking_settings set deposit_provider='infinitepay', infinitepay_handle='caroline-julia-79y', infinitepay_pix=false, deposit_enabled=true where business_id='${biz}'`);
const svc = sql(`select id from services where business_id='${biz}' and status='active' and show_online and not is_combo order by sort_order limit 1`);
const svcName = sql(`select name from services where id='${svc}'`);
const svcPrice = Number(sql(`select price_cents from services where id='${svc}'`));

const svc2 = sql(`select id from services where business_id='${biz}' and status='active' and show_online and id<>'${svc}' order by sort_order desc limit 1`);
const svc2Name = sql(`select name from services where id='${svc2}'`);
const svc2Price = Number(sql(`select price_cents from services where id='${svc2}'`));
sql(`update gift_card_settings set service_ids = '{}' where business_id='${biz}'`);
sql(`update appointments set status='cancelled' where reference_code like 'AG-VP%' and status='confirmed'`);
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

const adm = await login(PLATFORM);
await step("V1", "ADM Supremo: liga o vale (dois procedimentos) e cria a campanha de Natal", async () => {
  await adm.goto(`${BASE}/admin/vale-presente`);
  const form = adm.getByTestId("gift-settings");
  const sw = form.getByTestId("gift-enabled");
  if ((await sw.getAttribute("aria-checked")) !== "true") await sw.click();
  const box = form.locator("label").filter({ hasText: svcName }).locator("input[type=checkbox]");
  if (!(await box.isChecked())) await box.check();
  const box2 = form.locator("label").filter({ hasText: svc2Name }).locator("input[type=checkbox]").first();
  if (!(await box2.isChecked())) await box2.check();
  await adm.getByTestId("gift-settings-save").click();
  await adm.getByText("Vale-presente salvo e ativo no site.").first().waitFor();
  sql(`delete from gift_card_campaigns where business_id='${biz}'`);
  await adm.getByTestId("gc-new").click();
  await adm.getByTestId("gc-name").fill("Natal");
  await adm.getByTestId("gc-theme").selectOption("natal");
  await adm.getByTestId("gc-save").click();
  await adm.getByText("Campanha salva.").first().waitFor();
  await adm.getByTestId("gc-row").filter({ hasText: "Natal" }).getByText("No ar agora").waitFor();
  sql(`insert into gift_card_campaigns (business_id, name, theme, sort_order) values ('${biz}', 'Mês das Mulheres', 'mulheres', 9)`);
  const row = sql(`select enabled || '|' || (cardinality(service_ids) >= 2) from gift_card_settings where business_id='${biz}'`);
  if (row !== "true|true") throw new Error(row);
  return row;
});

await step("V2", "Julia (proprietária) não vê a aba Vale-presente nem a configuração", async () => {
  const p = await login(OWNER);
  if (await p.getByRole("link", { name: "Vale-presente" }).count()) throw new Error("menu aparece para a Julia");
  await p.goto(`${BASE}/admin/vale-presente`);
  await p.waitForURL(/erro=permissao/);
  await p.context().close();
  return "bloqueado";
});

const buyer = `compra.${stamp}@exemplo.com.br`;
const recipient = `presente.${stamp}@exemplo.com.br`;
let pixOrder = "";
await step("V3", "Compra no site (R$ 100, Pix): pedido criado, Pix da chave do studio e 'Já fiz o Pix'", async () => {
  sql("delete from rate_limits");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/vale-presente`);
  await p.getByTestId("gift-form").waitFor();
  const list = p.getByTestId("gift-services");
  await list.getByRole("button", { name: svcName }).first().click();
  await list.getByRole("button", { name: svc2Name }).first().click();
  await p.getByTestId("gift-total").getByText("2 procedimentos").waitFor();
  await p.getByTestId("gift-recipient-name").fill("Beatriz Presenteada");
  await p.getByTestId("gift-recipient-email").fill(recipient);
  await p.getByTestId("gift-message").fill("Feliz Natal, amiga! Você merece. 💛");
  await p.getByTestId("gift-buyer-name").fill("Amanda Compradora");
  await p.getByTestId("gift-buyer-phone").fill("(31) 98877-6655");
  await p.getByTestId("gift-buyer-email").fill(buyer);
  await p.getByTestId("gift-terms").check();
  await p.screenshot({ path: `${SHOTS}/vale-compra.png`, fullPage: true });
  await p.getByTestId("gift-submit").click();
  await p.waitForURL(/\/vale-presente\/pedido\//);
  pixOrder = p.url().split("/").pop();
  await p.getByTestId("gift-pix").waitFor();
  if (!(await p.getByTestId("gift-pay-card").count())) throw new Error("sem botão do cartão");
  await p.getByTestId("gift-pix-inform").click();
  await p.getByTestId("gift-pix-informed").waitFor();
  await p.screenshot({ path: `${SHOTS}/vale-pedido.png`, fullPage: true });
  await ctx.close();
  const row = sql(`select status || '|' || amount_cents || '|' || theme || '|' || (pix_informed_at is not null) from gift_cards where id='${pixOrder}'`);
  if (row !== `aguardando|${svcPrice + svc2Price}|natal|true`) throw new Error(row);
  return row;
});

let pixCode = "";
await step("V4", "Julia confere o Pix e libera: vale ativo, receita no Financeiro e e-mails com o código", async () => {
  const p = await login(OWNER);
  await p.goto(`${BASE}/admin/vale-presente/${pixOrder}`);
  p.once("dialog", (d) => d.accept());
  await p.getByTestId("gift-confirm-pix").click();
  await p.getByText("Pagamento confirmado").first().waitFor();
  pixCode = sql(`select code from gift_cards where id='${pixOrder}'`);
  const st = sql(`select status from gift_cards where id='${pixOrder}'`);
  const pay = sql(`select count(*) from payments where description like 'Vale-presente ${pixCode}%' and amount_cents=${svcPrice + svc2Price}`);
  if (st !== "ativo" || pay !== "1") throw new Error(`${st} ${pay}`);
  const m = await mail(recipient, "te deu um vale-presente");
  if (!m.HTML.includes(pixCode) || !m.HTML.includes("Feliz Natal, amiga!")) throw new Error("e-mail sem código/mensagem");
  await mail(buyer, "está pronto");
  await p.context().close();
  return `${pixCode} enviado`;
});

await step("V5", "Compra no cartão (procedimento) pela InfinitePay: libera sozinho na volta", async () => {
  sql("delete from rate_limits");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/vale-presente`);
  // Limite de 8 horas: com a lista toda liberada no painel local, marca tudo o que der.
  sql(`update gift_card_settings set service_ids = (select array_agg(id) from services where business_id='${biz}' and status='active') where business_id='${biz}'`);
  await p.reload();
  const all = p.getByTestId("gift-services").getByRole("button");
  for (let i = 0; i < (await all.count()); i++) if (await all.nth(i).isEnabled()) await all.nth(i).click();
  const mins = Number(sql(`select sum(duration_minutes) from services where business_id='${biz}' and status='active'`));
  if (mins > 480 && !(await p.getByTestId("gift-services").locator("button:disabled").count())) throw new Error("passou de 8 horas");
  await p.reload();
  await p.getByTestId("gift-services").getByRole("button", { name: new RegExp(svcName) }).first().click();
  await p.getByTestId("gift-recipient-name").fill("Carla Cartão");
  await p.getByTestId("gift-buyer-name").fill("Diana Compradora");
  await p.getByTestId("gift-buyer-phone").fill("(31) 98877-1122");
  await p.getByTestId("gift-buyer-email").fill(`cartao.${stamp}@exemplo.com.br`);
  await p.getByTestId("gift-terms").check();
  await p.getByTestId("gift-submit").click();
  await p.waitForURL(/\/vale-presente\/pedido\//);
  const id = p.url().split("/").pop();
  await p.getByTestId("gift-pay-card").click();
  await p.waitForURL(new RegExp(`/vale-presente/pedido/${id}`));
  await p.getByTestId("gift-code").waitFor();
  const row = sql(`select status || '|' || payment_method || '|' || amount_cents || '|' || kind from gift_cards where id='${id}'`);
  await ctx.close();
  if (row !== `ativo|cartao_credito|${svcPrice}|procedimento`) throw new Error(row);
  return row;
});

await step("V6", "Agendamento com ?vale=: o vale entra sozinho na revisão e desconta o valor", async () => {
  sql("delete from rate_limits");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  const { pickDay } = await import("./pick-day.mjs");
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}&vale=${pixCode}`);
  await pickDay(p, 11);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", "Beatriz Presenteada");
  await p.fill("#phone", "(31) 98811-2299");
  await p.fill("#email", recipient);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("gift-applied").waitFor({ timeout: 10000 });
  const summary = await p.getByTestId("booking-summary").innerText();
  if (!summary.includes("Vale-presente")) throw new Error(summary);
  await p.getByTestId("booking-summary").screenshot({ path: `${SHOTS}/vale-resumo.png` });
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  const ref = (await p.getByTestId("booking-reference").innerText()).trim();
  await ctx.close();
  const used = svcPrice;
  const row = sql(`select a.gift_card_discount_cents || '|' || g.balance_cents from appointments a, gift_cards g where a.reference_code='${ref}' and g.code='${pixCode}'`);
  if (row !== `${used}|${svcPrice + svc2Price - used}`) throw new Error(row);
  sql(`update appointments set status='cancelled' where reference_code='${ref}'`);
  const back = sql(`select balance_cents || '|' || status from gift_cards where code='${pixCode}'`);
  if (back !== `${svcPrice + svc2Price}|ativo`) throw new Error(`não devolveu: ${back}`);
  return `${ref}: −${(used / 100).toFixed(2)}, cancelado devolve o saldo`;
});

await step("V7", "Painel do agendamento: usar e remover o vale", async () => {
  const p = await login(OWNER);
  const client = sql(`select id from clients where business_id='${biz}' limit 1`);
  const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
  const a = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${svc}', '${client}', date_trunc('day', now()) + interval '20 days' + interval '2 hours', date_trunc('day', now()) + interval '20 days' + interval '2 hours 20 minutes', 'AG-VP${stamp}', 'X', 6000, 20, 'confirmed', 'admin') returning id`).split("\n")[0];
  await p.goto(`${BASE}/admin/agenda/${a}`);
  await p.getByTestId("gift-appt-code").fill(pixCode);
  await p.getByTestId("gift-appt-apply").click();
  await p.getByTestId("gift-appt-applied").waitFor();
  if (sql(`select price_cents from appointments where id='${a}'`) !== "0") throw new Error("não descontou");
  await p.getByRole("button", { name: /Remover vale/ }).click();
  await p.getByTestId("gift-appt-form").waitFor();
  const r = sql(`select price_cents || '|' || (select balance_cents from gift_cards where code='${pixCode}') from appointments where id='${a}'`);
  sql(`update appointments set status='cancelled' where id='${a}'`);
  await p.context().close();
  if (r !== `6000|${svcPrice + svc2Price}`) throw new Error(r);
  return "aplicar/remover ok";
});

await browser.close();
fake.close();
const b = JSON.parse(before);
sql(`update booking_settings set deposit_provider='${b.deposit_provider}', infinitepay_handle=${b.infinitepay_handle ? `'${b.infinitepay_handle}'` : "null"}, infinitepay_pix=${b.infinitepay_pix} where business_id='${biz}'`);
const ok = results.filter(Boolean).length;
console.log(`\nVale-presente: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

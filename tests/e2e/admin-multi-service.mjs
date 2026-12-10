/**
 * Painel: editar os procedimentos de um agendamento (ambiente LOCAL).
 * Ex.: agendamento de "Combo virilha + bumbum" e a Julia inclui "Perna Completa".
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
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

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
const [combo, perna, buco] = sql(
  `insert into services (business_id, name, price_cents, duration_minutes, is_combo) values
   ('${biz}', 'Combo Virilha Bumbum A${stamp}', 11500, 90, true),
   ('${biz}', 'Perna Completa A${stamp}', 9000, 120, false),
   ('${biz}', 'Buço A${stamp}', 2000, 40, false) returning id`,
).split("\n");
const client = sql(`insert into clients (business_id, full_name, phone, email) values ('${biz}', 'Pamela Teste ${stamp}', '55319${stamp.padStart(8, "4")}', 'pamela${stamp}@exemplo.com.br') returning id`);
// Dia útil daqui a ~3 semanas, 09:00 local, combo de 90 min = 2 blocos de 1h
const day = sql(`select d::date from generate_series((now() at time zone 'America/Sao_Paulo')::date + 20, (now() at time zone 'America/Sao_Paulo')::date + 30, interval '1 day') d
  where exists (select 1 from working_hours w where w.professional_id='${prof}' and w.weekday = extract(dow from d) and w.is_open and w.open_time <= '13:00' and w.close_time >= '18:00')
    and not exists (select 1 from appointments a where a.professional_id='${prof}' and (a.starts_at at time zone 'America/Sao_Paulo')::date = d::date and a.status not in ('cancelled','no_show'))
  order by 1 limit 1`);
const appt = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
  values ('${biz}', '${prof}', '${combo}', '${client}', ('${day} 13:00')::timestamp at time zone 'America/Sao_Paulo', ('${day} 15:00')::timestamp at time zone 'America/Sao_Paulo',
          'AG-AM${stamp}', 'Combo Virilha Bumbum A${stamp}', 11500, 90, 'confirmed', 'admin') returning id`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
await p.goto(`${BASE}/admin/login`);
await p.fill("#email", EMAIL);
await p.fill("#password", PASSWORD);
await p.getByRole("button", { name: "Entrar" }).click();
await p.waitForURL(`${BASE}/admin`);

await step("A1", "Editar agendamento mostra 'Procedimentos adicionais' com a opção de incluir", async () => {
  await p.goto(`${BASE}/admin/agenda/${appt}?editar=1`);
  await p.getByTestId("ap-extras").waitFor();
  const price = await p.inputValue("#ap-price");
  if (price !== "115,00") throw new Error(price);
  return `valor atual ${price}`;
});

await step("A2", "Julia inclui Perna Completa: valor e tempo total se ajustam", async () => {
  await p.getByTestId("ap-extra-add").selectOption(perna);
  await p.getByTestId("ap-extra-item").first().waitFor();
  const price = await p.inputValue("#ap-price");
  const total = await p.getByTestId("ap-extras-total").innerText();
  if (price !== "205,00" || !/3h30/.test(total) || !/205,00/.test(total)) throw new Error(`${price} · ${total}`);
  await p.screenshot({ path: `${SHOTS}/painel-incluir-procedimento.png`, fullPage: true });
  return `${price} · ${total.replace(/\s+/g, " ")}`;
});

await step("A3", "Salvar grava os 2 procedimentos, o valor, a duração e reserva 4 horas na agenda", async () => {
  await p.getByRole("button", { name: "Salvar alterações" }).click();
  await p.getByText("Agendamento atualizado.").first().waitFor({ timeout: 15000 });
  const row = sql(
    `select service_name || '|' || price_cents || '|' || duration_minutes || '|' || (extract(epoch from ends_at - starts_at)/60)::int || '|' || (extras->0->>'kind') || '|' || to_char(starts_at at time zone 'America/Sao_Paulo', 'HH24:MI') from appointments where id='${appt}'`,
  );
  const expect = `Combo Virilha Bumbum A${stamp} + Perna Completa A${stamp}|20500|210|240|servico|13:00`;
  if (row !== expect) throw new Error(row);
  await p.goto(`${BASE}/admin/agenda/${appt}`);
  const extras = await p.getByTestId("agendamento-extras").innerText();
  if (!extras.includes("Procedimentos adicionais") || !extras.includes(`Perna Completa A${stamp}`)) throw new Error(extras);
  return row.split("|").slice(0, 4).join(" · ");
});

await step("A4", "Se o tempo novo bater em outra cliente, o painel avisa e não salva", async () => {
  // Outra cliente às 17:00 no mesmo dia; incluir Buço (+40 min → 4h10 = 5 blocos) passaria das 17:00
  const other = sql(`insert into appointments (business_id, professional_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${client}', ('${day} 17:00')::timestamp at time zone 'America/Sao_Paulo', ('${day} 18:00')::timestamp at time zone 'America/Sao_Paulo',
            'AG-AN${stamp}', 'Outra', 1000, 60, 'confirmed', 'admin') returning id`);
  await p.goto(`${BASE}/admin/agenda/${appt}?editar=1`);
  await p.getByTestId("ap-extra-item").first().waitFor();
  await p.getByTestId("ap-extra-add").selectOption(buco);
  await p.getByRole("button", { name: "Salvar alterações" }).click();
  await p.locator("[data-sonner-toast]").first().waitFor({ timeout: 15000 });
  const toast = await p.locator("[data-sonner-toast]").first().innerText();
  const row = sql(`select duration_minutes from appointments where id='${appt}'`);
  sql(`delete from appointments where id='${other}'`);
  if (row !== "210" || /atualizado/i.test(toast)) throw new Error(`${row} · ${toast}`);
  return toast.replace(/\s+/g, " ");
});

await step("A5", "Tirar o procedimento adicional volta ao combo, ao valor e a 1 hora (regra de 1 procedimento)", async () => {
  await p.goto(`${BASE}/admin/agenda/${appt}?editar=1`);
  await p.getByTestId("ap-extra-item").first().waitFor();
  await p.getByRole("button", { name: `Tirar Perna Completa A${stamp}` }).click();
  if ((await p.getByTestId("ap-extra-item").count()) !== 0) throw new Error("não tirou");
  if ((await p.inputValue("#ap-price")) !== "115,00") throw new Error(await p.inputValue("#ap-price"));
  await p.getByRole("button", { name: "Salvar alterações" }).click();
  await p.getByText("Agendamento atualizado.").first().waitFor({ timeout: 15000 });
  const row = sql(`select service_name || '|' || price_cents || '|' || duration_minutes || '|' || (extract(epoch from ends_at - starts_at)/60)::int || '|' || coalesce(extras::text,'null') from appointments where id='${appt}'`);
  if (row !== `Combo Virilha Bumbum A${stamp}|11500|90|60|null`) throw new Error(row);
  return row.split("|").slice(0, 4).join(" · ");
});

await step("A6", "Novo agendamento pelo painel também aceita vários procedimentos", async () => {
  await p.goto(`${BASE}/admin/agenda/novo?cliente=${client}&servico=${buco}&data=${day}&hora=15:00`);
  await p.getByTestId("ap-extras").waitFor();
  await p.getByTestId("ap-extra-add").selectOption(perna);
  if ((await p.inputValue("#ap-price")) !== "110,00") throw new Error(await p.inputValue("#ap-price"));
  await p.getByTestId("ap-extra-item").first().waitFor();
  await p.getByRole("button", { name: "Criar agendamento" }).click();
  await p.waitForURL(/\/admin\/agenda\/[0-9a-f-]{36}$/, { timeout: 15000 });
  const id = p.url().split("/").pop();
  const row = sql(`select service_name || '|' || price_cents || '|' || duration_minutes || '|' || (extract(epoch from ends_at - starts_at)/60)::int from appointments where id='${id}'`);
  sql(`update appointments set status='cancelled' where id='${id}'`);
  if (row !== `Buço A${stamp} + Perna Completa A${stamp}|11000|160|180`) throw new Error(row);
  return row;
});

await browser.close();
sql(`update appointments set status='cancelled' where id='${appt}'`);
sql(`update services set status='archived' where id in ('${combo}', '${perna}', '${buco}')`);
const ok = results.filter(Boolean).length;
console.log(`\nPainel: editar procedimentos: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

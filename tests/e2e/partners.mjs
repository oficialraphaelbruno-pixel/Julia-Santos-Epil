/** Área de sócios (ambiente LOCAL): só o administrador geral. */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);
const sql = (q) => execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
  console.log(`✅ ${msg}`);
};
sql("delete from partner_purchases; delete from partner_reimbursements; delete from partner_closings; delete from partner_settings; delete from rate_limits");
sql("update partners set percent = case name when 'Julia' then 60 else 40 end");
const nota = "/tmp/claude-0/s/475416829897/scratchpad/nota.pdf";
writeFileSync(nota, "%PDF-1.4\n%%EOF");

const browser = await chromium.launch();
async function login(email) {
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await p.goto(`${BASE}/admin/login`);
  await p.fill("#email", email);
  await p.fill("#password", "TesteLocal2026");
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(`${BASE}/admin`);
  return p;
}
try {
  const p = await login("raphael.teste@exemplo.com.br");
  await p.goto(`${BASE}/admin/socios`);
  await p.getByTestId("nova-compra").click();
  await p.fill('[role=dialog] [name="description"]', "Maca nova");
  await p.fill('[role=dialog] [name="amount"]', "900,00");
  await p.selectOption('[role=dialog] [name="paidBy"]', { label: "Raphael (do bolso)" });
  await p.fill('[role=dialog] [name="account"]', "Cartão PJ");
  await p.fill('[role=dialog] [name="installments"]', "3");
  await p.setInputFiles('[role=dialog] [name="receipt"]', nota);
  await p.getByRole("button", { name: "Salvar compra" }).click();
  await p.getByText("Compra registrada.").waitFor();
  await p.getByTestId("compras").getByText("Maca nova").waitFor();
  check((await p.getByTestId("compras").innerText()).includes("Cartão PJ · 3x · pago por Raphael"), "compra detalhada no cartão, por sócio");
  check(sql("select receipt_path is not null from partner_purchases") === "t", "nota anexada");
  await p.getByRole("button", { name: "Ver nota" }).or(p.getByLabel("Ver nota")).first().waitFor();

  const percents = p.getByTestId("porcentagens").locator('input[type="number"]');
  await percents.nth(2).fill("10");
  await percents.nth(1).fill("35");
  check((await percents.nth(0).inputValue()) === "55", "com 10% de reserva, 35 do Raphael deixa 55 para a Julia");
  await p.getByRole("button", { name: "Salvar porcentagens" }).click();
  await p.getByText("Porcentagens salvas.").waitFor();
  check(sql("select string_agg(percent::text, ',' order by position) from partners") === "55.00,35.00", "porcentagens gravadas");

  await p.getByRole("button", { name: /Fechar mês/ }).click();
  await p.getByText("Mês fechado.").waitFor();
  check(sql("select count(*) from partner_closings") === "1", "mês fechado");
  await p.screenshot({ path: "/tmp/claude-0/s/475416829897/scratchpad/socios.png", fullPage: true });

  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByTestId("pdf-socios").click()]);
  await dl.saveAs("/tmp/claude-0/s/475416829897/scratchpad/socios.pdf");
  check(readFileSync("/tmp/claude-0/s/475416829897/scratchpad/socios.pdf").subarray(0, 4).toString() === "%PDF", "PDF exportado");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload();
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "cabe no celular");

  const j = await login("julia.teste@exemplo.com.br");
  check((await j.locator('a[href="/admin/socios"]').count()) === 0, "menu não aparece para a Julia");
  await j.goto(`${BASE}/admin/socios`);
  check(!j.url().includes("/socios"), "página bloqueada para a Julia");
  check((await j.request.get(`${BASE}/admin/socios/pdf`)).status() === 403, "PDF bloqueado para a Julia");
  const owner = sql("select user_id from business_members where role='owner' limit 1");
  const seen = sql(`begin; set local role authenticated; set local request.jwt.claims = '{"sub":"${owner}","role":"authenticated"}'; select (select count(*) from partner_purchases) + (select count(*) from partners) + (select count(*) from partner_closings) + (select count(*) from storage.objects where bucket_id='partner-docs'); rollback;`);
  check(seen === "0", "o banco não devolve nada para a proprietária");
} finally {
  await browser.close();
}

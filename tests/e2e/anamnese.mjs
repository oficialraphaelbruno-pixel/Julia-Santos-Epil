/**
 * Ficha de anamnese no agendamento + PDF no e-mail + sinal vencido (ambiente LOCAL).
 * E-mails conferidos no Mailpit local (127.0.0.1:54324).
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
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

const HEALTH = ["alergia", "medicamentos", "roacutan", "pele", "diabetes", "hormonais", "circulatorios", "epilepsia", "cancer", "queloide", "gravida", "amamentando"];
const AESTH = ["reacao", "encravados"];

sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-6);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const before = sql(`select require_anamnese from booking_settings where business_id='${biz}'`);
sql(`update booking_settings set require_anamnese=true where business_id='${biz}'`);
const svc = sql(`select id from services where business_id='${biz}' and status='active' and show_online and not is_combo order by sort_order limit 1`);
const phone = `(31) 97${stamp.slice(0, 3)}-${stamp.slice(3)}`;
const email = `anamnese.${stamp}@exemplo.com.br`;

const browser = await chromium.launch();
const cliente = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });

async function untilData(dayIndex) {
  const p = await cliente.newPage();
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await pickDay(p, dayIndex);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor();
  await slots.first().click();
  await p.fill("#fullName", "Fernanda Anamnese Teste");
  await p.fill("#phone", phone);
  await p.fill("#email", email);
  await p.locator("#email").blur();
  return p;
}
async function allNo(p) {
  for (const k of [...HEALTH, ...AESTH]) await p.getByTestId(`anamnese-${k}-nao`).click();
}

let reference = "";
await step("A1", "Ficha aparece; sem responder não conclui; 'Sim' abre o 'Qual' e é obrigatório", async () => {
  const p = await untilData(14);
  await p.getByTestId("anamnese-form").waitFor();
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByText("Confira a ficha de anamnese").first().waitFor();
  if (await p.getByTestId("booking-summary").count()) throw new Error("foi para a revisão sem a ficha");
  await allNo(p);
  await p.getByTestId("anamnese-alergia-sim").click();
  await p.getByTestId("anamnese-alergia-qual").waitFor();
  await p.getByTestId("anamnese-sensibilidade-media").click();
  await p.getByTestId("anamnese-aceite").check();
  await p.getByTestId("anamnese-assinatura").fill("Fernanda Anamnese Teste");
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByText("Informe sua data de nascimento").waitFor();
  await p.getByTestId("anamnese-nascimento").fill("1994-03-08");
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByText("Conte qual").first().waitFor();
  await p.getByTestId("anamnese-alergia-qual").fill("cera de mel");
  await p.getByTestId("anamnese-form").screenshot({ path: `${SHOTS}/anamnese-ficha.png` });
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("booking-summary").waitFor({ timeout: 10000 });
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByText("Agendamento realizado com sucesso! ✨").waitFor({ timeout: 20000 });
  reference = (await p.getByTestId("booking-reference").innerText()).trim();
  const row = sql(
    `select an.answers->>'alergia' || '|' || (an.answers->>'alergia_qual') || '|' || an.signed_name || '|' || coalesce(c.birthday::text,'') from anamneses an join appointments a on a.id=an.appointment_id join clients c on c.id=an.client_id where a.reference_code='${reference}'`,
  );
  if (row !== "sim|cera de mel|Fernanda Anamnese Teste|1994-03-08") throw new Error(row);
  await p.close();
  return `${reference} · ficha salva · aniversário gravado`;
});

await step("A2", "Roacutan 'Sim' impede concluir e orienta falar no WhatsApp", async () => {
  sql("delete from rate_limits");
  const p = await untilData(15);
  await p.getByTestId("anamnese-form").waitFor();
  await allNo(p);
  await p.getByTestId("anamnese-roacutan-sim").click();
  await p.getByTestId("anamnese-bloqueio").waitFor();
  if (!(await p.getByTestId("anamnese-whatsapp").count())) throw new Error("sem botão do WhatsApp");
  await p.getByTestId("anamnese-sensibilidade-baixa").click();
  await p.getByTestId("anamnese-aceite").check();
  await p.getByTestId("anamnese-assinatura").fill("Fernanda Anamnese Teste");
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.waitForTimeout(800);
  if (await p.getByTestId("booking-summary").count()) throw new Error("prosseguiu");
  await p.getByTestId("anamnese-bloqueio").screenshot({ path: `${SHOTS}/anamnese-bloqueio.png` });
  await p.close();
  return "bloqueado";
});

await step("A3", "Cliente que volta: a última ficha aparece preenchida para conferir", async () => {
  sql("delete from rate_limits");
  const p = await untilData(16);
  await p.getByTestId("anamnese-prefill").waitFor({ timeout: 10000 });
  const pressed = await p.getByTestId("anamnese-alergia-sim").getAttribute("aria-checked");
  const qual = await p.getByTestId("anamnese-alergia-qual").inputValue();
  if (pressed !== "true" || qual !== "cera de mel") throw new Error(`${pressed} ${qual}`);
  await p.close();
  return "respostas anteriores carregadas";
});

const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const ap = await admin.newPage();
await ap.goto(`${BASE}/admin/login`);
await ap.fill("#email", EMAIL);
await ap.fill("#password", PASSWORD);
await ap.getByRole("button", { name: "Entrar" }).click();
await ap.waitForURL(`${BASE}/admin`);
const apptId = sql(`select id from appointments where reference_code='${reference}'`);

await step("A4", "Painel: agendamento mostra a ficha com o alerta e abre a ficha completa (sem botão de baixar)", async () => {
  await ap.goto(`${BASE}/admin/agenda/${apptId}`);
  const t = await ap.getByTestId("anamnese-resumo").innerText();
  if (!t.includes("cera de mel")) throw new Error(t);
  await ap.getByTestId("abrir-anamnese").click();
  await ap.getByTestId("anamnese-completa").waitFor();
  if (await ap.getByText(/baixar|download/i).count()) throw new Error("tem botão de baixar");
  await ap.screenshot({ path: `${SHOTS}/anamnese-painel.png`, fullPage: true });
  return "ficha aberta no painel";
});

await step("A5", "Sinal recebido → e-mail de confirmação com a ficha em PDF anexada", async () => {
  await ap.goto(`${BASE}/admin/agenda/${apptId}`);
  ap.once("dialog", (d) => d.accept());
  await ap.getByTestId("btn-sinal-recebido").click();
  await ap.getByText(/Sinal registrado/).first().waitFor({ timeout: 15000 });
  const m = await mail(email, "Agendamento confirmado");
  const att = (m.Attachments ?? []).find((x) => x.FileName.endsWith(".pdf"));
  if (!att) throw new Error("sem PDF anexado");
  const pdf = await fetch(`${MAILPIT}/api/v1/message/${m.ID}/part/${att.PartID}`).then((x) => x.arrayBuffer());
  writeFileSync(`${SHOTS}/ficha-anamnese-exemplo.pdf`, Buffer.from(pdf));
  if (pdf.byteLength < 3000) throw new Error(`PDF pequeno demais: ${pdf.byteLength}`);
  return `${att.FileName} · ${Math.round(pdf.byteLength / 1024)} KB`;
});

await step("A6", "Sinal vencido: o agendamento é cancelado sozinho, o horário liberado e a cliente avisada", async () => {
  const client = sql(`select client_id from appointments where id='${apptId}'`);
  const prof = sql(`select id from professionals where business_id='${biz}' limit 1`);
  const venc = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${svc}', '${client}', date_trunc('day', now()) + interval '27 days 15 hours', date_trunc('day', now()) + interval '27 days 16 hours', 'AG-VEN${stamp}', 'Procedimento Vencido', 7000, 60, 'pending', 'online') returning id`);
  sql(`update appointments set deposit_due_at = now() - interval '1 hour' where id='${venc}'`);
  const pend = sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
    values ('${biz}', '${prof}', '${svc}', '${client}', date_trunc('day', now()) + interval '28 days 15 hours', date_trunc('day', now()) + interval '28 days 16 hours', 'AG-PEN${stamp}', 'Procedimento Pendente', 7000, 60, 'pending', 'online') returning id`);
  await new Promise((r) => setTimeout(r, 31000)); // a checagem roda no máximo a cada 30 s
  await ap.goto(`${BASE}/admin`);
  await ap.getByTestId("prazo-sinal").first().waitFor({ timeout: 10000 });
  const row = sql(`select status || '|' || cancelled_by || '|' || cancel_reason from appointments where id='${venc}'`);
  if (!row.startsWith("cancelled|studio|Sinal não pago no prazo")) throw new Error(row);
  const m = await mail(email, "foi liberado");
  if (!m.Text.includes("o horário foi liberado")) throw new Error(m.Text.slice(0, 200));
  const n = sql(`select count(*) from admin_notifications where business_id='${biz}' and title='Horário liberado: sinal não pago' and created_at > now() - interval '5 minutes'`);
  await ap.getByTestId("pending-deposits").screenshot({ path: `${SHOTS}/sinal-prazo-painel.png` });
  sql(`update appointments set status='cancelled' where id in ('${pend}')`);
  if (n === "0") throw new Error("sem aviso no painel");
  return `cancelado · e-mail "${m.Subject}" · aviso no painel`;
});

await browser.close();
sql(`update booking_settings set require_anamnese=${before === "t" ? "true" : "false"} where business_id='${biz}'`);
sql(`update appointments set status='cancelled' where reference_code='${reference}'`);
const ok = results.filter(Boolean).length;
console.log(`\nAnamnese e sinal vencido: ${ok}/${results.length} aprovados.`);
process.exit(ok === results.length ? 0 : 1);

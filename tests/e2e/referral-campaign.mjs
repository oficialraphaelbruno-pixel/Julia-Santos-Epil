/** Campanha de indicação por e-mail (ambiente LOCAL, e-mails no Mailpit). */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const MAILPIT = "http://127.0.0.1:54324";
if (!/localhost|127\.0\.0\.1/.test(BASE)) process.exit(1);
const sql = (q) => execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
  console.log(`✅ ${msg}`);
};
const mail = async (to) => {
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((x) => x.json());
    if (r.messages?.length) return fetch(`${MAILPIT}/api/v1/message/${r.messages[0].ID}`).then((x) => x.json());
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`sem e-mail para ${to}`);
};

const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const stamp = Date.now().toString().slice(-6);
const email = `indica${stamp}@exemplo.com.br`;
sql(`update referral_programs set enabled=true where business_id='${biz}'`);
// Só a cliente do teste fica na lista, para o envio não depender de dados antigos.
sql(`update clients set marketing_consent=false where business_id='${biz}'`);
const client = sql(`insert into clients (business_id, full_name, phone, email, marketing_consent, marketing_consent_at, source) values ('${biz}', 'Paula Indica', '553195${stamp}33', '${email}', true, now(), 'admin') returning id`).split("\n")[0];
sql(`insert into appointments (business_id, professional_id, service_id, client_id, starts_at, ends_at, reference_code, service_name, price_cents, duration_minutes, status, source)
  select '${biz}', (select id from professionals where business_id='${biz}' limit 1), s.id, '${client}', now() - interval '${Number(stamp) % 300 + 100} days', now() - interval '${Number(stamp) % 300 + 100} days' + interval '20 minutes', 'AG-IN${stamp}', 'X', 5000, 20, 'completed', 'admin' from services s where s.business_id='${biz}' limit 1`);

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await p.goto(`${BASE}/admin/login`);
  await p.fill("#email", "julia.teste@exemplo.com.br");
  await p.fill("#password", "TesteLocal2026");
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(`${BASE}/admin`);
  await p.goto(`${BASE}/admin/indicacoes`);
  await p.getByTestId("referral-test").click();
  await p.getByText("Teste enviado para").first().waitFor();
  check((await mail("julia.teste@exemplo.com.br")) !== null, "teste enviado só para quem clicou");
  check((await p.getByTestId("referral-send").innerText()).includes("1 cliente"), "uma cliente na lista");
  p.once("dialog", (d) => d.accept());
  await p.getByTestId("referral-send").click();
  await p.getByText("1 e-mail(s) enviado(s).").first().waitFor();
  const m = await mail(email);
  check(/\/indicacao\/[a-z0-9]+/.test(m.HTML) && m.HTML.includes("indicacao-banner.jpg"), "e-mail com link pessoal e arte");
  await p.reload();
  check(await p.getByTestId("referral-send").isDisabled(), "não repete no mesmo mês");
  const out = m.HTML.match(/\/novidades\/sair\/[^"]+/)[0];
  await p.goto(`${BASE}${out}`);
  await p.getByTestId("optout-button").click();
  await p.getByTestId("optout-done").waitFor();
  check(sql(`select marketing_consent from clients where id='${client}'`) === "f", "descadastro funciona");
} finally {
  await browser.close();
}

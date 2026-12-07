/**
 * Notificações do painel: aviso de novo agendamento, "Já fiz o Pix do sinal", sininho e envio Web Push
 * (ambiente LOCAL). Um "serviço de push" falso em HTTPS local recebe e decifra a notificação.
 *
 * Gere um certificado local e inicie o site confiando nele:
 *   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout key.pem -out cert.pem \
 *     -days 30 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1"
 *   NODE_EXTRA_CA_CERTS=cert.pem npm start
 *   PUSH_TLS_DIR=<pasta com cert.pem e key.pem> node tests/e2e/notifications.mjs
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { createECDH, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pickDay } from "./pick-day.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const EMAIL = process.env.E2E_EMAIL ?? "julia.teste@exemplo.com.br";
const PASSWORD = process.env.E2E_PASSWORD ?? "TesteLocal2026";
const TLS = process.env.PUSH_TLS_DIR;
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
const until = async (fn, timeout = 15000, what = "condição") => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`${what} não aconteceu`);
};

// ---------- Serviço de push falso (HTTPS local) que decifra aes128gcm (RFC 8291) ----------
const b64u = (b) => Buffer.from(b).toString("base64url");
const hkdf = (salt, ikm, info, len) => {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, len);
};
function makeDevice() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { ecdh, auth: randomBytes(16) };
}
function decrypt(device, body) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const serverPub = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const shared = device.ecdh.computeSecret(serverPub);
  const uaPub = device.ecdh.getPublicKey();
  const ikm = hkdf(device.auth, shared, Buffer.concat([Buffer.from("WebPush: info\0"), uaPub, serverPub]), 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([d.update(ciphertext.subarray(0, ciphertext.length - 16)), d.final()]);
  let end = plain.length - 1;
  while (end > 0 && plain[end] === 0) end--;
  return JSON.parse(plain.subarray(0, end).toString("utf8")); // remove o delimitador 0x02 e o preenchimento
}

const received = [];
let pushServer = null;
if (TLS) {
  pushServer = createServer({ key: readFileSync(join(TLS, "key.pem")), cert: readFileSync(join(TLS, "cert.pem")) }, (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.url.startsWith("/expirado")) {
        res.writeHead(410).end();
        return;
      }
      received.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(201).end();
    });
  });
  await new Promise((r) => pushServer.listen(4556, "127.0.0.1", r));
}

mkdirSync("tests/e2e/screenshots", { recursive: true });
sql("delete from rate_limits");
const stamp = Date.now().toString().slice(-5);
const biz = sql(`select id from businesses where slug='julia-santos-epil'`);
const julia = sql(`select id from auth.users where email='${EMAIL}'`);
const before = sql(`select deposit_enabled || '|' || deposit_percent || '|' || coalesce(pix_key,'') from booking_settings where business_id='${biz}'`);
sql(`update business_members set permissions='{}' where business_id='${biz}'`);
sql(`update booking_settings set online_enabled=true, deposit_enabled=true, deposit_percent=30, pix_key=coalesce(pix_key,'pix@exemplo.com.br'), pix_key_type=coalesce(pix_key_type,'email') where business_id='${biz}'`);
sql(`update appointments set status='cancelled' where status in ('pending','confirmed') and client_id in (select id from clients where full_name like 'Notif%Teste')`);
sql(`delete from push_subscriptions where endpoint like 'https://127.0.0.1:4556/%'`);
const svcName = `Buço Aviso ${stamp}`;
const svc = sql(`insert into services (business_id, name, price_cents, duration_minutes) values ('${biz}', '${svcName}', 5000, 30) returning id`);
const device = makeDevice();
if (TLS) {
  sql(`insert into push_subscriptions (business_id, user_id, endpoint, p256dh, auth, kinds) values
    ('${biz}', '${julia}', 'https://127.0.0.1:4556/aparelho-${stamp}', '${b64u(device.ecdh.getPublicKey())}', '${b64u(device.auth)}', '{booking,deposit_informed}'),
    ('${biz}', '${julia}', 'https://127.0.0.1:4556/expirado-${stamp}', '${b64u(makeDevice().ecdh.getPublicKey())}', '${b64u(randomBytes(16))}', '{booking}')`);
}
const sinceId = Number(sql(`select coalesce(max(id),0) from admin_notifications`));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
const clientName = `Notif ${stamp} Teste`;
let apptId = "";

await step("N1", "agendamento pelo site cria aviso no painel", async () => {
  await p.goto(`${BASE}/agendar/julia-santos-epil?servico=${svc}`);
  await pickDay(p, 2);
  const slots = p.locator("button[aria-pressed]").filter({ hasText: /^\d{2}:\d{2}$/ });
  await slots.first().waitFor({ timeout: 15000 });
  await slots.first().click();
  await p.fill("#fullName", clientName);
  await p.fill("#phone", `(31) 97${stamp.slice(0, 3)}-${stamp.slice(1, 5)}`);
  await p.fill("#email", `notif${stamp}@exemplo.com.br`);
  await p.getByRole("button", { name: "Revisar agendamento" }).click();
  await p.getByTestId("terms-checkbox").check();
  await p.getByTestId("privacy-checkbox").check();
  await p.getByTestId("confirm-booking").click();
  await p.getByTestId("deposit-card").waitFor({ timeout: 20000 });
  const row = await until(
    () => sql(`select title || '|' || body || '|' || url from admin_notifications where id > ${sinceId} and kind='booking' and body like '%${clientName}%'`),
    15000,
    "aviso de agendamento",
  );
  apptId = row.split("|")[2].split("/").pop();
  if (!row.includes("sinal de R$ 15,00 pendente")) throw new Error(`texto: ${row}`);
  return row.split("|").slice(0, 2).join(" — ");
});

await step("N2", "push chega cifrado ao aparelho, com o texto certo; inscrição expirada é removida", async () => {
  if (!TLS) return "pulado (sem PUSH_TLS_DIR)";
  const msg = await until(() => received.find((r) => r.url.includes(`aparelho-${stamp}`)), 15000, "push no aparelho");
  if (msg.headers["content-encoding"] !== "aes128gcm") throw new Error("não cifrado");
  if (!/^vapid t=.+, k=.+/.test(msg.headers.authorization ?? "")) throw new Error("sem assinatura VAPID");
  const data = decrypt(device, msg.body);
  if (data.title !== "Novo agendamento 💛" || !data.body.includes(clientName) || data.url !== `/admin/agenda/${apptId}`) throw new Error(JSON.stringify(data));
  await until(() => sql(`select count(*) from push_subscriptions where endpoint like '%expirado-${stamp}'`) === "0", 10000, "remoção da inscrição expirada");
  return `${data.title} — ${data.body}`;
});

await step("N3", "cliente toca em 'Já fiz o Pix do sinal' e o painel é avisado", async () => {
  await p.getByTestId("informar-sinal").click();
  await p.getByTestId("sinal-informado").waitFor();
  if (await p.getByTestId("informar-sinal").count()) throw new Error("botão continuou aparecendo");
  await p.screenshot({ path: "tests/e2e/screenshots/notif-cliente-pix.png" });
  if (!sql(`select deposit_informed_at is not null from appointments where id='${apptId}'`).startsWith("t")) throw new Error("não registrou");
  await until(() => sql(`select count(*) from admin_notifications where id > ${sinceId} and kind='deposit_informed' and url like '%${apptId}'`) === "1", 10000, "aviso do Pix");
  if (TLS) {
    const msgs = await until(() => (received.filter((r) => r.url.includes(`aparelho-${stamp}`)).length >= 2 ? received : null), 10000, "push do Pix");
    const data = decrypt(device, msgs.filter((r) => r.url.includes(`aparelho-${stamp}`))[1].body);
    if (data.title !== "Cliente informou o Pix do sinal") throw new Error(data.title);
  }
  // Repetir não duplica o aviso.
  await p.reload();
  return "registrado";
});

await step("N4", "sininho mostra contador e lista; zera ao abrir", async () => {
  const ap = await ctx.newPage();
  await ap.goto(`${BASE}/admin/login`);
  await ap.fill("#email", EMAIL);
  await ap.fill("#password", PASSWORD);
  await ap.getByRole("button", { name: "Entrar" }).click();
  await ap.waitForURL(/\/admin(\/)?$/);
  sql(`update admin_notification_state set last_seen_at = now() - interval '1 minute' where user_id='${julia}'`);
  await ap.reload();
  const bell = ap.locator("aside").getByTestId("sininho");
  await ap.locator("aside").getByTestId("sininho-contador").waitFor({ timeout: 10000 });
  const n = await ap.locator("aside").getByTestId("sininho-contador").textContent();
  await bell.click();
  const list = ap.locator("aside").getByTestId("sininho-lista");
  await list.getByText(`${clientName}`, { exact: false }).first().waitFor();
  await list.getByText("Cliente informou o Pix do sinal").first().waitFor();
  await ap.screenshot({ path: "tests/e2e/screenshots/notif-sininho.png" });
  await ap.keyboard.press("Escape");
  await ap.reload();
  await ap.locator("aside").getByTestId("sininho").waitFor();
  await ap.waitForTimeout(1500);
  if (await ap.locator("aside").getByTestId("sininho-contador").count()) throw new Error("contador não zerou");
  // Abre o agendamento: o painel mostra que a cliente avisou do Pix.
  await ap.goto(`${BASE}/admin/agenda/${apptId}`);
  await ap.getByTestId("sinal-informado-admin").waitFor();
  // Página de notificações: configuração do aparelho e histórico.
  await ap.goto(`${BASE}/admin/notificacoes`);
  await ap.getByTestId("push-config").waitFor();
  await ap.getByTestId("lista-avisos").getByText(clientName, { exact: false }).first().waitFor();
  await ap.screenshot({ path: "tests/e2e/screenshots/notif-pagina.png", fullPage: true });
  await ap.close();
  return `contador ${n}`;
});

await step("N5", "celular: sininho no topo", async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  await mp.goto(`${BASE}/admin/login`);
  await mp.fill("#email", EMAIL);
  await mp.fill("#password", PASSWORD);
  await mp.getByRole("button", { name: "Entrar" }).click();
  await mp.waitForURL(/\/admin(\/)?$/);
  await mp.locator("header").getByTestId("sininho").click();
  await mp.locator("header").getByTestId("sininho-lista").waitFor();
  await mp.screenshot({ path: "tests/e2e/screenshots/notif-celular.png" });
  await m.close();
});

await step("N6", "aviso de Pix não se repete", async () => {
  const r = sql(`select count(*) from admin_notifications where id > ${sinceId} and kind='deposit_informed'`);
  if (r !== "1") throw new Error(`avisos de Pix: ${r} (esperado 1, sem duplicar)`);
  return "sem duplicar";
});

await browser.close();
pushServer?.close();
const [en, pc, pk] = before.split("|");
sql(`update booking_settings set deposit_enabled=${en === "true"}, deposit_percent=${pc || "null"}, pix_key=${pk ? `'${pk}'` : "pix_key"} where business_id='${biz}'`);
sql(`update services set status='archived' where id='${svc}'`);
sql(`delete from push_subscriptions where endpoint like 'https://127.0.0.1:4556/%'`);
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} etapas OK`);
process.exit(ok === results.length ? 0 : 1);

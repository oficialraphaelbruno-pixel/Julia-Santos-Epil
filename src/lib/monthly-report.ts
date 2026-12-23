import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";
import { emailConfig, sendEmail } from "@/lib/email";
import { formatMoney, localToUtcIso } from "@/lib/format";

/** Mês "AAAA-MM" anterior a uma data-chave "AAAA-MM-DD". */
export function previousMonth(dayKey: string) {
  const [y, m] = dayKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} de ${y}`;
}

export interface MonthlyReport {
  month: string;
  label: string;
  businessName: string;
  finance: { received: number; refunds: number; fees: number; net: number; expenses: number; result: number };
  appointments: { completed: number; cancelled: number; noShow: number; online: number; ticket: number };
  clients: { attended: number; firstTime: number; returning: number; newSignups: number };
  topServices: { name: string; count: number }[];
  discounts: {
    couponUses: number;
    couponDiscount: number;
    couponsAvailable: { code: string; label: string; uses: number }[];
    referralDiscount: number;
    loyaltyGifts: number;
    loyaltyDiscount: number;
    loyaltyEarned: number;
  };
  giveaways: { title: string; status: string; participants: number }[];
  insights: { views: number; visits: number; bookingClicks: number; whatsappClicks: number; instagramClicks: number; onlineBookings: number; topSources: string[] };
  extras: { label: string; value: string }[];
  /** Cada receita e despesa do mês, com o que ela é (para a contabilidade). */
  incomes: { date: string; label: string; method: string; amount: number; refund: boolean }[];
  expenseItems: { date: string; label: string; amount: number }[];
}

const METHOD_LABEL: Record<string, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  outros: "Outros",
};
function shortDate(iso: string, tz: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(new Date(iso));
}

function couponLabel(type: string, value: number) {
  return type === "percent" ? `${value}%` : formatMoney(value);
}

/** Números do mês (fuso da empresa), lidos com a chave secreta. */
export async function buildMonthlyReport(businessId: string, month: string): Promise<MonthlyReport | null> {
  const db = createServiceClient();
  const { data: biz } = await db.from("businesses").select("name, timezone").eq("id", businessId).maybeSingle();
  if (!biz) return null;
  const tz = biz.timezone as string;
  const from = localToUtcIso(`${month}-01`, "00:00", tz);
  const to = localToUtcIso(`${nextMonth(month)}-01`, "00:00", tz);
  const monthStart = `${month}-01`;
  const monthEnd = `${nextMonth(month)}-01`;

  const [payments, expenses, appts, events, coupons, giveaways, loyaltyEarned, newClients] = await Promise.all([
    db
      .from("payments")
      .select("kind, method, amount_cents, fee_cents, paid_at, description, notes, appointment:appointments(service_name, reference_code, client:clients(full_name))")
      .eq("business_id", businessId)
      .gte("paid_at", from)
      .lt("paid_at", to)
      .order("paid_at"),
    db.from("expenses").select("amount_cents, description, category, supplier, paid_at").eq("business_id", businessId).gte("paid_at", monthStart).lt("paid_at", monthEnd).order("paid_at"),
    db
      .from("appointments")
      .select("id, client_id, status, source, created_at, starts_at, service_name, price_cents, coupon_id, discount_cents, referral_discount_cents, loyalty_discount_cents")
      .eq("business_id", businessId)
      .or(`and(starts_at.gte.${from},starts_at.lt.${to}),and(created_at.gte.${from},created_at.lt.${to})`),
    db.from("site_events").select("kind, visitor_hash, source").eq("business_id", businessId).gte("created_at", from).lt("created_at", to).limit(100000),
    db.from("coupons").select("id, code, discount_type, discount_value, active, valid_from, valid_until, created_at").eq("business_id", businessId),
    db.from("giveaways").select("id, title, draw_at, drawn_at, created_at").eq("business_id", businessId),
    db.from("loyalty_rewards").select("id", { count: "exact", head: true }).eq("business_id", businessId).gte("earned_at", from).lt("earned_at", to),
    db.from("clients").select("id", { count: "exact", head: true }).eq("business_id", businessId).gte("created_at", from).lt("created_at", to),
  ]);

  // Financeiro
  let received = 0;
  let refunds = 0;
  let fees = 0;
  for (const p of (payments.data ?? []) as { kind: string; amount_cents: number; fee_cents: number | null }[]) {
    if (p.kind === "estorno") refunds += p.amount_cents;
    else {
      received += p.amount_cents;
      fees += p.fee_cents ?? 0;
    }
  }
  const expenseRows = (expenses.data ?? []) as { amount_cents: number; description: string; category: string; supplier: string | null; paid_at: string }[];
  const expensesPaid = expenseRows.reduce((t, e) => t + e.amount_cents, 0);
  type P = {
    kind: string; method: string; amount_cents: number; paid_at: string; description: string | null; notes: string | null;
    appointment: { service_name: string; reference_code: string; client: { full_name: string } | null } | null;
  };
  const incomes = ((payments.data ?? []) as unknown as P[]).map((p) => {
    const what = p.appointment
      ? `${p.appointment.service_name} — ${p.appointment.client?.full_name ?? "cliente"}${p.notes ? ` (${p.notes})` : ""}`
      : (p.description?.trim() || p.notes?.trim() || "Receita avulsa (sem descrição)");
    return { date: shortDate(p.paid_at, tz), label: what, method: METHOD_LABEL[p.method] ?? p.method, amount: p.amount_cents, refund: p.kind === "estorno" };
  });
  const expenseItems = expenseRows.map((e) => ({
    date: e.paid_at.split("-").reverse().slice(0, 2).join("/"),
    label: `${e.description}${e.category && e.category !== "Outros" && e.category !== e.description ? ` · ${e.category}` : ""}${e.supplier ? ` · ${e.supplier}` : ""}`,
    amount: e.amount_cents,
  }));
  const net = received - refunds - fees;

  // Agenda (atendimentos do mês = início dentro do mês)
  type A = {
    id: string; client_id: string; status: string; source: string; created_at: string; starts_at: string; service_name: string; price_cents: number;
    coupon_id: string | null; discount_cents: number; referral_discount_cents: number; loyalty_discount_cents: number;
  };
  const all = (appts.data ?? []) as A[];
  const inMonth = all.filter((a) => a.starts_at >= from && a.starts_at < to);
  const completed = inMonth.filter((a) => a.status === "completed");
  const online = all.filter((a) => a.source === "online" && a.created_at >= from && a.created_at < to).length;
  const ticket = completed.length ? Math.round(completed.reduce((t, a) => t + a.price_cents, 0) / completed.length) : 0;

  // Clientes: atendidas no mês, primeira vez x voltaram
  const attendedIds = [...new Set(completed.map((a) => a.client_id))];
  let firstTime = 0;
  if (attendedIds.length) {
    const { data: before } = await db
      .from("appointments")
      .select("client_id")
      .eq("business_id", businessId)
      .eq("status", "completed")
      .lt("starts_at", from)
      .in("client_id", attendedIds);
    const old = new Set(((before ?? []) as { client_id: string }[]).map((b) => b.client_id));
    firstTime = attendedIds.filter((id) => !old.has(id)).length;
  }

  // Mais vendidos (procedimentos dos atendimentos concluídos)
  const counts = new Map<string, number>();
  for (const a of completed) for (const n of a.service_name.split(" + ")) counts.set(n.trim(), (counts.get(n.trim()) ?? 0) + 1);
  const topServices = [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([name, count]) => ({ name, count }));

  // Descontos
  const valid = inMonth.filter((a) => !["cancelled", "no_show"].includes(a.status));
  const withCoupon = valid.filter((a) => a.coupon_id);
  const couponUseById = new Map<string, number>();
  for (const a of withCoupon) couponUseById.set(a.coupon_id!, (couponUseById.get(a.coupon_id!) ?? 0) + 1);
  const couponsAvailable = ((coupons.data ?? []) as { id: string; code: string; discount_type: string; discount_value: number; active: boolean; valid_from: string | null; valid_until: string | null; created_at: string }[])
    .filter((c) => (c.active || couponUseById.has(c.id)) && (!c.valid_from || c.valid_from < monthEnd) && (!c.valid_until || c.valid_until >= monthStart) && c.created_at < to)
    .map((c) => ({ code: c.code, label: couponLabel(c.discount_type, c.discount_value), uses: couponUseById.get(c.id) ?? 0 }))
    .sort((x, y) => y.uses - x.uses);

  // Sorteios do mês
  const gws = ((giveaways.data ?? []) as { id: string; title: string; draw_at: string | null; drawn_at: string | null; created_at: string }[]).filter((g) => {
    const dates = [g.created_at, g.draw_at, g.drawn_at].filter(Boolean) as string[];
    return dates.some((d) => d >= from && d < to);
  });
  const giveawayRows: MonthlyReport["giveaways"] = [];
  for (const g of gws) {
    const { count } = await db.from("giveaway_participants").select("id", { count: "exact", head: true }).eq("giveaway_id", g.id);
    giveawayRows.push({ title: g.title, status: g.drawn_at ? "sorteado" : "em andamento", participants: count ?? 0 });
  }

  // Insights do site
  const ev = (events.data ?? []) as { kind: string; visitor_hash: string; source: string }[];
  const pv = ev.filter((e) => e.kind === "pageview");
  const bySource = new Map<string, Set<string>>();
  for (const e of pv) {
    if (!bySource.has(e.source)) bySource.set(e.source, new Set());
    bySource.get(e.source)!.add(e.visitor_hash);
  }

  return {
    month,
    label: monthLabel(month),
    businessName: biz.name as string,
    finance: { received, refunds, fees, net, expenses: expensesPaid, result: net - expensesPaid },
    appointments: {
      completed: completed.length,
      cancelled: inMonth.filter((a) => a.status === "cancelled").length,
      noShow: inMonth.filter((a) => a.status === "no_show").length,
      online,
      ticket,
    },
    clients: { attended: attendedIds.length, firstTime, returning: attendedIds.length - firstTime, newSignups: newClients.count ?? 0 },
    topServices,
    discounts: {
      couponUses: withCoupon.length,
      couponDiscount: withCoupon.reduce((t, a) => t + (a.discount_cents ?? 0), 0),
      couponsAvailable,
      referralDiscount: valid.reduce((t, a) => t + (a.referral_discount_cents ?? 0), 0),
      loyaltyGifts: valid.filter((a) => (a.loyalty_discount_cents ?? 0) > 0).length,
      loyaltyDiscount: valid.reduce((t, a) => t + (a.loyalty_discount_cents ?? 0), 0),
      loyaltyEarned: loyaltyEarned.count ?? 0,
    },
    giveaways: giveawayRows,
    insights: {
      views: pv.length,
      visits: new Set(pv.map((e) => e.visitor_hash)).size,
      bookingClicks: ev.filter((e) => e.kind === "booking_click").length,
      whatsappClicks: ev.filter((e) => e.kind === "whatsapp_click").length,
      instagramClicks: ev.filter((e) => e.kind === "instagram_click").length,
      onlineBookings: online,
      topSources: [...bySource.entries()]
        .sort((x, y) => y[1].size - x[1].size)
        .slice(0, 4)
        .map(([s, set]) => `${s} (${set.size})`),
    },
    extras: await reportExtras(businessId, from, to),
    incomes,
    expenseItems,
  };
}

/** Itens extras do resumo (lista de espera e vale-presente). */
async function reportExtras(businessId: string, from: string, to: string): Promise<{ label: string; value: string }[]> {
  const db = createServiceClient();
  const out: { label: string; value: string }[] = [];
  const { data: wl } = await db.from("waitlist_entries").select("status").eq("business_id", businessId).gte("created_at", from).lt("created_at", to);
  const w = (wl ?? []) as { status: string }[];
  out.push({ label: "Pedidos na lista de espera", value: `${w.length} (${w.filter((x) => x.status === "booked").length} agendaram)` });
  const { data: gifts } = await db.from("gift_cards").select("amount_cents, refund_cents").eq("business_id", businessId).gte("paid_at", from).lt("paid_at", to);
  const g = ((gifts ?? []) as { amount_cents: number; refund_cents: number | null }[]).map((x) => ({ amount_cents: x.amount_cents - (x.refund_cents ?? 0) }));
  const { data: used } = await db.from("gift_card_redemptions").select("amount_cents").eq("business_id", businessId).is("reversed_at", null).gte("created_at", from).lt("created_at", to);
  const u = (used ?? []) as { amount_cents: number }[];
  out.push({ label: "Vales-presente vendidos", value: `${g.length} (${(g.reduce((t, x) => t + x.amount_cents, 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })})` });
  if (u.length) out.push({ label: "Vales-presente usados", value: `${u.length} (${(u.reduce((t, x) => t + x.amount_cents, 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })})` });
  return out;
}

const GOLD = "#92702e";
function row(label: string, value: string, strong = false) {
  return `<tr><td style="padding:7px 0;color:#6b6157;font-size:14px;border-bottom:1px solid #f1e8d8">${label}</td><td style="padding:7px 0;text-align:right;font-size:14px;border-bottom:1px solid #f1e8d8;color:#2b2620;${strong ? "font-weight:700" : ""}">${value}</td></tr>`;
}
function section(title: string, body: string) {
  return `<tr><td style="padding:22px 28px 4px"><p style="margin:0 0 8px;font-family:Georgia,serif;font-size:19px;color:${GOLD}">${title}</p><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${body}</table></td></tr>`;
}
function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** HTML do e-mail do resumo (tabelas simples, fundo branco, dourado do studio). */
export function renderMonthlyReport(r: MonthlyReport) {
  const n = (v: number) => v.toLocaleString("pt-BR");
  const f = r.finance;
  const d = r.discounts;
  const i = r.insights;
  const kpi = (label: string, value: string) =>
    `<td style="width:33%;padding:6px"><div style="background:#fbf7f0;border:1px solid #eadfc8;border-radius:14px;padding:14px 10px;text-align:center"><div style="font-size:12px;color:#7a6f62">${label}</div><div style="font-family:Georgia,serif;font-size:21px;color:#2b2620;margin-top:4px">${value}</div></div></td>`;
  const body = [
    section(
      "💰 Financeiro",
      [
        row("Recebido no mês", formatMoney(f.received)),
        f.refunds ? row("Estornos", `− ${formatMoney(f.refunds)}`) : "",
        f.fees ? row("Taxas de cartão", `− ${formatMoney(f.fees)}`) : "",
        row("Líquido", formatMoney(f.net), true),
        row("Despesas pagas", `− ${formatMoney(f.expenses)}`),
        row("Resultado do mês", formatMoney(f.result), true),
        row("Ticket médio por atendimento", formatMoney(r.appointments.ticket)),
      ].join(""),
    ),
    section(
      "🧾 Receitas do mês (detalhe)",
      r.incomes.length
        ? r.incomes.map((x) => row(`${x.date} · ${x.refund ? "Estorno · " : ""}${x.method} — ${esc(x.label)}`, `${x.refund ? "− " : ""}${formatMoney(x.amount)}`)).join("")
        : row("Nenhuma receita registrada no mês", "—"),
    ),
    section(
      "📤 Despesas do mês (detalhe)",
      r.expenseItems.length ? r.expenseItems.map((x) => row(`${x.date} · ${esc(x.label)}`, `− ${formatMoney(x.amount)}`)).join("") : row("Nenhuma despesa paga no mês", "—"),
    ),
    section(
      "📅 Atendimentos",
      [
        row("Concluídos", n(r.appointments.completed), true),
        row("Agendados pelo site", n(r.appointments.online)),
        row("Cancelados", n(r.appointments.cancelled)),
        row("Faltas", n(r.appointments.noShow)),
      ].join(""),
    ),
    section(
      "👩 Clientes",
      [
        row("Clientes atendidas", n(r.clients.attended), true),
        row("Primeira vez no studio", n(r.clients.firstTime)),
        row("Voltaram (já eram clientes)", n(r.clients.returning)),
        row("Novos cadastros", n(r.clients.newSignups)),
      ].join(""),
    ),
    section(
      "🏆 O que mais vendeu",
      r.topServices.length ? r.topServices.map((s, k) => row(`${k + 1}. ${esc(s.name)}`, `${s.count}x`)).join("") : row("Nenhum atendimento concluído no mês", "—"),
    ),
    section(
      "🎟️ Cupons e descontos",
      [
        row("Agendamentos com cupom", n(d.couponUses)),
        row("Total em descontos de cupom", formatMoney(d.couponDiscount)),
        ...(d.couponsAvailable.length
          ? d.couponsAvailable.map((c) => row(`Cupom ${esc(c.code)} (${c.label})`, `${c.uses} uso${c.uses === 1 ? "" : "s"}`))
          : [row("Cupons disponíveis no mês", "nenhum")]),
        row("Descontos de indicação", formatMoney(d.referralDiscount)),
        row("Presentes de fidelidade usados", `${n(d.loyaltyGifts)} (${formatMoney(d.loyaltyDiscount)})`),
        row("Cartões fidelidade completados", n(d.loyaltyEarned)),
      ].join(""),
    ),
    section(
      "🎉 Ações do mês",
      r.giveaways.length
        ? r.giveaways.map((g) => row(`Sorteio: ${esc(g.title)}`, `${g.status} · ${g.participants} participante${g.participants === 1 ? "" : "s"}`)).join("")
        : row("Sorteios", "Nenhum sorteio no mês"),
    ),
    section(
      "📈 Site (Insights)",
      [
        row("Visualizações de página", n(i.views)),
        row("Visitas (pessoas)", n(i.visits)),
        row("Cliques em Agendar", n(i.bookingClicks)),
        row("Agendamentos pelo site", n(i.onlineBookings), true),
        row("Cliques no WhatsApp", n(i.whatsappClicks)),
        row("Cliques no Instagram", n(i.instagramClicks)),
        ...(i.topSources.length ? [row("De onde vieram", esc(i.topSources.join(" · ")))] : []),
      ].join(""),
    ),
    ...(r.extras.length ? [section("✨ Outros", r.extras.map((e) => row(esc(e.label), esc(e.value))).join(""))] : []),
  ].join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:#f6efe3;font-family:Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f6efe3;padding:24px 10px"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);border-radius:22px;overflow:hidden">
<tr><td style="padding:30px 28px 10px;text-align:center">
<p style="margin:0;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:${GOLD}">Resumo do mês</p>
<p style="margin:8px 0 0;font-family:Georgia,serif;font-size:28px;color:#2b2620">${esc(r.businessName)}</p>
<p style="margin:4px 0 0;font-size:15px;color:#7a6f62">${r.label.charAt(0).toUpperCase() + r.label.slice(1)}</p>
</td></tr>
<tr><td style="padding:12px 22px 0"><table width="100%" cellpadding="0" cellspacing="0"><tr>
${kpi("Faturamento", formatMoney(f.received))}${kpi("Atendimentos", n(r.appointments.completed))}${kpi("Ticket médio", formatMoney(r.appointments.ticket))}
</tr></table></td></tr>
${body}
<tr><td style="padding:26px 28px 30px;text-align:center">
<a href="${SITE_URL}/admin" target="_blank" rel="noopener" style="display:inline-block;background:${GOLD};color:#ffffff;text-decoration:none;border-radius:999px;padding:12px 26px;font-size:15px">Abrir o painel</a>
<p style="margin:16px 0 0;font-size:12px;color:#9a8f82">Resumo automático enviado todo dia 1º. Os valores vêm dos registros do painel (agenda, financeiro e insights).</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function monthlyReportText(r: MonthlyReport) {
  const f = r.finance;
  return [
    `Resumo de ${r.label} — ${r.businessName}`,
    `Faturamento: ${formatMoney(f.received)} · Líquido: ${formatMoney(f.net)} · Resultado: ${formatMoney(f.result)}`,
    `Atendimentos concluídos: ${r.appointments.completed} · Ticket médio: ${formatMoney(r.appointments.ticket)}`,
    `Clientes atendidas: ${r.clients.attended} (primeira vez: ${r.clients.firstTime}, voltaram: ${r.clients.returning})`,
    `Mais vendidos: ${r.topServices.map((s) => `${s.name} (${s.count})`).join(", ") || "—"}`,
    `Cupons: ${r.discounts.couponUses} uso(s), ${formatMoney(r.discounts.couponDiscount)} em descontos`,
    `Sorteios: ${r.giveaways.length ? r.giveaways.map((g) => g.title).join(", ") : "nenhum no mês"}`,
    `Site: ${r.insights.views} visualizações, ${r.insights.visits} visitas, ${r.insights.bookingClicks} cliques em Agendar, ${r.insights.whatsappClicks} no WhatsApp, ${r.insights.instagramClicks} no Instagram`,
    `Painel: ${SITE_URL}/admin`,
  ].join("\n");
}

/**
 * Envia o resumo de um mês para os e-mails cadastrados. Uma vez por mês por empresa
 * (a não ser que force=true, usado pelo botão "Enviar agora" do painel).
 */
export async function sendMonthlyReport(businessId: string, month: string, opts: { force?: boolean; onlyTo?: string[] } = {}) {
  const db = createServiceClient();
  const { data: biz } = await db.from("businesses").select("monthly_report_emails, name, email").eq("id", businessId).maybeSingle();
  const to = (opts.onlyTo ?? ((biz?.monthly_report_emails ?? []) as string[])).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (!biz || !to.length) return { ok: false as const, error: "Nenhum e-mail cadastrado para o resumo." };
  if (!emailConfig().configured) return { ok: false as const, error: "Envio de e-mail não configurado." };
  const dedupe = `resumo-mensal:${businessId}:${month}`;
  if (!opts.force) {
    const { count } = await db.from("message_logs").select("id", { count: "exact", head: true }).like("dedupe_key", `${dedupe}:%`).eq("status", "sent");
    if ((count ?? 0) > 0) return { ok: true as const, skipped: true, sent: 0 };
  }
  const report = await buildMonthlyReport(businessId, month);
  if (!report) return { ok: false as const, error: "Empresa não encontrada." };
  const html = renderMonthlyReport(report);
  let sent = 0;
  for (const email of to) {
    const r = await sendEmail({
      to: email,
      subject: `📊 Resumo de ${report.label} — ${report.businessName}`,
      html,
      text: monthlyReportText(report),
      fromName: report.businessName,
      replyTo: biz.email ?? undefined,
    });
    await db.from("message_logs").insert({
      business_id: businessId,
      channel: "email",
      template: "resumo_mensal",
      dedupe_key: r.ok && !opts.force ? `${dedupe}:${email.toLowerCase()}` : null,
      recipient: email,
      status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
      provider_message_id: r.ok ? r.id : null,
      error: r.ok ? null : (r.error?.slice(0, 500) ?? null),
    });
    if (r.ok) sent++;
  }
  return { ok: true as const, skipped: false, sent };
}

import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { addDaysKey, formatMoney, localToUtcIso, todayKey } from "@/lib/format";
import { openAIConfigured } from "@/lib/openai-text";

/**
 * Mel Analista: assistente do ADM Supremo dentro do painel. Responde perguntas
 * sobre o negócio consultando os dados por "ferramentas" SOMENTE DE LEITURA
 * (nada é criado, alterado ou apagado). A resposta é um relatório simples em português.
 */

export interface AnalystMessage {
  role: "user" | "assistant";
  content: string;
}

type Db = ReturnType<typeof createServiceClient>;
type Ctx = { db: Db; businessId: string; tz: string; today: string };

const METHOD: Record<string, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  outros: "Outros",
};
const STATUS: Record<string, string> = {
  pending: "pendente",
  confirmed: "confirmado",
  in_progress: "em atendimento",
  completed: "concluído",
  cancelled: "cancelado",
  no_show: "faltou",
};

const reais = (c: number) => formatMoney(c);
const isKey = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

function range(ctx: Ctx, args: Record<string, unknown>, defaultDays = 30) {
  const ate = isKey(args.ate) ? args.ate : ctx.today;
  const de = isKey(args.de) ? args.de : addDaysKey(ate, -defaultDays + 1);
  return { de, ate, from: localToUtcIso(de, "00:00", ctx.tz), to: localToUtcIso(addDaysKey(ate, 1), "00:00", ctx.tz) };
}

const localDate = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const localTime = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// ------------------------------------------------------------------ ferramentas
const TOOLS = [
  {
    name: "resumo_financeiro",
    description:
      "Resumo do financeiro num período: recebido por forma de pagamento (bruto, taxas de cartão, líquido), estornos, despesas pagas, atendimentos concluídos, faturamento previsto e valores a receber. Use para comparar com o extrato do banco.",
    parameters: { de: "data inicial AAAA-MM-DD (padrão: 30 dias atrás)", ate: "data final AAAA-MM-DD (padrão: hoje)" },
  },
  {
    name: "listar_pagamentos",
    description:
      "Lista os pagamentos registrados num período (data, forma, valor, taxa, líquido, cliente, procedimento, observação). Use para achar diferenças entre o banco e o painel. Pode filtrar por forma: pix, dinheiro, cartao_credito, cartao_debito, outros.",
    parameters: { de: "AAAA-MM-DD", ate: "AAAA-MM-DD", forma: "opcional" },
  },
  {
    name: "atendimentos_sem_pagamento",
    description: "Atendimentos concluídos no período cujo pagamento não foi registrado por completo (valor do atendimento x valor pago).",
    parameters: { de: "AAAA-MM-DD", ate: "AAAA-MM-DD" },
  },
  {
    name: "aniversariantes",
    description: "Clientes que fazem aniversário num mês (1 a 12). Para 'próximo mês', use o mês seguinte ao atual.",
    parameters: { mes: "número do mês, 1 a 12" },
  },
  {
    name: "agendamentos",
    description: "Lista agendamentos num período, com cliente, procedimento, valor e situação. Pode filtrar por situação: pending, confirmed, completed, cancelled, no_show.",
    parameters: { de: "AAAA-MM-DD", ate: "AAAA-MM-DD", situacao: "opcional" },
  },
  {
    name: "buscar_cliente",
    description: "Procura clientes pelo nome (ou parte do nome) e traz contato, aniversário, atendimentos, total gasto, última visita e próximo horário.",
    parameters: { nome: "nome ou parte do nome" },
  },
  {
    name: "servicos_mais_vendidos",
    description: "Ranking de procedimentos por quantidade e valor num período (atendimentos não cancelados).",
    parameters: { de: "AAAA-MM-DD", ate: "AAAA-MM-DD" },
  },
  {
    name: "pagamentos_duplicados",
    description:
      "Procura possíveis pagamentos lançados em duplicidade no período: o mesmo agendamento com mais de um registro de sinal, ou pagamentos que somam mais que o valor do atendimento. Use sempre que houver diferença entre o banco e o painel.",
    parameters: { de: "AAAA-MM-DD", ate: "AAAA-MM-DD" },
  },
  {
    name: "clientes_sumidas",
    description: "Clientes que não voltam há X dias (padrão 60) e não têm horário marcado. Útil para campanhas de retorno.",
    parameters: { dias: "número de dias (padrão 60)" },
  },
] as const;

async function runTool(ctx: Ctx, name: string, args: Record<string, unknown>): Promise<unknown> {
  const { db, businessId: biz, tz } = ctx;
  switch (name) {
    case "resumo_financeiro": {
      const r = range(ctx, args);
      const [{ data: pays }, { data: exps }, { data: appts }] = await Promise.all([
        db.from("payments").select("kind, method, amount_cents, fee_cents").eq("business_id", biz).gte("paid_at", r.from).lt("paid_at", r.to).limit(5000),
        db.from("expenses").select("amount_cents, paid_at, category").eq("business_id", biz).gte("paid_at", r.de).lte("paid_at", r.ate).limit(2000),
        db.from("appointments").select("status, price_cents").eq("business_id", biz).gte("starts_at", r.from).lt("starts_at", r.to).limit(5000),
      ]);
      const by: Record<string, { bruto: number; taxas: number; qtd: number }> = {};
      let estornos = 0;
      for (const p of pays ?? []) {
        if (p.kind === "estorno") {
          estornos += p.amount_cents;
          continue;
        }
        const k = METHOD[p.method] ?? p.method;
        by[k] ??= { bruto: 0, taxas: 0, qtd: 0 };
        by[k].bruto += p.amount_cents;
        by[k].taxas += p.fee_cents ?? 0;
        by[k].qtd += 1;
      }
      const bruto = Object.values(by).reduce((t, x) => t + x.bruto, 0);
      const taxas = Object.values(by).reduce((t, x) => t + x.taxas, 0);
      const despesas = (exps ?? []).reduce((t, e) => t + e.amount_cents, 0);
      const concl = (appts ?? []).filter((a) => a.status === "completed");
      const previsto = (appts ?? []).filter((a) => !["cancelled", "no_show"].includes(a.status)).reduce((t, a) => t + a.price_cents, 0);
      return {
        periodo: `${r.de} a ${r.ate}`,
        recebido_por_forma: Object.fromEntries(
          Object.entries(by).map(([k, x]) => [k, { pagamentos: x.qtd, bruto: reais(x.bruto), taxas: reais(x.taxas), liquido: reais(x.bruto - x.taxas) }]),
        ),
        total_bruto: reais(bruto),
        total_taxas_cartao: reais(taxas),
        estornos: reais(estornos),
        total_liquido_apos_taxas_e_estornos: reais(bruto - taxas - estornos),
        despesas_pagas: reais(despesas),
        resultado: reais(bruto - taxas - estornos - despesas),
        atendimentos_concluidos: concl.length,
        valor_dos_concluidos: reais(concl.reduce((t, a) => t + a.price_cents, 0)),
        faturamento_previsto_no_periodo: reais(previsto),
      };
    }
    case "listar_pagamentos": {
      const r = range(ctx, args);
      let q = db
        .from("payments")
        .select("kind, method, amount_cents, fee_cents, paid_at, notes, description, card_channel, installments, appointment:appointments(service_name, reference_code, client:clients(full_name))")
        .eq("business_id", biz)
        .gte("paid_at", r.from)
        .lt("paid_at", r.to)
        .order("paid_at")
        .limit(300);
      if (typeof args.forma === "string" && METHOD[args.forma]) q = q.eq("method", args.forma);
      const { data } = await q;
      return {
        periodo: `${r.de} a ${r.ate}`,
        quantidade: data?.length ?? 0,
        pagamentos: (data ?? []).map((p) => {
          const a = p.appointment as unknown as { service_name: string; reference_code: string; client: { full_name: string } | null } | null;
          return {
            data: `${localDate(p.paid_at, tz)} ${localTime(p.paid_at, tz)}`,
            tipo: p.kind === "estorno" ? "estorno" : "pagamento",
            forma: METHOD[p.method] ?? p.method,
            valor: reais(p.amount_cents),
            taxa: reais(p.fee_cents ?? 0),
            liquido: reais(p.amount_cents - (p.fee_cents ?? 0)),
            parcelas: p.installments ?? undefined,
            canal: p.card_channel ?? undefined,
            cliente: a?.client?.full_name ?? undefined,
            procedimento: a?.service_name ?? undefined,
            referencia: a?.reference_code ?? undefined,
            observacao: p.notes ?? p.description ?? undefined,
          };
        }),
      };
    }
    case "atendimentos_sem_pagamento": {
      const r = range(ctx, args);
      const { data } = await db
        .from("appointments")
        .select("id, starts_at, service_name, price_cents, reference_code, client:clients(full_name), payments(kind, amount_cents)")
        .eq("business_id", biz)
        .eq("status", "completed")
        .gte("starts_at", r.from)
        .lt("starts_at", r.to)
        .order("starts_at")
        .limit(500);
      const out = (data ?? [])
        .map((a) => {
          const pays = (a.payments as { kind: string; amount_cents: number }[] | null) ?? [];
          const pago = pays.reduce((t, p) => t + (p.kind === "estorno" ? -p.amount_cents : p.amount_cents), 0);
          return { a, pago, falta: a.price_cents - pago };
        })
        .filter((x) => x.falta > 0);
      const lista = out.map(({ a, pago, falta }) => ({
          data: localDate(a.starts_at, tz),
          cliente: (a.client as unknown as { full_name: string } | null)?.full_name,
          procedimento: a.service_name,
          referencia: a.reference_code,
          valor: reais(a.price_cents),
          pago: reais(pago),
          falta: reais(falta),
        }));
      return { periodo: `${r.de} a ${r.ate}`, quantidade: lista.length, total_em_aberto: reais(out.reduce((t, x) => t + x.falta, 0)), atendimentos: lista };
    }
    case "aniversariantes": {
      const mes = Math.min(12, Math.max(1, Number(args.mes) || Number(ctx.today.slice(5, 7))));
      const { data } = await db.from("clients").select("full_name, phone, birthday").eq("business_id", biz).not("birthday", "is", null).not("phone", "like", "00%").limit(5000);
      const list = (data ?? [])
        .filter((c) => Number(c.birthday!.slice(5, 7)) === mes)
        .sort((a, b) => a.birthday!.slice(8).localeCompare(b.birthday!.slice(8)))
        .map((c) => ({ dia: `${c.birthday!.slice(8, 10)}/${c.birthday!.slice(5, 7)}`, cliente: c.full_name, whatsapp: c.phone }));
      return { mes, quantidade: list.length, aniversariantes: list };
    }
    case "agendamentos": {
      const r = range(ctx, { de: args.de ?? ctx.today, ate: args.ate ?? addDaysKey(ctx.today, 6) });
      let q = db
        .from("appointments")
        .select("starts_at, ends_at, status, service_name, price_cents, deposit_status, reference_code, client:clients(full_name, phone)")
        .eq("business_id", biz)
        .gte("starts_at", r.from)
        .lt("starts_at", r.to)
        .order("starts_at")
        .limit(300);
      if (typeof args.situacao === "string" && STATUS[args.situacao]) q = q.eq("status", args.situacao);
      const { data } = await q;
      return {
        periodo: `${r.de} a ${r.ate}`,
        quantidade: data?.length ?? 0,
        agendamentos: (data ?? []).map((a) => ({
          data: localDate(a.starts_at, tz),
          horario: `${localTime(a.starts_at, tz)}–${localTime(a.ends_at, tz)}`,
          cliente: (a.client as unknown as { full_name: string } | null)?.full_name,
          procedimento: a.service_name,
          valor: reais(a.price_cents),
          situacao: STATUS[a.status] ?? a.status,
          sinal: a.deposit_status,
          referencia: a.reference_code,
        })),
      };
    }
    case "buscar_cliente": {
      const nome = String(args.nome ?? "").trim().replace(/[%,()*]/g, " ").slice(0, 60);
      if (nome.length < 2) return { erro: "informe ao menos 2 letras do nome" };
      const { data } = await db
        .from("client_overview")
        .select("id, full_name, phone, email, birthday, created_at, completed_count, total_spent_cents, last_visit, next_appointment, marketing_consent")
        .eq("business_id", biz)
        .ilike("full_name", `%${nome}%`)
        .not("phone", "like", "00%")
        .limit(10);
      return {
        encontradas: data?.length ?? 0,
        clientes: (data ?? []).map((c) => ({
          cliente: c.full_name,
          whatsapp: c.phone,
          email: c.email,
          aniversario: c.birthday ? `${c.birthday.slice(8, 10)}/${c.birthday.slice(5, 7)}` : null,
          cliente_desde: localDate(c.created_at, tz),
          atendimentos_concluidos: c.completed_count,
          total_gasto: reais(c.total_spent_cents ?? 0),
          ultima_visita: c.last_visit ? localDate(c.last_visit, tz) : null,
          proximo_horario: c.next_appointment ? `${localDate(c.next_appointment, tz)} ${localTime(c.next_appointment, tz)}` : null,
          aceita_novidades: c.marketing_consent,
        })),
      };
    }
    case "servicos_mais_vendidos": {
      const r = range(ctx, args, 90);
      const { data } = await db
        .from("appointments")
        .select("service_name, price_cents, status")
        .eq("business_id", biz)
        .gte("starts_at", r.from)
        .lt("starts_at", r.to)
        .not("status", "in", "(cancelled,no_show)")
        .limit(5000);
      const by: Record<string, { qtd: number; valor: number }> = {};
      for (const a of data ?? []) {
        by[a.service_name] ??= { qtd: 0, valor: 0 };
        by[a.service_name].qtd += 1;
        by[a.service_name].valor += a.price_cents;
      }
      return {
        periodo: `${r.de} a ${r.ate}`,
        ranking: Object.entries(by)
          .sort((a, b) => b[1].qtd - a[1].qtd)
          .slice(0, 20)
          .map(([k, x]) => ({ procedimento: k, quantidade: x.qtd, valor: reais(x.valor) })),
      };
    }
    case "pagamentos_duplicados": {
      const r = range(ctx, args, 60);
      const { data } = await db
        .from("payments")
        .select("appointment_id, kind, method, amount_cents, fee_cents, paid_at, notes, appointment:appointments(price_cents, service_name, reference_code, client:clients(full_name))")
        .eq("business_id", biz)
        .not("appointment_id", "is", null)
        .gte("paid_at", r.from)
        .lt("paid_at", r.to)
        .limit(3000);
      const by = new Map<string, NonNullable<typeof data>>();
      for (const p of data ?? []) by.set(p.appointment_id!, [...(by.get(p.appointment_id!) ?? []), p]);
      const casos = [...by.values()]
        .map((ps) => {
          const a = ps[0].appointment as unknown as { price_cents: number; service_name: string; reference_code: string; client: { full_name: string } | null };
          const sinais = ps.filter((p) => p.kind === "pagamento" && /^(sinal|pagamento completo)/i.test(p.notes ?? ""));
          const pago = ps.reduce((t, p) => t + (p.kind === "estorno" ? -p.amount_cents : p.amount_cents), 0);
          const motivo = sinais.length > 1 ? `${sinais.length} registros de sinal` : pago > a.price_cents ? "pagamentos somam mais que o valor" : null;
          return motivo
            ? {
                motivo,
                referencia: a.reference_code,
                cliente: a.client?.full_name,
                procedimento: a.service_name,
                valor_do_atendimento: reais(a.price_cents),
                total_registrado: reais(pago),
                registros: ps.map((p) => ({ data: `${localDate(p.paid_at, tz)} ${localTime(p.paid_at, tz)}`, forma: METHOD[p.method] ?? p.method, valor: reais(p.amount_cents), taxa: reais(p.fee_cents ?? 0), observacao: p.notes ?? undefined })),
              }
            : null;
        })
        .filter(Boolean);
      return { periodo: `${r.de} a ${r.ate}`, quantidade: casos.length, casos };
    }
    case "clientes_sumidas": {
      const dias = Math.min(730, Math.max(15, Number(args.dias) || 60));
      const limite = new Date(Date.parse(localToUtcIso(ctx.today, "00:00", tz)) - dias * 86400000).toISOString();
      const { data } = await db
        .from("client_overview")
        .select("full_name, phone, last_visit, completed_count, total_spent_cents, next_appointment, marketing_consent")
        .eq("business_id", biz)
        .lt("last_visit", limite)
        .is("next_appointment", null)
        .not("phone", "like", "00%")
        .order("last_visit", { ascending: false })
        .limit(100);
      return {
        sem_voltar_ha_mais_de_dias: dias,
        quantidade: data?.length ?? 0,
        clientes: (data ?? []).map((c) => ({
          cliente: c.full_name,
          whatsapp: c.phone,
          ultima_visita: c.last_visit ? localDate(c.last_visit, tz) : null,
          atendimentos: c.completed_count,
          total_gasto: reais(c.total_spent_cents ?? 0),
          aceita_novidades: c.marketing_consent,
        })),
      };
    }
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

function systemPrompt(opts: { name: string; businessName: string; today: string; tz: string }) {
  const weekday = new Intl.DateTimeFormat("pt-BR", { timeZone: opts.tz, weekday: "long" }).format(new Date());
  return `Você é a Mel Analista, assistente do ADM Supremo (${opts.name}) do sistema do studio "${opts.businessName}".
Hoje é ${opts.today} (${weekday}), fuso ${opts.tz}. Moeda: real (R$). Datas no formato DD/MM/AAAA.

Como trabalhar:
- Use SEMPRE as ferramentas para buscar os dados antes de responder. Nunca invente números, nomes ou datas.
- Se faltar informação (ex.: período), use o padrão mais provável e diga qual período considerou.
- Você só consulta dados: não altera nada no sistema. Se pedirem para mudar algo, explique onde fazer no painel.

Formato da resposta (sempre em português simples, para quem não é técnico):
- Comece exatamente com "Olá, ${opts.name}! 💛" e uma frase curta dizendo o que você analisou e que no final há uma mensagem pronta para encaminhar à Julia.
- Depois use seções com títulos em negrito, por exemplo: **Resumo**, **O que encontrei**, **Possíveis motivos**, **O que fazer agora**.
- Use listas com "- " e destaque valores importantes em **negrito**. Frases curtas. Sem tabelas grandes, sem código.
- Se a lista for longa, mostre os principais itens e diga quantos são no total.
- SEMPRE termine com uma seção chamada exatamente **Mensagem para a Julia**: um texto curto, carinhoso e direto, escrito para a Julia (dona do studio), começando com "Oi, Julia! 💛", com o essencial do relatório e o que ela deve fazer no painel (ex.: onde clicar). Sem termos técnicos.
- Se encontrar algo que pareça erro do sistema, dado inconsistente que não dá para corrigir pelo painel, ou um pedido de mudança no sistema, acrescente depois uma seção chamada exatamente **Para o Claude (suporte técnico)**, com 2 a 4 linhas objetivas descrevendo o problema e os dados (referências, datas, valores) para o Rapha encaminhar ao Claude. Se não houver nada técnico, não inclua essa seção.

Comparação banco x painel (quando disserem que o banco mostra um valor e o painel outro):
- Busque o resumo_financeiro, a listar_pagamentos e a pagamentos_duplicados do mesmo período (pergunte ou assuma o mês informado).
- Explique as causas comuns: taxas de cartão (o banco recebe o líquido), cartão parcelado ou crédito que cai depois (prazo da maquininha/InfinitePay), dinheiro (não passa pelo banco), estornos, pagamentos não registrados no painel (veja atendimentos_sem_pagamento), pagamentos de outros serviços que caíram no banco mas não são do studio, sinais pagos pela InfinitePay (ficam na conta InfinitePay até o saque).
- Calcule a diferença e mostre quais itens podem explicar o valor, passo a passo. Procure combinações de itens que somem exatamente a diferença (ex.: um sinal duplicado + uma taxa de cartão).
- Sinal lançado duas vezes (marcado à mão como "Sinal do agendamento" e também "Sinal pago pela InfinitePay") conta em dobro no painel: oriente apagar o registro a mais no agendamento (lixeira no pagamento), depois de conferir no banco.`;
}

/** Conversa com a Mel Analista. Retorna o texto do relatório (ou uma mensagem de erro amigável). */
export async function askAnalyst(opts: {
  businessId: string;
  businessName: string;
  tz: string;
  userName: string;
  history: AnalystMessage[];
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (!openAIConfigured()) return { ok: false, error: "A IA não está configurada (falta a chave da OpenAI no servidor)." };
  const db = createServiceClient();
  const today = todayKey(opts.tz);
  const ctx: Ctx = { db, businessId: opts.businessId, tz: opts.tz, today };
  const { data: settings } = await db.from("assistant_settings").select("model").eq("business_id", opts.businessId).maybeSingle();
  const model = (settings?.model as string | undefined) ?? "gpt-4o-mini";
  const base = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
  const tools = TOOLS.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(Object.entries(t.parameters).map(([k, d]) => [k, { type: k === "mes" || k === "dias" ? "integer" : "string", description: d }])),
      },
    },
  }));
  type Msg = Record<string, unknown>;
  const messages: Msg[] = [
    { role: "system", content: systemPrompt({ name: opts.userName, businessName: opts.businessName, today, tz: opts.tz }) },
    ...opts.history.slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })),
  ];
  let prompt = 0;
  let completion = 0;
  try {
    for (let round = 0; round < 6; round++) {
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model, messages, tools, tool_choice: "auto", max_completion_tokens: 1800 }),
        signal: AbortSignal.timeout(60000),
        cache: "no-store",
      });
      if (!res.ok) {
        console.error(`[mel-analista] OpenAI ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
        return { ok: false, error: res.status === 429 ? "A IA está sem crédito ou ocupada no momento. Tente de novo em instantes." : "A IA não respondeu agora. Tente de novo." };
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      prompt += data.usage?.prompt_tokens ?? 0;
      completion += data.usage?.completion_tokens ?? 0;
      const msg = data.choices?.[0]?.message;
      const calls = msg?.tool_calls ?? [];
      if (!calls.length) {
        const text = (msg?.content ?? "").trim();
        return text ? { ok: true, text } : { ok: false, error: "A IA não conseguiu montar o relatório. Tente perguntar de outro jeito." };
      }
      messages.push({ role: "assistant", content: msg?.content ?? null, tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: c.function })) });
      for (const c of calls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(c.function.arguments || "{}");
        } catch {
          /* argumentos inválidos: usa o padrão */
        }
        const result = await runTool(ctx, c.function.name, args).catch((e) => ({ erro: e instanceof Error ? e.message : "falha" }));
        messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result).slice(0, 60000) });
      }
    }
    return { ok: false, error: "A análise ficou longa demais. Tente uma pergunta mais específica (ex.: um mês só)." };
  } catch (e) {
    console.error("[mel-analista] falha:", e instanceof Error ? e.message : e);
    return { ok: false, error: "A IA demorou para responder. Tente de novo." };
  } finally {
    if (prompt || completion) {
      await db.rpc("record_assistant_usage", { p_business_id: opts.businessId, p_day: today, p_prompt: prompt, p_completion: completion });
    }
  }
}

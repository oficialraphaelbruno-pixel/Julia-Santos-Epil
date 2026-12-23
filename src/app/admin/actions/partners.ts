"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin, type AdminContext } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { parseMoneyToCents } from "@/lib/format";
import type { ActionResult } from "@/lib/action";
import { PURCHASE_METHOD_LABEL } from "@/lib/partners";
import { computeMonth, loadPartnersData } from "@/lib/partners-data";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const money = z.string().refine((v) => (parseMoneyToCents(v) ?? 0) > 0, "Valor inválido");
const percent = z.coerce.number().min(0, "Porcentagem inválida").max(100, "Porcentagem inválida");

/** Toda ação daqui exige o administrador geral (a RLS repete a regra no banco). */
async function run(fn: (ctx: AdminContext) => Promise<string>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ platformAdmin: true });
    const message = await fn(ctx);
    revalidatePath("/admin/socios");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: e instanceof z.ZodError ? (e.issues[0]?.message ?? "Confira os campos.") : e instanceof Error ? e.message : "Erro." };
  }
}
const check = (error: { message: string } | null) => {
  if (error) throw new Error(friendlyDbError(error.message));
};

export async function savePartnersAction(input: { reserve: string; partners: { id: string; name: string; percent: string }[] }) {
  return run(async (ctx) => {
    const v = z
      .object({ reserve: percent, partners: z.array(z.object({ id: z.uuid(), name: z.string().trim().min(2, "Informe o nome").max(60), percent })).max(10) })
      .parse(input);
    if (v.reserve + v.partners.reduce((t, p) => t + p.percent, 0) > 100) throw new Error("Reserva e sócios juntos não podem passar de 100%.");
    check((await ctx.supabase.from("partner_settings").upsert({ business_id: ctx.business.id, reserve_percent: v.reserve })).error);
    for (const p of v.partners) {
      check((await ctx.supabase.from("partners").update({ name: p.name, percent: p.percent }).eq("id", p.id).eq("business_id", ctx.business.id)).error);
    }
    return "Porcentagens salvas.";
  });
}

export async function savePurchaseAction(form: FormData) {
  return run(async (ctx) => {
    const v = z
      .object({
        purchasedOn: date,
        description: z.string().trim().min(2, "Descreva o que foi comprado").max(160),
        category: z.string().trim().min(2).max(60),
        supplier: z.string().trim().max(120),
        kind: z.enum(["despesa", "investimento"]),
        amount: money,
        paidBy: z.union([z.uuid(), z.literal("")]),
        method: z.enum(Object.keys(PURCHASE_METHOD_LABEL) as [string, ...string[]]),
        account: z.string().trim().max(80),
        installments: z.coerce.number().int().min(1).max(48),
        firstDue: z.union([date, z.literal("")]),
        paid: z.boolean(),
        alreadyInFinance: z.boolean(),
        notes: z.string().trim().max(1000),
      })
      .parse({
        ...Object.fromEntries(["purchasedOn", "description", "category", "supplier", "kind", "amount", "paidBy", "method", "account", "firstDue", "notes"].map((k) => [k, String(form.get(k) ?? "")])),
        installments: form.get("installments") || 1,
        paid: form.get("paid") === "on",
        alreadyInFinance: form.get("alreadyInFinance") === "on",
      });
    if ((v.method === "cartao_credito" || v.method === "cartao_debito") && !v.account) throw new Error("Informe qual cartão ou banco.");

    let receipt: string | null = null;
    const file = form.get("receipt");
    if (file instanceof File && file.size) {
      const ext = ({ "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as Record<string, string>)[file.type];
      if (!ext || file.size > 4 * 1024 * 1024) throw new Error("A nota precisa ser PDF ou imagem de até 4 MB.");
      receipt = `${ctx.business.id}/${randomUUID()}.${ext}`;
      const { error } = await ctx.supabase.storage.from("partner-docs").upload(receipt, file, { contentType: file.type });
      if (error) throw new Error("Não foi possível enviar a nota.");
    }
    check(
      (
        await ctx.supabase.from("partner_purchases").insert({
          business_id: ctx.business.id,
          purchased_on: v.purchasedOn,
          description: v.description,
          category: v.category,
          supplier: v.supplier || null,
          kind: v.kind,
          amount_cents: parseMoneyToCents(v.amount)!,
          paid_by: v.paidBy || null,
          method: v.method,
          account: v.account || null,
          installments: v.installments,
          paid_installments: v.paid ? v.installments : 0,
          first_due: v.firstDue || v.purchasedOn,
          in_result: !v.alreadyInFinance,
          receipt_path: receipt,
          notes: v.notes || null,
        })
      ).error,
    );
    return "Compra registrada.";
  });
}

export async function payParcelAction(id: string, paid: number) {
  return run(async (ctx) => {
    const v = z.object({ id: z.uuid(), paid: z.number().int().min(0).max(48) }).parse({ id, paid });
    check((await ctx.supabase.from("partner_purchases").update({ paid_installments: v.paid }).eq("id", v.id).eq("business_id", ctx.business.id)).error);
    return "Parcela atualizada.";
  });
}

export async function deletePartnerRowAction(table: "partner_purchases" | "partner_reimbursements", id: string) {
  return run(async (ctx) => {
    const t = z.enum(["partner_purchases", "partner_reimbursements"]).parse(table);
    const rowId = z.uuid().parse(id);
    if (t === "partner_purchases") {
      const { data } = await ctx.supabase.from(t).select("receipt_path").eq("id", rowId).eq("business_id", ctx.business.id).maybeSingle();
      if (data?.receipt_path) await ctx.supabase.storage.from("partner-docs").remove([data.receipt_path as string]);
    }
    check((await ctx.supabase.from(t).delete().eq("id", rowId).eq("business_id", ctx.business.id)).error);
    return "Registro apagado.";
  });
}

export async function saveReimbursementAction(form: FormData) {
  return run(async (ctx) => {
    const v = z
      .object({ partnerId: z.uuid(), paidOn: date, amount: money, notes: z.string().trim().max(300) })
      .parse(Object.fromEntries(["partnerId", "paidOn", "amount", "notes"].map((k) => [k, String(form.get(k) ?? "")])));
    check(
      (
        await ctx.supabase
          .from("partner_reimbursements")
          .insert({ business_id: ctx.business.id, partner_id: v.partnerId, paid_on: v.paidOn, amount_cents: parseMoneyToCents(v.amount)!, notes: v.notes || null })
      ).error,
    );
    return "Devolução registrada.";
  });
}

/** Fecha o mês: guarda os valores como estão, mesmo que as porcentagens mudem depois. */
export async function closeMonthAction(month: string, close: boolean) {
  return run(async (ctx) => {
    const m = z.string().regex(/^\d{4}-\d{2}$/).parse(month);
    if (!close) {
      check((await ctx.supabase.from("partner_closings").delete().eq("business_id", ctx.business.id).eq("month", `${m}-01`)).error);
      return "Mês reaberto.";
    }
    const result = await computeMonth(ctx, m, await loadPartnersData(ctx));
    check((await ctx.supabase.from("partner_closings").upsert({ business_id: ctx.business.id, month: `${m}-01`, data: result, closed_at: new Date().toISOString() })).error);
    return "Mês fechado.";
  });
}

/** Link temporário (1 minuto) para abrir a nota guardada. */
export async function receiptLinkAction(id: string): Promise<ActionResult<{ url: string }>> {
  try {
    const ctx = await assertAdmin({ platformAdmin: true });
    const { data } = await ctx.supabase.from("partner_purchases").select("receipt_path").eq("id", z.uuid().parse(id)).eq("business_id", ctx.business.id).maybeSingle();
    if (!data?.receipt_path) return { ok: false, error: "Sem nota." };
    const signed = await ctx.supabase.storage.from("partner-docs").createSignedUrl(data.receipt_path as string, 60);
    return signed.data ? { ok: true, data: { url: signed.data.signedUrl } } : { ok: false, error: "Não foi possível abrir a nota." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

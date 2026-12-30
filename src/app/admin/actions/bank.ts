"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import { parseMoneyToCents } from "@/lib/format";
import type { ActionResult } from "@/lib/action";

const schema = z.object({
  kind: z.enum(["saldo", "saida", "entrada"]),
  amount: z.string().max(20),
  note: z.string().trim().max(160).optional().default(""),
});

export async function saveBankMarkAction(input: z.input<typeof schema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "financeiro" });
    const p = schema.safeParse(input);
    const cents = p.success ? parseMoneyToCents(p.data.amount) : null;
    if (!p.success || cents === null || cents < 0 || (p.data.kind !== "saldo" && cents === 0)) return { ok: false, error: "Informe um valor válido." };
    const { error } = await ctx.supabase.from("bank_marks").insert({ business_id: ctx.business.id, kind: p.data.kind, amount_cents: cents, note: p.data.note || null });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/financeiro");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Não foi possível salvar." };
  }
}

export async function deleteBankMarkAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ owner: true, area: "financeiro" });
    const { error } = await ctx.supabase.from("bank_marks").delete().eq("business_id", ctx.business.id).eq("id", z.uuid().parse(id));
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/financeiro");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Não foi possível excluir." };
  }
}

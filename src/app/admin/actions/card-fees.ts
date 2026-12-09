"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import type { ActionResult } from "@/lib/action";
import { CARD_PLANS, type CardPlan } from "@/lib/card-fees";

const rateSchema = z.object({
  channel: z.enum(["link", "tap"]),
  brand: z.enum(["todas", "visa", "mastercard", "elo", "amex", "hipercard"]),
  method: z.enum(["credito", "debito"]),
  installments: z.number().int().min(1).max(12),
  rate: z.number().min(0).lt(100),
});

const schema = z.object({
  plan: z.string().refine((p) => p in CARD_PLANS),
  passToClient: z.boolean(),
  rates: z.array(rateSchema).max(200),
});

export async function saveCardFeesAction(input: z.input<typeof schema>): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin({ area: "financeiro" });
    const p = schema.safeParse(input);
    if (!p.success) return { ok: false, error: "Confira as taxas informadas." };
    const v = p.data;
    // combinações válidas: link só "todas"; débito só 1x
    const rows = v.rates
      .filter((r) => (r.channel === "link") === (r.brand === "todas") && (r.method === "credito" || r.installments === 1))
      .map((r) => ({ ...r, business_id: ctx.business.id, rate: Math.round(r.rate * 100) / 100 }));

    const { error: sErr } = await ctx.supabase
      .from("card_fee_settings")
      .upsert({ business_id: ctx.business.id, plan: v.plan as CardPlan, pass_to_client: v.passToClient, updated_at: new Date().toISOString() });
    if (sErr) return { ok: false, error: friendlyDbError(sErr.message) };

    const { error: dErr } = await ctx.supabase.from("card_fee_rates").delete().eq("business_id", ctx.business.id);
    if (dErr) return { ok: false, error: friendlyDbError(dErr.message) };
    if (rows.length) {
      const { error: iErr } = await ctx.supabase.from("card_fee_rates").insert(rows);
      if (iErr) return { ok: false, error: friendlyDbError(iErr.message) };
    }
    revalidatePath("/admin/financeiro");
    revalidatePath("/admin/financeiro/taxas");
    return { ok: true, message: "Taxas salvas." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro ao salvar." };
  }
}

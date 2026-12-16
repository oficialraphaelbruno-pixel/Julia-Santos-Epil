"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { friendlyDbError } from "@/lib/constants";
import type { ActionResult } from "@/lib/action";

/** Tira uma cliente da lista de espera. */
export async function removeWaitlistAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await assertAdmin();
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Registro inválido." };
    const { error } = await ctx.supabase.from("waitlist_entries").update({ status: "cancelled" }).eq("id", id).eq("business_id", ctx.business.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
    revalidatePath("/admin/lista-de-espera");
    return { ok: true, message: "Removida da lista de espera." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro." };
  }
}

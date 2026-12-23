import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { derivedSecret } from "@/lib/crypto";
import { SITE_URL } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/admin";

const sign = (id: string, url: string) => createHmac("sha256", derivedSecret("email-click")).update(`${id}|${url}`).digest("base64url");

/** Identificador de um envio: imagem invisível (abertura) e links que passam pelo site (clique). */
export function newTracking() {
  const id = randomUUID();
  return {
    id,
    pixel: `${SITE_URL}/api/e/${id}`,
    link: (url: string) => `${SITE_URL}/api/e/${id}/c?u=${encodeURIComponent(url)}&s=${sign(id, url)}`,
  };
}
export type Tracking = ReturnType<typeof newTracking>;

/** Só redireciona para endereços que nós mesmos assinamos. */
export function validClick(id: string, url: string, signature: string) {
  if (!derivedSecret("email-click")) return false;
  const a = Buffer.from(signature);
  const b = Buffer.from(sign(id, url));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Grava a primeira abertura e o primeiro clique. */
export async function markEmail(id: string, event: "opened" | "clicked") {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const db = createServiceClient();
  const now = new Date().toISOString();
  await db.from("message_logs").update({ opened_at: now }).eq("track_id", id).is("opened_at", null);
  if (event === "clicked") await db.from("message_logs").update({ clicked_at: now }).eq("track_id", id).is("clicked_at", null);
}

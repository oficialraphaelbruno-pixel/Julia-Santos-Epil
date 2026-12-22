import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { derivedSecret } from "@/lib/crypto";

const sign = (clientId: string) => createHmac("sha256", derivedSecret("marketing-optout")).update(clientId).digest("base64url");

/** Token do link "não quero mais receber" das campanhas (sem guardar nada no banco). */
export const optOutToken = (clientId: string) => `${clientId}.${sign(clientId)}`;

export function readOptOutToken(token: string) {
  const [id, mac] = token.split(".");
  if (!id || !mac || !/^[0-9a-f-]{36}$/i.test(id) || !derivedSecret("marketing-optout")) return null;
  const a = Buffer.from(mac);
  const b = Buffer.from(sign(id));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

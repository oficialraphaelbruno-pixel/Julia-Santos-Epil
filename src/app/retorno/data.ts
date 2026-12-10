import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { hashToken, isValidTokenFormat } from "@/lib/tokens";

export interface ReturnJourney {
  id: string;
  business_id: string;
  client_id: string;
  firstName: string;
  service: string;
  serviceId: string | null;
  quiz: { respostas?: unknown } | null;
  stopped: string | null;
}

/** Acha a sequência de retorno pelo token do link (só o hash fica no banco). */
export async function findJourney(token: string): Promise<ReturnJourney | null> {
  if (!isValidTokenFormat(token)) return null;
  const { data } = await createServiceClient()
    .from("return_followups")
    .select("id, business_id, client_id, quiz, stopped_reason, appointment:appointments(service_id, service_name), client:clients(full_name)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (!data) return null;
  const a = data.appointment as unknown as { service_id: string | null; service_name: string } | null;
  const c = data.client as unknown as { full_name: string } | null;
  return {
    id: data.id as string,
    business_id: data.business_id as string,
    client_id: data.client_id as string,
    firstName: c?.full_name.split(" ")[0] ?? "",
    service: a?.service_name.split(" + ")[0] ?? "seu procedimento",
    serviceId: a?.service_id ?? null,
    quiz: (data.quiz as { respostas?: unknown } | null) ?? null,
    stopped: (data.stopped_reason as string | null) ?? null,
  };
}

import "server-only";
import { after } from "next/server";
import { afterAppointmentChange } from "@/lib/appointment-events";
import { autoCompletePast } from "@/lib/loyalty";

/**
 * Atendimentos confirmados de dias que já terminaram viram "Concluído" (quando ligado no
 * painel, em Fidelidade). Cada um segue o caminho normal da conclusão: carimbo da fidelidade,
 * e-mail de cuidados pós, prêmio de indicação.
 */
export async function runAutoComplete(force = false) {
  const ids = await autoCompletePast(force);
  if (ids.length) after(() => Promise.allSettled(ids.map((id) => afterAppointmentChange(id, "complete"))));
  return ids;
}

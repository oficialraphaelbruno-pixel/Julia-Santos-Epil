export type ReturnService = { id: string; return_days: number | null };

/**
 * Em quantos dias convidar para voltar: o menor prazo entre os procedimentos do atendimento.
 * Procedimento (ou combo) sem prazo próprio usa o padrão.
 */
export function returnDaysFor(serviceIds: (string | null | undefined)[], services: ReturnService[], fallback: number) {
  const own = new Map(services.map((s) => [s.id, s.return_days]));
  const days = serviceIds.filter((id): id is string => Boolean(id)).map((id) => own.get(id) ?? fallback);
  return days.length ? Math.min(...days) : fallback;
}

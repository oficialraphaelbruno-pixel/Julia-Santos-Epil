export type ReturnService = { id: string; return_days: number | null };
export type ComboItem = { combo_id: string; service_id: string };

/**
 * Em quantos dias convidar para voltar: o menor prazo entre os procedimentos do atendimento.
 * Combo sem prazo próprio usa o menor prazo dos itens; sem prazo nenhum, vale o padrão.
 */
export function returnDaysFor(serviceIds: (string | null | undefined)[], services: ReturnService[], combos: ComboItem[], fallback: number) {
  const own = new Map(services.map((s) => [s.id, s.return_days]));
  const days = serviceIds
    .filter((id): id is string => Boolean(id))
    .map((id) => {
      if (own.get(id)) return own.get(id) as number;
      const items = combos.filter((c) => c.combo_id === id).map((c) => own.get(c.service_id) ?? fallback);
      return items.length ? Math.min(...items) : fallback;
    });
  return days.length ? Math.min(...days) : fallback;
}

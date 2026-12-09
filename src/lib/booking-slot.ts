/** Opções de "duração de cada horário" do agendamento. 0 = conforme o procedimento. */
export const FIXED_SLOT_OPTIONS = [0, 30, 45, 60, 90, 120];

export function fixedSlotLabel(minutes: number): string {
  if (!minutes) return "Conforme a duração de cada procedimento";
  if (minutes === 60) return "1 hora para qualquer procedimento";
  if (minutes % 60 === 0) return `${minutes / 60} horas para qualquer procedimento`;
  if (minutes > 60) return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")} para qualquer procedimento`;
  return `${minutes} minutos para qualquer procedimento`;
}

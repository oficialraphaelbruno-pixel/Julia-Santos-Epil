/** Opções de "duração de cada horário" do agendamento. 0 = conforme o procedimento. */
export const FIXED_SLOT_OPTIONS = [0, 30, 45, 60, 90, 120];

export function fixedSlotLabel(minutes: number): string {
  if (!minutes) return "Conforme a duração de cada procedimento";
  if (minutes === 60) return "Horários de 1 em 1 hora";
  if (minutes % 60 === 0) return `Horários de ${minutes / 60} em ${minutes / 60} horas`;
  if (minutes > 60) return `Horários a cada ${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
  return `Horários a cada ${minutes} minutos`;
}

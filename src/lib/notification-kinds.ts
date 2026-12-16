/** Tipos de aviso do painel (compartilhado entre servidor e navegador). */
export type AdminNotificationKind = "booking" | "reschedule" | "cancel" | "deposit_informed" | "lead" | "test";
export type DeviceNotificationKind = Exclude<AdminNotificationKind, "test">;

export const NOTIFICATION_KINDS: { key: DeviceNotificationKind; label: string }[] = [
  { key: "booking", label: "Novo agendamento" },
  { key: "deposit_informed", label: "Cliente informou o Pix do sinal" },
  { key: "reschedule", label: "Remarcação pela cliente" },
  { key: "cancel", label: "Cancelamento pela cliente" },
  { key: "lead", label: "Pedido de contato pela Mel e lista de espera" },
];

export const ALL_DEVICE_KINDS: DeviceNotificationKind[] = NOTIFICATION_KINDS.map((k) => k.key);

"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { afterAppointmentChange } from "@/lib/appointment-events";
import { notifyAppointmentEvent } from "@/lib/admin-notify";
import { checkSlotAgainstGoogle, filterSlotsByGoogle } from "@/lib/availability";
import { createServiceClient } from "@/lib/supabase/admin";
import { getBookingByToken } from "@/lib/manage-booking";
import { checkRateLimit } from "@/lib/rate-limit";
import { hashToken, isValidTokenFormat } from "@/lib/tokens";
import { friendlyDbError } from "@/lib/constants";
import { dateKeySchema } from "@/lib/schemas";
import type { ActionResult } from "@/lib/action";
import type { Slot } from "@/app/agendar/actions";

export async function rescheduleDaysAction(token: string, from: string, to: string): Promise<string[]> {
  if (!dateKeySchema.safeParse(from).success || !dateKeySchema.safeParse(to).success) return [];
  if (!(await checkRateLimit("dias", 90, 60))) return [];
  const booking = await getBookingByToken(token);
  if (!booking?.canReschedule || !booking.service_id) return [];
  const { data } = await createServiceClient().rpc("get_available_days_v3", {
    p_business_id: booking.business.id,
    p_service_ids: booking.serviceIds,
    p_from: from,
    p_to: to,
    p_extra_minutes: booking.extraMinutes,
    p_exclude_appointment_id: booking.id,
  });
  return (data as string[]) ?? [];
}

export async function rescheduleSlotsAction(token: string, day: string): Promise<Slot[]> {
  if (!dateKeySchema.safeParse(day).success) return [];
  if (!(await checkRateLimit("horarios", 120, 60))) return [];
  const booking = await getBookingByToken(token);
  if (!booking?.canReschedule || !booking.service_id) return [];
  const { data } = await createServiceClient().rpc("get_available_slots_v3", {
    p_business_id: booking.business.id,
    p_service_ids: booking.serviceIds,
    p_day: day,
    p_extra_minutes: booking.extraMinutes,
    p_exclude_appointment_id: booking.id,
    p_online: true,
  });
  const slots = ((data as { slot_start: string; slot_end: string }[]) ?? []).map((s) => ({
    start: new Date(s.slot_start).toISOString(),
    end: new Date(s.slot_end).toISOString(),
  }));
  return (await filterSlotsByGoogle(booking.business.id, booking.service_id, slots)).slots;
}

export async function cancelByTokenAction(token: string, reason: string): Promise<ActionResult> {
  if (!isValidTokenFormat(token)) return { ok: false, error: "Link inválido." };
  if (!(await checkRateLimit("gerenciar", 20, 600))) return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos." };
  const { error } = await createServiceClient().rpc("cancel_booking_by_token", {
    p_token_hash: hashToken(token),
    p_reason: z.string().max(300).catch("").parse(reason),
  });
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  const id = await idByToken(token);
  if (id) {
    after(() => afterAppointmentChange(id, "cancel"));
    after(() => notifyAppointmentEvent(id, "cancel").catch(() => undefined));
  }
  revalidatePath(`/agendamento/${token}`);
  return { ok: true, message: "Agendamento cancelado." };
}

export async function rescheduleByTokenAction(token: string, newStart: string): Promise<ActionResult> {
  if (!isValidTokenFormat(token) || !z.iso.datetime({ offset: true }).safeParse(newStart).success) {
    return { ok: false, error: "Dados inválidos." };
  }
  if (!(await checkRateLimit("gerenciar", 20, 600))) return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos." };
  const booking = await getBookingByToken(token);
  if (booking?.service_id) {
    const ext = await checkSlotAgainstGoogle(booking.business.id, booking.service_id, newStart);
    if (ext.busy) return { ok: false, error: friendlyDbError("HORARIO_INDISPONIVEL") };
  }
  const { error } = await createServiceClient().rpc("reschedule_booking_by_token", {
    p_token_hash: hashToken(token),
    p_new_start: newStart,
  });
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (booking) {
    after(() => afterAppointmentChange(booking.id, "reschedule"));
    after(() => notifyAppointmentEvent(booking.id, "reschedule").catch(() => undefined));
  }
  revalidatePath(`/agendamento/${token}`);
  return { ok: true, message: "Agendamento reagendado." };
}

async function idByToken(token: string) {
  const { data } = await createServiceClient().from("appointments").select("id").eq("manage_token_hash", hashToken(token)).maybeSingle();
  return data?.id as string | undefined;
}

/**
 * A cliente avisa que já fez o Pix do sinal (pelo link pessoal do agendamento).
 * Não confirma o pagamento: só registra o aviso e notifica o painel para a dona conferir.
 */
export async function informDepositPaidAction(token: string): Promise<ActionResult> {
  if (!isValidTokenFormat(token)) return { ok: false, error: "Link inválido." };
  if (!(await checkRateLimit("sinal-informado", 5, 600))) return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos." };
  const db = createServiceClient();
  const { data: a } = await db
    .from("appointments")
    .select("id, deposit_status, deposit_informed_at, status")
    .eq("manage_token_hash", hashToken(token))
    .maybeSingle();
  if (!a || !["pending", "confirmed"].includes(a.status as string)) return { ok: false, error: "Agendamento não encontrado." };
  if (a.deposit_status !== "aguardando") return { ok: true, message: "O sinal deste agendamento já foi confirmado pelo studio." };
  if (a.deposit_informed_at) return { ok: true, message: "Recebemos seu aviso. O studio vai conferir o Pix e confirmar seu horário." };
  const { error } = await db.from("appointments").update({ deposit_informed_at: new Date().toISOString() }).eq("id", a.id).is("deposit_informed_at", null);
  if (error) return { ok: false, error: "Não foi possível registrar agora. Tente de novo." };
  after(() => notifyAppointmentEvent(a.id as string, "deposit_informed").catch(() => undefined));
  return { ok: true, message: "Obrigada! Avisamos o studio. Assim que o Pix for conferido, seu horário fica confirmado 💛" };
}

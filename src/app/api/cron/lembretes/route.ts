import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/admin";
import { notifyAppointment } from "@/lib/appointment-events";
import { addDaysKey, localToUtcIso, todayKey } from "@/lib/format";
import { sendReturnReminders } from "@/lib/followup";
import { sendScheduledCampaigns } from "@/lib/scheduled-campaigns";
import { expireOverdueDeposits, notifyExpired } from "@/lib/deposit-expiry";
import { runAutoComplete } from "@/lib/auto-complete";
import { expireWaitlist } from "@/lib/waitlist";
import { previousMonth, sendMonthlyReport } from "@/lib/monthly-report";
import { sendGiftReminders } from "@/lib/gift-cards";
import { sendPendingWelcomes } from "@/lib/welcome-email";

export const maxDuration = 60;

/**
 * Lembretes automáticos. Chamado pelo agendador da Vercel (vercel.json) com
 * "Authorization: Bearer CRON_SECRET". Duplicidade é evitada pelo registro de mensagens.
 *  - Véspera: agendamentos de amanhã (rodando 1x ao dia já atende).
 *  - 2 horas antes: exige execução de hora em hora (plano Pro da Vercel).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const auth = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || auth.length !== expected.length || !timingSafeEqual(Buffer.from(auth), Buffer.from(expected))) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  const db = createServiceClient();
  // Sinais vencidos (garantia diária, além da checagem feita no site e no painel).
  await notifyExpired(await expireOverdueDeposits(true));
  const autoCompleted = await runAutoComplete(true);
  await expireWaitlist().catch(() => undefined);
  const { data: settings } = await db
    .from("notification_settings")
    .select("business_id, email_reminder_day_before, email_reminder_2h, whatsapp_api_enabled, business:businesses(timezone)");
  const summary = { vespera: 0, duasHoras: 0, concluidos: autoCompleted.length, resumos: 0 };
  // Dia 1º: resumo do mês anterior por e-mail (uma vez por mês, para os e-mails cadastrados no painel).
  const { data: reportBiz } = await db.from("businesses").select("id, timezone, monthly_report_emails");
  for (const b of reportBiz ?? []) {
    const today = todayKey(b.timezone as string);
    if (today.endsWith("-01") && ((b.monthly_report_emails as string[] | null) ?? []).length) {
      const r = await sendMonthlyReport(b.id as string, previousMonth(today)).catch(() => null);
      if (r?.ok && !r.skipped) summary.resumos += r.sent;
    }
  }

  for (const s of settings ?? []) {
    const tz = (s.business as unknown as { timezone: string }).timezone;
    if (s.email_reminder_day_before || s.whatsapp_api_enabled) {
      const tomorrow = addDaysKey(todayKey(tz), 1);
      const { data } = await db
        .from("appointments")
        .select("id")
        .eq("business_id", s.business_id)
        .in("status", ["pending", "confirmed"])
        .gte("starts_at", localToUtcIso(tomorrow, "00:00", tz))
        .lt("starts_at", localToUtcIso(addDaysKey(tomorrow, 1), "00:00", tz));
      for (const a of data ?? []) {
        await notifyAppointment(a.id, "reminder_day_before");
        summary.vespera++;
      }
    }
    if (s.email_reminder_2h) {
      const now = Date.now();
      const { data } = await db
        .from("appointments")
        .select("id")
        .eq("business_id", s.business_id)
        .in("status", ["pending", "confirmed"])
        .gte("starts_at", new Date(now + 60 * 60000).toISOString())
        .lt("starts_at", new Date(now + 180 * 60000).toISOString());
      for (const a of data ?? []) {
        await notifyAppointment(a.id, "reminder_2h");
        summary.duasHoras++;
      }
    }
  }
  // Perguntas feitas à assistente ficam guardadas por no máximo 90 dias (Política de Privacidade).
  await db.from("assistant_logs").delete().lt("created_at", new Date(Date.now() - 90 * 864e5).toISOString());
  const retorno = await sendReturnReminders().catch((e) => {
    console.error("[cron] lembrete de retorno:", e instanceof Error ? e.message : e);
    return 0;
  });
  const campanhas = await sendScheduledCampaigns().catch((e) => {
    console.error("[cron] campanhas:", e instanceof Error ? e.message : e);
    return 0;
  });
  const vales = await sendGiftReminders().catch((e) => {
    console.error("[cron] lembrete de vale:", e instanceof Error ? e.message : e);
    return 0;
  });
  const boasVindas = await sendPendingWelcomes().catch((e) => {
    console.error("[cron] boas-vindas:", e instanceof Error ? e.message : e);
    return 0;
  });
  return NextResponse.json({ ok: true, verificados: { ...summary, retorno, campanhas, vales, boasVindas } });
}

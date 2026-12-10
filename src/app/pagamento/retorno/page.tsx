import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { CheckCircle2, Clock } from "lucide-react";
import { BookingShell } from "@/components/booking/booking-wizard";
import { Button } from "@/components/ui/button";
import { cleanHandle, confirmInfinitePayPayment, paymentCheck } from "@/lib/infinitepay";
import { afterAppointmentChange } from "@/lib/appointment-events";
import { notifyAppointmentEvent } from "@/lib/admin-notify";
import { createServiceClient } from "@/lib/supabase/admin";
import { getPublicBusiness } from "@/lib/public-data";
import { DEFAULT_BUSINESS_SLUG } from "@/lib/env";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pagamento do sinal", robots: { index: false, follow: false } };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** Página para onde a InfinitePay devolve a cliente depois de pagar o sinal. */
export default async function PaymentReturnPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const orderNsu = one(sp.order_nsu);
  if (one(sp.teste) === "1") return <TestReturn sp={sp} />;
  const result = await confirmInfinitePayPayment({
    orderNsu,
    transactionNsu: one(sp.transaction_nsu),
    slug: one(sp.slug),
    receiptUrl: one(sp.receipt_url),
    captureMethod: one(sp.capture_method),
  }).catch(() => ({ ok: false as const, appointmentId: undefined, newlyPaid: false, confirmed: false }));

  if (result.ok && result.newlyPaid && result.appointmentId) {
    const id = result.appointmentId;
    if (result.confirmed) after(() => afterAppointmentChange(id, "confirm").catch(() => undefined));
    after(() => notifyAppointmentEvent(id, "deposit_paid").catch(() => undefined));
  }

  const db = createServiceClient();
  let info: { reference_code: string; service_name: string; starts_at: string; deposit_cents: number; deposit_full: boolean; slug: string } | null = null;
  if (orderNsu && /^[0-9a-f-]{36}$/i.test(orderNsu)) {
    const { data } = await db
      .from("payment_links")
      .select("appointment:appointments(reference_code, service_name, starts_at, deposit_cents, deposit_full, business:businesses(slug))")
      .eq("id", orderNsu)
      .maybeSingle();
    const a = data?.appointment as unknown as { reference_code: string; service_name: string; starts_at: string; deposit_cents: number; deposit_full: boolean; business: { slug: string } } | null;
    if (a) info = { ...a, slug: a.business.slug };
  }
  const business = await getPublicBusiness(info?.slug ?? DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const tz = business.timezone;

  return (
    <BookingShell business={business}>
      <div className="mx-auto max-w-xl text-center" data-testid="payment-return">
        {result.ok ? (
          <>
            <CheckCircle2 className="mx-auto size-14 text-emerald-600" />
            <h1 className="mt-4 text-3xl text-ink" data-testid="payment-ok">{info?.deposit_full ? "Pagamento recebido! 💛" : "Sinal recebido! 💛"}</h1>
            <p className="mt-3 text-[15px] text-ink/80">Seu horário está confirmado. Não precisa enviar comprovante.</p>
          </>
        ) : (
          <>
            <Clock className="mx-auto size-14 text-gold" />
            <h1 className="mt-4 text-3xl text-ink" data-testid="payment-pending">Estamos conferindo seu pagamento</h1>
            <p className="mt-3 text-[15px] text-ink/80">
              Assim que a InfinitePay aprovar, seu horário é confirmado automaticamente. Se você pagou por Pix, isso costuma levar poucos segundos.
            </p>
          </>
        )}
        {info ? (
          <div className="mt-6 rounded-3xl border border-line bg-white p-5 text-left text-[15px] shadow-soft">
            <p>
              <b>Referência:</b> <span className="font-mono">{info.reference_code}</span>
            </p>
            <p>
              <b>Procedimento:</b> {info.service_name}
            </p>
            <p>
              <b>Data:</b> {formatDate(info.starts_at, tz)} às {formatTime(info.starts_at, tz)}
            </p>
            <p>
              <b>{info.deposit_full ? "Valor pago (completo):" : "Sinal:"}</b> {formatMoney(info.deposit_cents)}
            </p>
          </div>
        ) : null}
        <Button asChild className="mt-6">
          <Link href="/">Voltar ao site</Link>
        </Button>
      </div>
    </BookingShell>
  );
}

/** Volta do link de teste de R$ 1,00 criado pelo painel: só confere e mostra o resultado. */
async function TestReturn({ sp }: { sp: SP }) {
  const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
  if (!business) notFound();
  const { data: s } = await createServiceClient().from("booking_settings").select("infinitepay_handle").eq("business_id", business.id).maybeSingle();
  const handle = cleanHandle(s?.infinitepay_handle);
  const orderNsu = one(sp.order_nsu);
  const tx = one(sp.transaction_nsu);
  const slug = one(sp.slug);
  const check =
    handle && orderNsu && tx && slug
      ? await paymentCheck({ handle, orderNsu, transactionNsu: tx, slug }).catch(() => null)
      : null;
  const paid = Boolean(check?.success && check.paid);
  return (
    <BookingShell business={business}>
      <div className="mx-auto max-w-xl text-center" data-testid="payment-test-return">
        {paid ? <CheckCircle2 className="mx-auto size-14 text-emerald-600" /> : <Clock className="mx-auto size-14 text-gold" />}
        <h1 className="mt-4 text-3xl text-ink">{paid ? "Teste aprovado! ✅" : "Pagamento de teste não confirmado"}</h1>
        <p className="mt-3 text-[15px] text-ink/80">
          {paid
            ? `A InfinitePay confirmou o pagamento de teste (${check?.captureMethod === "pix" ? "Pix" : "cartão"}). Agora é só estornar pelo app da InfinitePay.`
            : "A InfinitePay ainda não confirmou este pagamento. Se você pagou, aguarde alguns segundos e atualize a página. Se cancelou, está tudo certo."}
        </p>
        {!handle ? <p className="mt-3 text-[13px] text-muted">Dica: salve a InfiniteTag no painel antes de testar.</p> : null}
        <Button asChild className="mt-6">
          <Link href="/admin/agendamento-online">Voltar ao painel</Link>
        </Button>
      </div>
    </BookingShell>
  );
}

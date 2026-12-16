import { after, NextResponse } from "next/server";
import { confirmInfinitePayPayment } from "@/lib/infinitepay";
import { afterAppointmentChange } from "@/lib/appointment-events";
import { notifyAppointmentEvent } from "@/lib/admin-notify";
import { afterGiftPaid, confirmGiftInfinitePay } from "@/lib/gift-cards";

export const dynamic = "force-dynamic";

/**
 * Aviso de pagamento da InfinitePay (Checkout Integrado). O aviso não é assinado,
 * então nada é aceito sem conferir em /payment_check. Resposta 200 = recebido;
 * 400 = a InfinitePay tenta de novo mais tarde.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, message: "JSON inválido" }, { status: 400 });
  }
  const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null);
  try {
    const r = await confirmInfinitePayPayment({
      orderNsu: str(body.order_nsu),
      transactionNsu: str(body.transaction_nsu),
      slug: str(body.invoice_slug) ?? str(body.slug),
      receiptUrl: str(body.receipt_url),
      captureMethod: str(body.capture_method),
    });
    if (!r.ok) {
      // Aviso de outro pedido (ex.: venda avulsa) não é erro: responde 200 para não repetir.
      if (r.reason === "link não encontrado") {
        // Pode ser a venda de um vale-presente.
        const g = await confirmGiftInfinitePay({
          orderNsu: str(body.order_nsu),
          transactionNsu: str(body.transaction_nsu),
          slug: str(body.invoice_slug) ?? str(body.slug),
          receiptUrl: str(body.receipt_url),
        });
        if (!g) return NextResponse.json({ success: true, message: "ignorado" });
        if (!g.ok) return NextResponse.json({ success: false, message: "não confirmado" }, { status: 400 });
        if (g.newlyPaid) after(() => afterGiftPaid(g.id));
        return NextResponse.json({ success: true, message: null });
      }
      return NextResponse.json({ success: false, message: r.reason ?? "não confirmado" }, { status: 400 });
    }
    if (r.newlyPaid && r.appointmentId) {
      const id = r.appointmentId;
      if (r.confirmed) after(() => afterAppointmentChange(id, "confirm").catch(() => undefined));
      after(() => notifyAppointmentEvent(id, "deposit_paid").catch(() => undefined));
    }
    return NextResponse.json({ success: true, message: null });
  } catch (e) {
    console.error("[infinitepay webhook]", e instanceof Error ? e.message : e);
    return NextResponse.json({ success: false, message: "erro ao processar" }, { status: 400 });
  }
}


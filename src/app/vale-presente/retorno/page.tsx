import { redirect } from "next/navigation";
import { after } from "next/server";
import { afterGiftPaid, confirmGiftInfinitePay } from "@/lib/gift-cards";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** A InfinitePay devolve quem comprou o vale para cá: confere o pagamento e mostra o pedido. */
export default async function GiftReturnPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const orderNsu = one(sp.order_nsu);
  const r = await confirmGiftInfinitePay({
    orderNsu,
    transactionNsu: one(sp.transaction_nsu),
    slug: one(sp.slug),
    receiptUrl: one(sp.receipt_url),
  }).catch(() => null);
  if (r?.newlyPaid) after(() => afterGiftPaid(r.id));
  if (orderNsu && /^[0-9a-f-]{36}$/i.test(orderNsu)) redirect(`/vale-presente/pedido/${orderNsu}`);
  redirect("/vale-presente");
}

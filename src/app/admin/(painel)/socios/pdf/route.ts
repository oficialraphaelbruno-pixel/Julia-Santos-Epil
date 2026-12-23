import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth";
import { todayKey } from "@/lib/format";
import { computeMonth, loadPartnersData, shiftMonth } from "@/lib/partners-data";
import { buildPartnersPdf } from "@/lib/partners-pdf";

/** Relatório em PDF. Somente o administrador geral. */
export async function GET(req: Request) {
  const ctx = await getAdminContext();
  if (!ctx?.isPlatformAdmin) return new NextResponse("Não autorizado", { status: 403 });
  const q = new URL(req.url).searchParams;
  const current = todayKey(ctx.business.timezone).slice(0, 7);
  const valid = (v: string | null) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(v ?? "") ? v! : current);
  const from = valid(q.get("de"));
  const to = valid(q.get("ate"));
  const list: string[] = [];
  for (let m = from; m <= to && list.length < 24; m = shiftMonth(m, 1)) list.push(m);
  if (!list.length || list[list.length - 1] !== to) return new NextResponse("Escolha um período de até 24 meses.", { status: 400 });

  const data = await loadPartnersData(ctx);
  const months = await Promise.all(
    list.map(async (month) => {
      const closed = data.closings.find((c) => c.month.startsWith(month));
      return { month, closed: Boolean(closed), result: closed ? closed.data : await computeMonth(ctx, month, data) };
    }),
  );
  const pdf = await buildPartnersPdf({ businessName: ctx.business.name, from, to, months, ...data });
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="socios-${from}-a-${to}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

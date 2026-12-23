import { NextResponse, type NextRequest } from "next/server";
import { SITE_URL } from "@/lib/env";
import { markEmail, validClick } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** Botão dos e-mails: registra o clique e segue para o destino assinado. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = req.nextUrl.searchParams.get("u") ?? "";
  if (!validClick(id, url, req.nextUrl.searchParams.get("s") ?? "")) return NextResponse.redirect(SITE_URL);
  await markEmail(id, "clicked").catch(() => undefined);
  return NextResponse.redirect(url);
}

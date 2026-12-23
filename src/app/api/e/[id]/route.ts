import { markEmail } from "@/lib/tracking";

export const dynamic = "force-dynamic";
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Imagem invisível dos e-mails: registra a abertura. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await markEmail((await params).id, "opened").catch(() => undefined);
  return new Response(new Uint8Array(GIF), { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store" } });
}

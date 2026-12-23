import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { getGiftCard, giftLabel } from "@/lib/gift-cards";
import { createServiceClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GOLD = "#92702e";
const png = async (name: string) => `data:image/png;base64,${(await readFile(path.join(process.cwd(), "public", "brand", name))).toString("base64")}`;

/** Vale em imagem (branco e dourado, sem preço) para baixar e enviar pelo WhatsApp. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await getGiftCard(id);
  if (!g || (g.status !== "ativo" && g.status !== "usado")) return new Response("Não encontrado", { status: 404 });
  const { data: b } = await createServiceClient().from("businesses").select("name, timezone").eq("id", g.business_id).maybeSingle();
  if (!b) return new Response("Não encontrado", { status: 404 });
  const logo = await png("julia-santos-logo.png");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", padding: 40, background: "#ffffff" }}>
        <div style={{ flex: 1, display: "flex", padding: 14, border: `5px solid ${GOLD}`, borderRadius: 48 }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: "2px solid #d9c290", borderRadius: 36, padding: "40px 56px", textAlign: "center", color: "#2b2620" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo} alt="" height={260} style={{ height: 260 }} />
            <div style={{ display: "flex", marginTop: 36, fontSize: 30, letterSpacing: 10, color: GOLD }}>VALE-PRESENTE</div>
            <div style={{ display: "flex", justifyContent: "center", marginTop: 28, fontSize: 60, lineHeight: 1.2 }}>{giftLabel(g)}</div>
            <div style={{ display: "flex", justifyContent: "center", marginTop: 32, fontSize: 34 }}>{`Para ${g.recipient_name}`}</div>
            <div style={{ display: "flex", justifyContent: "center", marginTop: 8, fontSize: 28, color: "#6b6157" }}>{`de ${g.buyer_name}`}</div>
            {g.message ? <div style={{ display: "flex", justifyContent: "center", marginTop: 30, fontSize: 30, lineHeight: 1.4, color: "#4a4238" }}>{`“${g.message}”`}</div> : null}
            <div style={{ display: "flex", marginTop: 44, padding: "18px 40px", border: `3px dashed ${GOLD}`, borderRadius: 24, fontSize: 50, letterSpacing: 6, color: GOLD }}>{g.code}</div>
            {g.expires_at ? <div style={{ display: "flex", marginTop: 22, fontSize: 30 }}>{`Válido até ${formatDate(g.expires_at, b.timezone)}`}</div> : null}
            <div style={{ display: "flex", marginTop: 14, fontSize: 24, color: "#6b6157" }}>Agende pelo site e digite o código na revisão.</div>
            <div style={{ display: "flex", marginTop: 6, fontSize: 24, color: GOLD }}>juliasantosepil.com.br</div>
          </div>
        </div>
      </div>
    ),
    { width: 1080, height: 1600, headers: { "Content-Disposition": `attachment; filename="vale-presente-${g.code}.png"`, "Cache-Control": "private, no-store" } },
  );
}

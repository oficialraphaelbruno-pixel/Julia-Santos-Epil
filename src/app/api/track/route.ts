import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getPublicBusiness } from "@/lib/public-data";
import { derivedSecret } from "@/lib/crypto";
import { DEFAULT_BUSINESS_SLUG, SITE_URL } from "@/lib/env";
import { checkRateLimit } from "@/lib/rate-limit";
import { cleanPath, deviceOf, isBot, sourceOf, type SiteEventKind } from "@/lib/insights";

export const dynamic = "force-dynamic";
const KINDS: SiteEventKind[] = ["pageview", "booking_click", "whatsapp_click", "instagram_click"];

/**
 * Contagem anônima de visitas e cliques do site (Insights do painel).
 * Não usa cookies de rastreio nem guarda IP: o visitante vira um código que muda todo dia.
 * Visitas de quem está logado no painel não contam.
 */
export async function POST(req: Request) {
  const ok = new NextResponse(null, { status: 204 });
  try {
    const h = await headers();
    const ua = h.get("user-agent");
    if (isBot(ua)) return ok;
    const jar = await cookies();
    if (jar.getAll().some((c) => /^sb-.*-auth-token/.test(c.name))) return ok;

    const body = JSON.parse((await req.text()).slice(0, 2000) || "{}") as { k?: string; p?: string; r?: string };
    const kind = KINDS.find((k) => k === body.k);
    const path = cleanPath(String(body.p ?? ""));
    if (!kind || !path) return ok;
    if (!(await checkRateLimit("track", 120, 600))) return ok;

    const business = await getPublicBusiness(DEFAULT_BUSINESS_SLUG);
    if (!business) return ok;
    const siteHost = new URL(SITE_URL).hostname;
    const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
    const day = new Date().toLocaleDateString("en-CA", { timeZone: business.timezone || "America/Sao_Paulo" });
    const salt = derivedSecret("insights", process.env.RATE_LIMIT_SALT);
    const visitor = createHash("sha256").update(`${salt}:${day}:${ip}:${ua}`).digest("hex").slice(0, 32);

    await createServiceClient()
      .from("site_events")
      .insert({
        business_id: business.id,
        kind,
        path,
        source: sourceOf(String(body.p ?? ""), body.r ? String(body.r).slice(0, 500) : null, siteHost),
        device: deviceOf(ua),
        visitor_hash: visitor,
      });
  } catch {
    /* contagem nunca atrapalha o site */
  }
  return ok;
}

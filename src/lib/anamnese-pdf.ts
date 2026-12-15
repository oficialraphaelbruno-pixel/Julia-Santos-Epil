import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { SITE_URL } from "@/lib/env";
import {
  AESTHETIC_QUESTIONS,
  GUIDELINES,
  HEALTH_QUESTIONS,
  METHODS,
  SENSITIVITY,
  ageFrom,
  termText,
  type AnamneseAnswers,
  type YesNoQuestion,
} from "@/lib/anamnese";

/**
 * PDF da ficha de anamnese preenchida (mesmo visual da ficha do studio):
 * cabeçalho com a logo, seções, Sim/Não marcados, orientações e o termo com a
 * assinatura eletrônica (nome digitado + data e hora).
 */

const GOLD = rgb(0.714, 0.553, 0.251);
const BROWN = rgb(0.514, 0.337, 0.11);
const INK = rgb(0.2, 0.16, 0.12);
const MUTED = rgb(0.45, 0.4, 0.35);
const LINE = rgb(0.85, 0.8, 0.7);
const CREAM = rgb(0.98, 0.96, 0.92);

const W = 595.28;
const H = 841.89;
const M = 48;

export interface AnamnesePdfInput {
  businessName: string;
  logoUrl: string | null;
  clientName: string;
  phone: string;
  email: string | null;
  answers: AnamneseAnswers;
  signedName: string;
  signedAt: string;
  tz: string;
  service?: string;
  appointmentDate?: string;
}

/** Remove caracteres que a fonte padrão do PDF não desenha (ex.: emojis). */
function safe(s: string) {
  return (s ?? "").replace(/[^\u0000-ÿ–—‘’“”•]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, max: number) {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

async function loadLogo(doc: PDFDocument, logoUrl: string | null): Promise<PDFImage | null> {
  if (!logoUrl) return null;
  try {
    const url = logoUrl.startsWith("http") ? logoUrl : `${SITE_URL}${logoUrl}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return url.toLowerCase().endsWith(".png") ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    return null;
  }
}

export async function buildAnamnesePdf(input: AnamnesePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Ficha de Anamnese - ${safe(input.clientName)}`);
  doc.setAuthor(safe(input.businessName));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const logo = await loadLogo(doc, input.logoUrl);
  const a = input.answers;
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: input.tz }).format(new Date(input.signedAt));
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone: input.tz, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  let page: PDFPage = doc.addPage([W, H]);
  let y = 0;
  let pageNo = 0;
  const pages: PDFPage[] = [];

  function header() {
    pageNo += 1;
    pages.push(page);
    const bandH = pageNo === 1 ? 110 : 70;
    page.drawRectangle({ x: 0, y: H - bandH, width: W, height: bandH, color: CREAM });
    page.drawLine({ start: { x: 0, y: H - bandH }, end: { x: W, y: H - bandH }, thickness: 1.2, color: GOLD });
    if (logo) {
      const h = pageNo === 1 ? 80 : 46;
      const w = (logo.width / logo.height) * h;
      page.drawImage(logo, { x: M, y: H - bandH + (bandH - h) / 2, width: w, height: h });
    } else {
      page.drawText(safe(input.businessName), { x: M, y: H - bandH / 2 - 6, size: 16, font: bold, color: GOLD });
    }
    const title = "Ficha de Anamnese";
    const tSize = pageNo === 1 ? 24 : 16;
    page.drawText(title, { x: W - M - font.widthOfTextAtSize(title, tSize), y: H - bandH / 2 + (pageNo === 1 ? 4 : 2), size: tSize, font, color: BROWN });
    const sub = "Epilação corporal";
    page.drawText(sub, { x: W - M - italic.widthOfTextAtSize(sub, 11), y: H - bandH / 2 - (pageNo === 1 ? 16 : 14), size: 11, font: italic, color: GOLD });
    y = H - bandH - 28;
  }
  function ensure(space: number) {
    if (y - space < 60) {
      page = doc.addPage([W, H]);
      header();
    }
  }
  function section(title: string) {
    ensure(40);
    page.drawText(title, { x: M, y, size: 12.5, font: bold, color: BROWN });
    const tw = bold.widthOfTextAtSize(title, 12.5);
    page.drawLine({ start: { x: M + tw + 10, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.8, color: LINE });
    y -= 22;
  }
  function field(label: string, value: string, x = M, width = W - 2 * M) {
    page.drawText(`${label}:`, { x, y, size: 10.5, font, color: MUTED });
    const lw = font.widthOfTextAtSize(`${label}: `, 10.5);
    const lines = wrap(value || "—", bold, 10.5, width - lw);
    lines.forEach((l, i) => page.drawText(l, { x: x + lw, y: y - i * 13, size: 10.5, font: bold, color: INK }));
    return lines.length;
  }
  function box(x: number, yy: number, checked: boolean) {
    page.drawRectangle({ x, y: yy - 1, width: 9, height: 9, borderColor: GOLD, borderWidth: 0.9, color: checked ? GOLD : undefined });
    if (checked) {
      page.drawLine({ start: { x: x + 1.8, y: yy + 3.4 }, end: { x: x + 3.8, y: yy + 1.2 }, thickness: 1.3, color: rgb(1, 1, 1) });
      page.drawLine({ start: { x: x + 3.8, y: yy + 1.2 }, end: { x: x + 7.6, y: yy + 6.6 }, thickness: 1.3, color: rgb(1, 1, 1) });
    }
  }
  function yesNo(q: YesNoQuestion, x: number, width: number) {
    const v = a[q.key];
    const lines = wrap(q.label, font, 10.5, width - 95);
    lines.forEach((l, i) => page.drawText(l, { x, y: y - i * 13, size: 10.5, font, color: INK }));
    const bx = x + width - 88;
    box(bx, y, v === "sim");
    page.drawText("Sim", { x: bx + 13, y, size: 10, font: v === "sim" ? bold : font, color: v === "sim" ? BROWN : MUTED });
    box(bx + 45, y, v === "nao");
    page.drawText("Não", { x: bx + 58, y, size: 10, font: v === "nao" ? bold : font, color: v === "nao" ? INK : MUTED });
    return lines.length;
  }

  header();

  // ---- Dados pessoais
  section("Dados pessoais");
  field("Nome completo", input.clientName);
  y -= 18;
  const birth = String(a.nascimento ?? "");
  const age = ageFrom(birth, todayKey);
  field("Data de nascimento", birth ? birth.split("-").reverse().join("/") : "—", M, 300);
  field("Idade", age !== null ? `${age} anos` : "—", M + 320, W - 2 * M - 320);
  y -= 18;
  field("Telefone / WhatsApp", input.phone, M, 300);
  field("Profissão", String(a.profissao ?? ""), M + 320, W - 2 * M - 320);
  y -= 18;
  field("E-mail", input.email ?? "");
  y -= 18;
  if (input.service) {
    field("Agendamento", `${input.service}${input.appointmentDate ? ` · ${input.appointmentDate}` : ""}`);
    y -= 18;
  }
  y -= 8;

  // ---- Histórico de saúde
  section("Histórico de saúde");
  for (const q of HEALTH_QUESTIONS.filter((x) => !x.short)) {
    ensure(40);
    const n = yesNo(q, M, W - 2 * M);
    y -= 13 * n + 3;
    if (q.detail) {
      field(q.detail, a[q.key] === "sim" ? String(a[`${q.key}_qual`] ?? "") : "");
      y -= 14;
    }
    page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.5, color: LINE });
    y -= 8;
  }
  const shorts = HEALTH_QUESTIONS.filter((x) => x.short);
  const colW = (W - 2 * M - 20) / 2;
  for (let i = 0; i < shorts.length; i += 2) {
    ensure(24);
    yesNo(shorts[i], M, colW);
    if (shorts[i + 1]) yesNo(shorts[i + 1], M + colW + 20, colW);
    y -= 16;
    page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.5, color: LINE });
    y -= 6;
  }
  y -= 8;

  // ---- Histórico estético
  section("Histórico estético");
  page.drawText("Métodos já utilizados:", { x: M, y, size: 10.5, font, color: INK });
  let mx = M + 125;
  const methods = (a.metodos as string[] | undefined) ?? [];
  for (const m of METHODS) {
    box(mx, y, methods.includes(m.key));
    page.drawText(m.label, { x: mx + 13, y, size: 10, font, color: INK });
    mx += 22 + font.widthOfTextAtSize(m.label, 10) + 12;
  }
  y -= 20;
  for (const q of AESTHETIC_QUESTIONS) {
    ensure(36);
    const n = yesNo(q, M, W - 2 * M);
    y -= 13 * n + 3;
    if (q.detail) {
      field(q.detail, a[q.key] === "sim" ? String(a[`${q.key}_qual`] ?? "") : "");
      y -= 14;
    }
    y -= 6;
  }
  y -= 6;

  // ---- Área
  section("Área a ser epilada");
  const nl = field("Região(ões)", String(a.regioes ?? ""));
  y -= 13 * nl + 6;
  page.drawText("Sensibilidade da pele:", { x: M, y, size: 10.5, font, color: INK });
  let sx = M + 125;
  for (const s of SENSITIVITY) {
    box(sx, y, a.sensibilidade === s.key);
    page.drawText(s.label, { x: sx + 13, y, size: 10, font, color: INK });
    sx += 70;
  }
  y -= 26;

  // ---- Orientações
  const gLines = GUIDELINES.map((g) => wrap(g.text, g.strong ? bold : font, 10, W - 2 * M - 40));
  const boxH = 46 + gLines.reduce((t, l) => t + l.length * 13 + 3, 0);
  ensure(boxH + 10);
  page.drawRectangle({ x: M, y: y - boxH + 14, width: W - 2 * M, height: boxH, color: rgb(0.995, 0.985, 0.96), borderColor: BROWN, borderWidth: 0.8 });
  page.drawRectangle({ x: M, y: y - 10, width: W - 2 * M, height: 24, color: BROWN });
  page.drawText("Orientações importantes", { x: M + 14, y: y - 2, size: 11.5, font: bold, color: rgb(1, 1, 1) });
  y -= 30;
  page.drawText("Muita atenção", { x: M + 14, y, size: 10.5, font: italic, color: BROWN });
  y -= 16;
  GUIDELINES.forEach((g, i) => {
    page.drawCircle({ x: M + 20, y: y + 3.2, size: 2, color: GOLD });
    gLines[i].forEach((l, j) => page.drawText(l, { x: M + 28, y: y - j * 13, size: 10, font: g.strong ? bold : font, color: INK }));
    y -= gLines[i].length * 13 + 3;
  });
  y -= 22;

  // ---- Termo
  ensure(130);
  section("Termo de responsabilidade");
  for (const l of wrap(termText(input.businessName), font, 10.5, W - 2 * M)) {
    page.drawText(l, { x: M, y, size: 10.5, font, color: INK });
    y -= 14;
  }
  y -= 8;
  box(M, y, true);
  page.drawText("Li e aceito o termo de responsabilidade.", { x: M + 14, y, size: 10, font: bold, color: INK });
  y -= 30;
  page.drawLine({ start: { x: M, y }, end: { x: M + 300, y }, thickness: 0.8, color: INK });
  page.drawText(safe(input.signedName), { x: M + 4, y: y + 5, size: 12, font: italic, color: INK });
  page.drawLine({ start: { x: W - M - 150, y }, end: { x: W - M, y }, thickness: 0.8, color: INK });
  page.drawText(fmt(input.signedAt), { x: W - M - 146, y: y + 5, size: 10.5, font, color: INK });
  y -= 13;
  page.drawText("Assinatura eletrônica da cliente (nome digitado no agendamento online)", { x: M, y, size: 8.5, font, color: MUTED });
  page.drawText("Data e hora", { x: W - M - 150, y, size: 8.5, font, color: MUTED });

  pages.forEach((p, i) => {
    const t = `Página ${i + 1} de ${pages.length}`;
    p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 9), y: 28, size: 9, font, color: GOLD });
    p.drawText(safe(`Documento gerado pelo sistema de agendamento · ${input.businessName}`), { x: M, y: 28, size: 8, font, color: MUTED });
  });
  return doc.save();
}

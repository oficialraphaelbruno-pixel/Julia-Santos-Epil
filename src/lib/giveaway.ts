/** Utilitários do sorteio (usados no servidor e no navegador). */
import { normalizeBrazilPhone } from "@/lib/phone";

export interface ParsedParticipant {
  name: string;
  contact: string;
  key: string;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Chave para não repetir a mesma pessoa: contato (se houver) ou nome, sem acento e minúsculo. */
export function participantKey(name: string, contact: string) {
  const c = contact.trim();
  if (c && !/[a-z@]/i.test(c) && c.replace(/\D/g, "").length >= 10) {
    const phone = normalizeBrazilPhone(c);
    if (phone) return phone;
  }
  const base = (contact.trim() || name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return base.replace(/^@+/, "@").replace(/[^a-z0-9@._+-]/g, "").slice(0, 250) || clean(name).toLowerCase().slice(0, 250);
}

/**
 * Lê a lista colada (uma pessoa por linha). Aceita "Nome", "@perfil", "Nome - @perfil",
 * "Nome; telefone", "Nome, telefone" e numeração no começo ("1. Ana"). Repetidas são ignoradas.
 */
export function parseParticipantList(text: string, max = 5000): { items: ParsedParticipant[]; duplicates: number; invalid: number } {
  const seen = new Set<string>();
  const items: ParsedParticipant[] = [];
  let duplicates = 0;
  let invalid = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = clean(raw.replace(/^\s*(?:\d{1,5}[.)\-:]\s+|[-•*]\s+)/, ""));
    if (!line) continue;
    let name = line;
    let contact = "";
    const parts = line.split(/\s+[-–—|]\s+|\s*[;\t]\s*|,\s+(?=[@+\d(])/);
    if (parts.length >= 2) {
      name = clean(parts[0]);
      contact = clean(parts.slice(1).join(" "));
    } else if (/^@[\w.]{2,40}$/.test(line)) {
      name = line;
      contact = line;
    } else {
      const m = line.match(/^(.*?)\s+(@[\w.]{2,40})$/);
      if (m) {
        name = clean(m[1]);
        contact = m[2];
      }
    }
    name = name.slice(0, 120);
    contact = contact.slice(0, 120);
    if (name.length < 1 || !/[\p{L}\d]/u.test(name)) {
      invalid++;
      continue;
    }
    const key = participantKey(name, contact);
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    items.push({ name, contact, key });
    if (items.length >= max) break;
  }
  return { items, duplicates, invalid };
}

/** Nome para mostrar ao vivo sem expor dados: "Ana Paula S." e contato parcialmente escondido. */
export function maskedName(name: string) {
  const parts = clean(name).split(" ").filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  const last = parts[parts.length - 1];
  const first = parts.slice(0, Math.min(2, parts.length - 1)).join(" ");
  return `${first} ${last[0]?.toUpperCase() ?? ""}.`;
}

export function maskedContact(contact: string) {
  const c = contact.trim();
  if (!c) return "";
  if (c.startsWith("@")) return c.length <= 4 ? c : `${c.slice(0, 3)}${"•".repeat(Math.min(5, c.length - 3))}`;
  const digits = c.replace(/\D/g, "");
  if (digits.length >= 8) return `(••) •••••-${digits.slice(-4)}`;
  return c.length <= 3 ? c : `${c.slice(0, 2)}•••`;
}

/** Destaques do vale-presente na página inicial: ligam e desligam sozinhos, todo ano. */
export const HOME_HIGHLIGHTS = [
  { key: "maes", from: "04-26", to: "05-09", title: "Dia das Mães", text: "Presenteie quem cuidou de você com um momento de cuidado." },
  { key: "namorados", from: "06-01", to: "06-12", title: "Dia dos Namorados", text: "Um presente para ela se sentir ainda mais especial." },
  { key: "natal", from: "12-04", to: "12-24", title: "Natal", text: "Neste Natal, dê de presente um tempo para ela." },
] as const;

/** Destaque do dia (chave AAAA-MM-DD no fuso do studio). */
export function highlightFor(dayKey: string) {
  const md = dayKey.slice(5);
  return HOME_HIGHLIGHTS.find((h) => md >= h.from && md <= h.to) ?? null;
}

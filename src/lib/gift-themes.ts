/** Temas visuais do vale-presente (site, e-mail e painel). */
export const GIFT_THEMES = {
  geral: { label: "Geral", emoji: "✨", bg: "#fbf3e4", accent: "#92702e", soft: "#f3e6cb", title: "Um presente especial para você" },
  natal: { label: "Natal", emoji: "🎄", bg: "#fdf1ee", accent: "#9b2c2c", soft: "#f6d9d3", title: "Feliz Natal! Um presente para você" },
  mulheres: { label: "Mês das Mulheres", emoji: "🌷", bg: "#fbf0fa", accent: "#8a3d7c", soft: "#f2d9ee", title: "Para uma mulher especial" },
  maes: { label: "Dia das Mães", emoji: "💐", bg: "#fdf0f4", accent: "#a3456b", soft: "#f6d6e2", title: "Para a melhor mãe do mundo" },
  namorados: { label: "Dia dos Namorados", emoji: "💝", bg: "#fdeff1", accent: "#b03a52", soft: "#f8d3db", title: "Com todo o carinho, para você" },
  aniversario: { label: "Aniversário", emoji: "🎂", bg: "#f7f2fd", accent: "#6b4fa3", soft: "#e6dcf6", title: "Feliz aniversário! Um presente para você" },
} as const;
export type GiftTheme = keyof typeof GIFT_THEMES;
export const GIFT_THEME_KEYS = Object.keys(GIFT_THEMES) as GiftTheme[];
/** Faixa do valor livre ("Outro valor"), em centavos. */
export const GIFT_CUSTOM_MIN_CENTS = 2000;
export const GIFT_CUSTOM_MAX_CENTS = 100000;

export function giftTheme(key: string | null | undefined) {
  return GIFT_THEMES[(key && key in GIFT_THEMES ? key : "geral") as GiftTheme];
}

import { giftTheme } from "@/lib/gift-themes";

/** Arte do cartão do vale-presente: flor de lótus do studio, moldura dupla e cores da ocasião. */
export function GiftCardArt({
  theme,
  label,
  to,
  from,
  message,
  children,
  testId,
}: {
  theme: string | null | undefined;
  label: string;
  to: string;
  from: string;
  message?: string | null;
  children?: React.ReactNode;
  testId?: string;
}) {
  const t = giftTheme(theme);
  return (
    <div className="rounded-3xl p-2 shadow-soft" style={{ background: t.soft, border: `2px solid ${t.accent}` }} data-testid={testId}>
      <div className="rounded-[1.25rem] bg-white/55 px-5 py-6 text-center" style={{ border: `1px solid ${t.accent}55` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/lotus.png" alt="" aria-hidden className="mx-auto h-auto w-36" />
        <p className="mt-3 text-xs uppercase tracking-[0.3em]" style={{ color: t.accent }}>
          {t.emoji} Vale-presente {t.emoji}
        </p>
        <p className="mt-2 font-display text-2xl text-ink">{label}</p>
        <p className="mt-2 text-[14px] text-ink/80">
          Para <b>{to}</b> · de <b>{from}</b>
        </p>
        {message ? <p className="mx-auto mt-3 max-w-md font-display text-[16px] italic text-ink/80">“{message}”</p> : null}
        {children}
      </div>
    </div>
  );
}

import { Gift } from "lucide-react";
import { cn } from "@/lib/utils";

/** Cartão de carimbos: N bolinhas (carimbadas ou não) + o presente no fim. */
export function LoyaltyStamps({
  required,
  stamps,
  rewardReady = false,
  size = "md",
  className,
}: {
  required: number;
  stamps: number;
  rewardReady?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const filled = Math.max(0, Math.min(required, stamps));
  const dot = size === "sm" ? "size-7 text-[13px]" : "size-10 text-base";
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label={`${filled} de ${required} carimbos`} data-testid="loyalty-stamps">
      {Array.from({ length: required }, (_, i) => (
        <span
          key={i}
          className={cn(
            "grid place-items-center rounded-full border-2 font-display",
            dot,
            i < filled ? "border-gold-dark bg-[linear-gradient(135deg,#c9a35f,#92702e)] text-white shadow-soft" : "border-dashed border-champagne/80 bg-white text-champagne",
          )}
          data-stamped={i < filled ? "true" : "false"}
        >
          {i < filled ? "✿" : i + 1}
        </span>
      ))}
      <span
        className={cn(
          "grid place-items-center rounded-full border-2",
          dot,
          rewardReady ? "animate-pulse border-emerald-600 bg-emerald-50 text-emerald-700" : "border-dashed border-line bg-ivory text-muted",
        )}
        title="Presente"
      >
        <Gift className={size === "sm" ? "size-3.5" : "size-4"} />
      </span>
    </div>
  );
}

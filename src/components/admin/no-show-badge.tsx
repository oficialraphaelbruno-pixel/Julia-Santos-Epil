"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { forgiveNoShowsAction } from "@/app/admin/actions/clients";

/** Aviso de faltas da cliente (+ "Perdoar faltas" para quem pode editar). */
export function NoShowBadge({ clientId, count, limit, canForgive }: { clientId: string; count: number; limit: number; canForgive: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (count < 1) return null;
  const blocked = limit > 0 && count >= limit;
  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-2xl px-4 py-2.5 text-[13.5px] ${blocked ? "bg-rose-50 text-rose-900" : "bg-amber-50 text-amber-900"}`}
      data-testid="noshow-badge"
    >
      <span>
        ⚠️ {count} falta{count === 1 ? "" : "s"}
        {blocked ? " · no site, só agenda com pagamento completo antecipado" : limit > 0 ? ` · com ${limit} faltas o site passa a exigir pagamento completo` : ""}
      </span>
      {canForgive ? (
        <button
          type="button"
          className="text-[13px] font-medium underline"
          disabled={pending}
          data-testid="noshow-forgive"
          onClick={() =>
            start(async () => {
              if (!confirm("Perdoar as faltas desta cliente? Ela volta a agendar pelo site só com o sinal.")) return;
              const r = await forgiveNoShowsAction(clientId);
              if (r.ok) {
                toast.success(r.message ?? "Pronto.");
                router.refresh();
              } else toast.error(r.error);
            })
          }
        >
          {pending ? <Loader2 className="inline size-3.5 animate-spin" /> : null} Perdoar faltas
        </button>
      ) : null}
    </div>
  );
}

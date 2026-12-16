"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, X } from "lucide-react";
import { removeWaitlistAction } from "@/app/admin/actions/waitlist";

export function WaitlistRemove({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[12.5px] text-muted hover:bg-ivory"
      disabled={pending}
      data-testid="waitlist-remove"
      onClick={() =>
        start(async () => {
          const r = await removeWaitlistAction(id);
          if (r.ok) {
            toast.success(r.message ?? "Removida.");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />} Remover
    </button>
  );
}

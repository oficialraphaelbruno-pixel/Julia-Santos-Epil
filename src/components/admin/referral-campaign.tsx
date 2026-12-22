"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Mail, Send } from "lucide-react";
import { sendReferralCampaignAction } from "@/app/admin/actions/referrals";
import { Button } from "@/components/ui/button";

export function ReferralCampaign({ pending: count }: { pending: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  function send(test: boolean) {
    if (!test && !window.confirm(`Enviar agora o e-mail de indicação para ${count} cliente(s)?`)) return;
    start(async () => {
      const r = await sendReferralCampaignAction(test);
      if (r.ok) toast.success(r.message ?? "Enviado.");
      else toast.error(r.error);
      router.refresh();
    });
  }
  return (
    <section className="card-premium mt-6 space-y-3 p-5 sm:p-6" data-testid="referral-campaign">
      <p className="font-display text-lg text-ink">Enviar o link para as clientes</p>
      <p className="text-[13.5px] text-muted">
        Cada cliente que já agendou e autorizou novidades recebe por e-mail o próprio link. No máximo um envio por mês para cada uma.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => send(true)} data-testid="referral-test">
          <Mail className="size-4" /> Mandar um teste para mim
        </Button>
        <Button type="button" disabled={busy || !count} onClick={() => send(false)} data-testid="referral-send">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Enviar para {count} {count === 1 ? "cliente" : "clientes"}
        </Button>
      </div>
    </section>
  );
}

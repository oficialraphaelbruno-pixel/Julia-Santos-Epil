"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, CheckCheck, CircleCheck, Loader2, Play, RotateCcw, UserX } from "lucide-react";
import { completeWithSettlementAction, setAppointmentStatusAction } from "@/app/admin/actions/appointments";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import type { AppointmentStatus } from "@/lib/constants";

export function AppointmentStatusActions({ id, status, remainingCents = 0 }: { id: string; status: AppointmentStatus; remainingCents?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [settleOpen, setSettleOpen] = useState(false);
  const settle = (settlement: "recebido" | "dispensado" | "depois", method: "pix" | "dinheiro" | "cartao_credito" | "cartao_debito" = "pix") =>
    start(async () => {
      const res = await completeWithSettlementAction({ appointmentId: id, settlement, method });
      if (res.ok) {
        toast.success(res.message ?? "Atendimento concluído.");
        setSettleOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });

  const run = (s: AppointmentStatus, msg: string, r?: string) =>
    start(async () => {
      const res = await setAppointmentStatusAction(id, s, r);
      if (res.ok) {
        toast.success(msg);
        setCancelOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });

  const active = status === "pending" || status === "confirmed" || status === "in_progress";

  return (
    <div className="flex flex-wrap gap-2">
      {pending ? <Loader2 className="size-5 animate-spin self-center text-gold" /> : null}
      {status === "pending" ? (
        <Button size="sm" onClick={() => run("confirmed", "Agendamento confirmado.")} disabled={pending} data-testid="btn-confirmar">
          <CircleCheck /> Confirmar
        </Button>
      ) : null}
      {status === "confirmed" || status === "pending" ? (
        <Button size="sm" variant="outline" onClick={() => run("in_progress", "Atendimento iniciado.")} disabled={pending}>
          <Play /> Iniciar atendimento
        </Button>
      ) : null}
      {active ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => (remainingCents > 0 ? setSettleOpen(true) : run("completed", "Atendimento concluído."))}
          disabled={pending}
          data-testid="btn-concluir"
        >
          <CheckCheck /> Concluir
        </Button>
      ) : null}
      {status === "confirmed" || status === "pending" ? (
        <Button size="sm" variant="ghost" onClick={() => run("no_show", "Falta registrada.")} disabled={pending}>
          <UserX /> Não compareceu
        </Button>
      ) : null}
      {active ? (
        <Button size="sm" variant="danger-outline" onClick={() => setCancelOpen(true)} disabled={pending} data-testid="btn-cancelar">
          <Ban /> Cancelar
        </Button>
      ) : null}
      {status === "cancelled" || status === "no_show" || status === "completed" ? (
        <Button size="sm" variant="ghost" onClick={() => run("confirmed", "Agendamento reativado.")} disabled={pending}>
          <RotateCcw /> Reativar
        </Button>
      ) : null}

      <Dialog open={settleOpen} onOpenChange={setSettleOpen}>
        <DialogContent title="Concluir atendimento" description={`Falta receber ${formatMoney(remainingCents)}. A cliente pagou o restante?`}>
          <div className="space-y-2" data-testid="settle-dialog">
            <p className="text-[13px] font-medium text-ink">Sim, recebi {formatMoney(remainingCents)}:</p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["pix", "No Pix"],
                  ["dinheiro", "Em dinheiro"],
                  ["cartao_debito", "Cartão de débito"],
                  ["cartao_credito", "Cartão de crédito"],
                ] as const
              ).map(([m, label]) => (
                <Button key={m} variant="outline" disabled={pending} onClick={() => settle("recebido", m)} data-testid={`settle-${m}`}>
                  {label}
                </Button>
              ))}
            </div>
            <div className="border-t border-line/70 pt-3">
              <Button variant="outline" className="w-full" disabled={pending} onClick={() => settle("dispensado")} data-testid="settle-dispensado">
                Não pagou: dispensei o restante (cortesia/acerto)
              </Button>
              <p className="mt-1 text-[12px] text-muted">O atendimento fica quitado, mas nada entra no caixa.</p>
            </div>
            <div>
              <Button variant="ghost" className="w-full" disabled={pending} onClick={() => settle("depois")} data-testid="settle-depois">
                Vai pagar depois (fica “a receber”)
              </Button>
            </div>
            <p className="text-[12px] text-muted">No cartão de crédito parcelado ou pelo link, registre pelo botão “Registrar pagamento” para a taxa ficar certa.</p>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent title="Cancelar agendamento" description="O horário será liberado na agenda.">
          <Textarea rows={3} placeholder="Motivo (opcional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          <div className="mt-4 flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setCancelOpen(false)}>
              Voltar
            </Button>
            <Button variant="danger" className="flex-1" disabled={pending} onClick={() => run("cancelled", "Agendamento cancelado.", reason)} data-testid="btn-confirmar-cancelamento">
              Confirmar cancelamento
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

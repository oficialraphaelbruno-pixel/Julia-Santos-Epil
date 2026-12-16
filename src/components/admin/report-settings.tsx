"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Send } from "lucide-react";
import { saveReportEmailsAction, sendReportNowAction } from "@/app/admin/actions/report";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";

export function ReportSettings({ emails, month, monthLabel }: { emails: string[]; month: string; monthLabel: string }) {
  const router = useRouter();
  const [text, setText] = useState(emails.join("\n"));
  const [pending, start] = useTransition();
  const [sending, startSend] = useTransition();
  return (
    <div className="card-premium space-y-4 p-5 sm:p-6" data-testid="report-settings">
      <Field label="Quem recebe o resumo todo dia 1º" htmlFor="rep-emails" hint="Um e-mail por linha (até 5).">
        <Textarea id="rep-emails" rows={3} value={text} onChange={(e) => setText(e.target.value)} data-sensitive data-testid="report-emails" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={pending}
          data-testid="report-save"
          onClick={() =>
            start(async () => {
              const r = await saveReportEmailsAction(text.split(/[\n,;]+/).map((e) => e.trim()).filter(Boolean));
              if (r.ok) {
                toast.success(r.message ?? "Salvo.");
                router.refresh();
              } else toast.error(r.error);
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : null} Salvar e-mails
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={sending}
          data-testid="report-send"
          onClick={() =>
            startSend(async () => {
              if (!confirm(`Enviar agora o resumo de ${monthLabel} para os e-mails salvos?`)) return;
              const r = await sendReportNowAction(month);
              if (r.ok) toast.success(r.message ?? "Enviado.");
              else toast.error(r.error);
            })
          }
        >
          {sending ? <Loader2 className="animate-spin" /> : <Send />} Enviar o resumo de {monthLabel} agora
        </Button>
      </div>
    </div>
  );
}

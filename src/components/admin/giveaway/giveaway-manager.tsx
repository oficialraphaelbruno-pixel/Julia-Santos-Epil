"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, Download, Loader2, PlayCircle, Save, Search, Sparkles, Trash2, UserPlus, Users, Wand2 } from "lucide-react";
import {
  addParticipantsFromTextAction,
  clearParticipantsAction,
  createGiveawayAction,
  deleteGiveawayAction,
  disqualifyAction,
  generatePromoAction,
  generateResultTextAction,
  generateRulesAction,
  importClientsAction,
  removeParticipantAction,
  saveGiveawayAction,
  type GiveawayInput,
} from "@/app/admin/actions/giveaways";
import { ImageUpload } from "@/components/admin/image-upload";
import { CopyButton } from "@/components/ui/copy-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { GiveawayStage, type StageParticipant } from "@/components/admin/giveaway/giveaway-stage";
import { cn } from "@/lib/utils";

export function NewGiveawayForm({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createGiveawayAction(title);
          if (r.ok && r.data) router.push(`/admin/sorteios/${r.data.id}`);
          else if (!r.ok) toast.error(r.error);
        });
      }}
    >
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Sorteio de Natal 🎄" maxLength={120} disabled={disabled} aria-label="Nome do sorteio" data-testid="sorteio-novo-nome" />
      <Button type="submit" disabled={pending || disabled || title.trim().length < 3} data-testid="sorteio-criar">
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />} Criar sorteio
      </Button>
    </form>
  );
}

export interface GiveawayData {
  id: string;
  title: string;
  prize: string;
  how_to_join: string;
  rules: string;
  art_url: string | null;
  draw_date: string;
  draw_time: string;
  winners_count: number;
  promo_text: string;
  result_text: string;
}

function AIButton({ onClick, pending, testid, children }: { onClick: () => void; pending: boolean; testid: string; children: React.ReactNode }) {
  return (
    <Button type="button" size="sm" variant="soft" onClick={onClick} disabled={pending} data-testid={testid}>
      {pending ? <Loader2 className="animate-spin" /> : <Wand2 />} {children}
    </Button>
  );
}

export function GiveawayEditor({ data, canEdit, aiReady, drawn }: { data: GiveawayData; canEdit: boolean; aiReady: boolean; drawn: boolean }) {
  const router = useRouter();
  const [f, setF] = useState<GiveawayData>(data);
  const [dirty, setDirty] = useState(false);
  const [saving, startSave] = useTransition();
  const [ai, setAi] = useState<"" | "rules" | "promo" | "result">("");
  const set = <K extends keyof GiveawayData>(k: K, v: GiveawayData[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };

  const save = (silent = false) =>
    new Promise<boolean>((resolve) =>
      startSave(async () => {
        const input: GiveawayInput = { ...f, art_url: f.art_url || null };
        const r = await saveGiveawayAction(f.id, input);
        if (r.ok) {
          setDirty(false);
          if (!silent) toast.success(r.message ?? "Salvo.");
          router.refresh();
        } else toast.error(r.error);
        resolve(r.ok);
      }),
    );

  const runAI = async (kind: "rules" | "promo" | "result") => {
    if (!aiReady) {
      toast.error("A chave da OpenAI não está configurada na Vercel.");
      return;
    }
    if (dirty && !(await save(true))) return;
    setAi(kind);
    const r = kind === "rules" ? await generateRulesAction(f.id) : kind === "promo" ? await generatePromoAction(f.id) : await generateResultTextAction(f.id);
    setAi("");
    if (!r.ok || !r.data) {
      toast.error(r.ok ? "Falha ao gerar." : r.error);
      return;
    }
    const text = "rules" in r.data ? (r.data as { rules: string }).rules : (r.data as { text: string }).text;
    set(kind === "rules" ? "rules" : kind === "promo" ? "promo_text" : "result_text", text);
    toast.success("Texto gerado. Revise, ajuste o que precisar e clique em Salvar.");
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-4">
          <Field label="Nome do sorteio" htmlFor="g-title">
            <Input id="g-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} disabled={!canEdit} />
          </Field>
          <Field label="Prêmio" htmlFor="g-prize" hint="Ex.: 1 sessão de depilação de virilha completa + kit pós-depilação">
            <Input id="g-prize" value={f.prize} onChange={(e) => set("prize", e.target.value)} maxLength={300} disabled={!canEdit} data-testid="sorteio-premio" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Data do sorteio" htmlFor="g-date">
              <Input id="g-date" type="date" value={f.draw_date} onChange={(e) => set("draw_date", e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label="Horário" htmlFor="g-time">
              <Input id="g-time" type="time" value={f.draw_time} onChange={(e) => set("draw_time", e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label="Nº de ganhadoras" htmlFor="g-count">
              <Input
                id="g-count"
                type="number"
                min={1}
                max={20}
                value={f.winners_count}
                onChange={(e) => set("winners_count", Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
                disabled={!canEdit}
                data-testid="sorteio-qtd"
              />
            </Field>
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink/80">Arte oficial</p>
          <ImageUpload value={f.art_url} onChange={(url) => set("art_url", url)} kind="sorteio" aspect="aspect-square" label="Enviar arte" />
          <p className="mt-1.5 max-w-[16rem] text-[12px] text-muted">Aparece na tela do sorteio.</p>
        </div>
      </div>

      <Field label="Como participar" htmlFor="g-join" hint="Escreva do seu jeito; a IA usa isso para montar o regulamento e a divulgação.">
        <Textarea
          id="g-join"
          value={f.how_to_join}
          onChange={(e) => set("how_to_join", e.target.value)}
          maxLength={1500}
          placeholder="Ex.: seguir @juliasantosepil, curtir o post e marcar 2 amigas nos comentários. Vale até 20/12."
          disabled={!canEdit}
          data-testid="sorteio-como"
        />
      </Field>

      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-ink/80">Regulamento</p>
          {canEdit ? (
            <AIButton onClick={() => runAI("rules")} pending={ai === "rules"} testid="sorteio-ia-regulamento">
              Gerar com IA
            </AIButton>
          ) : null}
        </div>
        <Textarea value={f.rules} onChange={(e) => set("rules", e.target.value)} maxLength={8000} className="min-h-56" disabled={!canEdit} data-testid="sorteio-regulamento" />
        <p className="mt-1.5 text-[12px] text-muted">
          A IA não inventa dados: o que faltar aparece entre [colchetes] para você completar. Sorteios promocionais podem exigir autorização (Lei 5.768/71). Na
          dúvida, confirme com seu contador ou advogado.
        </p>
      </div>

      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-ink/80">Texto de divulgação (Instagram e WhatsApp)</p>
          <div className="flex gap-2">
            {f.promo_text ? <CopyButton value={f.promo_text} label="Copiar" successMessage="Texto copiado!" size="sm" variant="ghost" /> : null}
            {canEdit ? (
              <AIButton onClick={() => runAI("promo")} pending={ai === "promo"} testid="sorteio-ia-divulgacao">
                Gerar com IA
              </AIButton>
            ) : null}
          </div>
        </div>
        <Textarea value={f.promo_text} onChange={(e) => set("promo_text", e.target.value)} maxLength={3000} className="min-h-40" disabled={!canEdit} data-testid="sorteio-divulgacao" />
      </div>

      {drawn ? (
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-ink/80">Anúncio do resultado</p>
            <div className="flex gap-2">
              {f.result_text ? <CopyButton value={f.result_text} label="Copiar" successMessage="Texto copiado!" size="sm" variant="ghost" /> : null}
              {canEdit ? (
                <AIButton onClick={() => runAI("result")} pending={ai === "result"} testid="sorteio-ia-resultado">
                  Gerar com IA
                </AIButton>
              ) : null}
            </div>
          </div>
          <Textarea value={f.result_text} onChange={(e) => set("result_text", e.target.value)} maxLength={3000} className="min-h-32" disabled={!canEdit} data-testid="sorteio-resultado-texto" />
        </div>
      ) : null}

      {canEdit ? (
        <div className="sticky bottom-20 z-10 flex justify-end lg:bottom-4">
          <Button type="submit" disabled={saving || !dirty} data-testid="sorteio-salvar" className={cn(dirty && "ring-4 ring-champagne/30")}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} {dirty ? "Salvar alterações" : "Salvo"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export interface ParticipantRow {
  id: string;
  name: string;
  contact: string;
  fromClient: boolean;
}

export function ParticipantsPanel({ giveawayId, rows, locked, canEdit }: { giveawayId: string; rows: ParticipantRow[]; locked: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [onlyMkt, setOnlyMkt] = useState(false);
  const [pending, start] = useTransition();
  const editable = canEdit && !locked;

  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? "Feito.");
        after?.();
        router.refresh();
      } else toast.error(r.error);
    });

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? rows.filter((r) => r.name.toLowerCase().includes(term) || r.contact.toLowerCase().includes(term)) : rows;
  }, [rows, q]);

  const exportCsv = () => {
    const csv = ["nome;contato", ...rows.map((r) => `"${r.name.replace(/"/g, '""')}";"${r.contact.replace(/"/g, '""')}"`)].join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "participantes-sorteio.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {locked ? (
        <p className="rounded-xl bg-ivory p-3 text-[13px] text-ink/80">🔒 O sorteio já foi realizado: a lista ficou travada para garantir a transparência.</p>
      ) : null}
      {editable ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-line p-4">
            <p className="font-medium">Colar lista</p>
            <p className="mb-2 mt-0.5 text-[12.5px] text-muted">
              Uma pessoa por linha: <code>Nome</code>, <code>@perfil</code> ou <code>Nome - @perfil</code> (ex.: quem comentou no post). Repetidas são ignoradas.
            </p>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"Ana Paula - @anapaula\nBeatriz Souza - @bia.souza\n@carol_m"}
              className="min-h-32 font-mono text-[13px]"
              data-testid="sorteio-lista"
            />
            <Button size="sm" className="mt-2" disabled={pending || !text.trim()} onClick={() => run(() => addParticipantsFromTextAction(giveawayId, text), () => setText(""))} data-testid="sorteio-adicionar">
              {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Adicionar
            </Button>
          </div>
          <div className="rounded-2xl border border-line p-4">
            <p className="font-medium">Importar clientes atendidas</p>
            <p className="mb-2 mt-0.5 text-[12.5px] text-muted">Clientes com atendimento concluído no período (ex.: sorteio de fidelidade do mês).</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="De" htmlFor="imp-from">
                <Input id="imp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="Até" htmlFor="imp-to">
                <Input id="imp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
            <label className="mt-3 flex items-center justify-between gap-3 text-[13.5px]">
              Só quem aceitou receber novidades
              <Switch checked={onlyMkt} onCheckedChange={setOnlyMkt} aria-label="Só quem aceitou receber novidades" />
            </label>
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              disabled={pending || !from || !to}
              onClick={() => run(() => importClientsAction(giveawayId, { from, to, onlyMarketing: onlyMkt }))}
              data-testid="sorteio-importar"
            >
              <Users /> Importar clientes
            </Button>
          </div>
        </div>
      ) : null}

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium" data-testid="sorteio-contagem">
            {rows.length} participante{rows.length === 1 ? "" : "s"}
          </p>
          <div className="flex flex-wrap gap-2">
            {rows.length ? (
              <Button size="sm" variant="ghost" onClick={exportCsv}>
                <Download /> Baixar lista
              </Button>
            ) : null}
            {editable && rows.length ? (
              <Button size="sm" variant="danger-outline" disabled={pending} onClick={() => confirm("Remover TODAS as participantes da lista?") && run(() => clearParticipantsAction(giveawayId))}>
                <Trash2 /> Limpar lista
              </Button>
            ) : null}
          </div>
        </div>
        {rows.length > 8 ? (
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar participante" className="pl-10" aria-label="Buscar participante" />
          </div>
        ) : null}
        {rows.length ? (
          <ul className="max-h-[420px] divide-y divide-line/60 overflow-y-auto rounded-2xl border border-line" data-testid="sorteio-participantes">
            {filtered.slice(0, 300).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[14px]">
                <span className="min-w-0">
                  <span className="block truncate">{r.name}</span>
                  {r.contact ? <span className="block truncate text-[12.5px] text-muted">{r.contact}{r.fromClient ? " · cliente" : ""}</span> : null}
                </span>
                {editable ? (
                  <button type="button" onClick={() => run(() => removeParticipantAction(giveawayId, r.id))} className="rounded-full p-2 text-ink/40 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remover ${r.name}`}>
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </li>
            ))}
            {filtered.length > 300 ? <li className="px-4 py-2.5 text-[13px] text-muted">… e mais {filtered.length - 300}. Use a busca para encontrar alguém.</li> : null}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-6 text-center text-[14px] text-muted">Nenhuma participante ainda.</p>
        )}
      </div>
    </div>
  );
}

export interface ResultRow {
  id: string;
  position: number;
  status: "valida" | "desclassificada";
  reason: string | null;
  name: string;
  contact: string;
  whatsapp: string | null;
}

export function DrawPanel({
  giveaway,
  businessName,
  participants,
  results,
  audit,
  canEdit,
}: {
  giveaway: { id: string; title: string; prize: string; art_url: string | null; winners_count: number };
  businessName: string;
  participants: StageParticipant[];
  results: ResultRow[];
  audit: { when: string; count: number; hash: string } | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<null | "normal" | "suplente">(null);
  const [pending, start] = useTransition();
  const valid = results.filter((r) => r.status === "valida").length;
  const missing = Math.max(0, giveaway.winners_count - valid);
  const left = participants.length - results.length;

  return (
    <div className="space-y-4">
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          {results.length === 0 || (results.length < giveaway.winners_count && left > 0) ? (
            <Button size="lg" onClick={() => setStage("normal")} disabled={!participants.length} data-testid="sorteio-abrir-palco">
              <PlayCircle /> {results.length ? "Continuar sorteio" : "Abrir tela do sorteio"}
            </Button>
          ) : null}
          {results.length >= giveaway.winners_count && missing > 0 && left > 0 ? (
            <Button size="lg" onClick={() => setStage("suplente")} data-testid="sorteio-suplente">
              <Sparkles /> Sortear suplente
            </Button>
          ) : null}
          {!participants.length ? <p className="text-[13px] text-muted">Adicione participantes para liberar o sorteio.</p> : null}
          {participants.length && !results.length ? (
            <p className="text-[13px] text-muted">Abre em tela cheia, com a arte e a animação. Ótimo para live ou gravação de tela.</p>
          ) : null}
        </div>
      ) : null}

      {results.length ? (
        <ul className="divide-y divide-line/60 rounded-2xl border border-line" data-testid="sorteio-resultados">
          {results.map((r) => (
            <li key={r.id} className={cn("flex flex-wrap items-center justify-between gap-3 px-4 py-3", r.status === "desclassificada" && "opacity-60")}>
              <span className="min-w-0">
                <span className="block text-[12px] uppercase tracking-wide text-gold-deep">
                  {r.position}ª sorteada {r.status === "desclassificada" ? `· desclassificada${r.reason ? ` (${r.reason})` : ""}` : ""}
                </span>
                <span className={cn("block font-display text-[18px]", r.status === "desclassificada" && "line-through")}>{r.name}</span>
                {r.contact ? <span className="block text-[13px] text-muted">{r.contact}</span> : null}
              </span>
              <span className="flex flex-wrap gap-2">
                {r.whatsapp && r.status === "valida" ? (
                  <Button size="sm" variant="whatsapp" asChild>
                    <a href={r.whatsapp} target="_blank" rel="noopener noreferrer">
                      WhatsApp
                    </a>
                  </Button>
                ) : null}
                {canEdit && r.status === "valida" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      const reason = prompt("Motivo da desclassificação (ex.: não respondeu em 48h):", "Não respondeu no prazo");
                      if (reason === null) return;
                      start(async () => {
                        const res = await disqualifyAction(giveaway.id, r.id, reason);
                        if (res.ok) {
                          toast.success(res.message ?? "Feito.");
                          router.refresh();
                        } else toast.error(res.error);
                      });
                    }}
                  >
                    <Ban /> Desclassificar
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {audit ? (
        <p className="text-[12.5px] text-muted" data-testid="sorteio-auditoria">
          Sorteio realizado em {audit.when} entre {audit.count} participantes · código de conferência <code className="font-mono">{audit.hash.slice(0, 12)}</code>
        </p>
      ) : null}

      {stage ? (
        <GiveawayStage
          giveawayId={giveaway.id}
          title={giveaway.title}
          prize={giveaway.prize}
          artUrl={giveaway.art_url}
          businessName={businessName}
          participants={participants}
          totalParticipants={participants.length}
          alreadyDrawn={results.length}
          winnersTarget={giveaway.winners_count}
          substitute={stage === "suplente"}
          onClose={() => {
            setStage(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

export function DeleteGiveawayButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="danger-outline"
      disabled={pending}
      onClick={() =>
        confirm("Excluir este sorteio, a lista de participantes e o resultado?") &&
        start(async () => {
          const r = await deleteGiveawayAction(id);
          if (r.ok) {
            toast.success(r.message ?? "Excluído.");
            router.push("/admin/sorteios");
          } else toast.error(r.error);
        })
      }
    >
      <Trash2 /> Excluir sorteio
    </Button>
  );
}

"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  CheckCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  Link2,
  Loader2,
  MessageCircleQuestion,
  Pencil,
  PencilLine,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteFaqItemAction,
  dismissAssistantQuestionAction,
  generateFaqSuggestionsAction,
  moveFaqItemAction,
  publishAllFaqSuggestionsAction,
  publishFaqSuggestionAction,
  saveFaqItemAction,
  setFaqPublishedAction,
} from "@/app/admin/actions/assistant";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { FAQ_CATEGORIES, FAQ_CATEGORY_LABEL, type FaqCategory, type FaqItem } from "@/lib/faq-content";
import { FAQ_LINK_KEYS, FAQ_LINK_LABEL, isFaqLinkKey, type FaqLinkKey } from "@/lib/faq-links";

export interface UnansweredQuestion {
  id: number;
  question: string;
  when: string;
  suggestion: {
    status: "pronta" | "precisa_info" | "fora_do_tema";
    category: FaqCategory;
    question: string;
    answer: string;
    link: FaqLinkKey | null;
    missing: string | null;
  } | null;
}

type Draft = { id?: string; category: FaqCategory; question: string; answer: string; published: boolean; linkKey?: FaqLinkKey | null; fromLog?: number };

const STATUS_UI = {
  pronta: { label: "Pronta para publicar", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200", icon: CheckCircle2 },
  precisa_info: { label: "Precisa de uma informação sua", cls: "bg-amber-50 text-amber-800 ring-amber-200", icon: PencilLine },
  fora_do_tema: { label: "Fora do assunto do studio", cls: "bg-zinc-100 text-zinc-600 ring-zinc-200", icon: Ban },
} as const;

export function FaqManager({
  items,
  unanswered,
  canEdit,
  aiAvailable = false,
}: {
  items: FaqItem[];
  unanswered: UnansweredQuestion[];
  canEdit: boolean;
  aiAvailable?: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const run = (key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      setBusy(key);
      const r = await fn();
      setBusy(null);
      if (r.ok) {
        if (r.message) toast.success(r.message);
        router.refresh();
      } else toast.error(r.error);
    });

  const withoutSuggestion = unanswered.filter((u) => !u.suggestion).length;
  const ready = unanswered.filter((u) => u.suggestion?.status === "pronta").length;

  return (
    <div className="space-y-8">
      {unanswered.length ? (
        <div className="card-premium p-5 sm:p-6" data-testid="unanswered">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-display text-lg text-ink">
                <MessageCircleQuestion className="size-5 text-gold" /> Perguntas que a assistente não soube responder
              </p>
              <p className="mt-1 max-w-2xl text-[13px] text-muted">
                A IA lê tudo o que está cadastrado (procedimentos, cuidados, pagamento, cupons, FAQ) e prepara a resposta com um link de apoio. Confira e publique com um
                clique: a resposta entra na página Dúvidas e a assistente passa a saber. Nada é inventado: quando falta informação, ela avisa o que você precisa
                completar. A lista mostra os últimos 30 dias.
              </p>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                {aiAvailable && withoutSuggestion ? (
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run("gerar", () => generateFaqSuggestionsAction())} data-testid="gerar-sugestoes">
                    {busy === "gerar" ? <Loader2 className="animate-spin" /> : <Sparkles />} Sugerir respostas com IA ({withoutSuggestion})
                  </Button>
                ) : null}
                {ready > 1 ? (
                  <Button size="sm" disabled={pending} onClick={() => run("todas", () => publishAllFaqSuggestionsAction())} data-testid="publicar-todas">
                    {busy === "todas" ? <Loader2 className="animate-spin" /> : <CheckCheck />} Publicar todas as prontas ({ready})
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
          <ul className="mt-4 divide-y divide-line/70">
            {unanswered.map((u) => {
              const s = u.suggestion;
              const ui = s ? STATUS_UI[s.status] : null;
              return (
                <li key={u.id} className="py-4 text-sm" data-testid="unanswered-item">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-ink">“{u.question}”</p>
                      <p className="text-[12px] text-muted">{u.when}</p>
                    </div>
                    {canEdit ? (
                      <Button size="icon" variant="ghost" aria-label="Remover da lista" onClick={() => run(`x${u.id}`, () => dismissAssistantQuestionAction(u.id))} disabled={pending}>
                        <X />
                      </Button>
                    ) : null}
                  </div>

                  {s && ui ? (
                    <div className="mt-3 rounded-2xl border border-line bg-ivory/60 p-4" data-testid="sugestao">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className={ui.cls} data-testid="sugestao-status">
                          <ui.icon className="mr-1 size-3.5" /> {ui.label}
                        </Badge>
                        <span className="flex items-center gap-1 text-[12px] text-muted">
                          <Sparkles className="size-3.5 text-gold" /> Sugestão da IA · {FAQ_CATEGORY_LABEL[s.category]}
                        </span>
                      </div>
                      {s.status !== "fora_do_tema" ? (
                        <>
                          <p className="mt-3 font-medium text-ink" data-testid="sugestao-pergunta">
                            {s.question}
                          </p>
                          <p className="mt-1 whitespace-pre-line text-[13.5px] leading-relaxed text-ink/80" data-testid="sugestao-resposta">
                            {s.answer}
                          </p>
                          {s.link ? (
                            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-champagne/70 bg-white px-3 py-1 text-[12.5px] font-medium text-gold-dark" data-testid="sugestao-link">
                              <Link2 className="size-3.5" /> Link de apoio: {FAQ_LINK_LABEL[s.link]}
                            </p>
                          ) : null}
                          {s.status === "precisa_info" && s.missing ? (
                            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900" data-testid="sugestao-falta">
                              <b>O que falta:</b> {s.missing}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <p className="mt-2 text-[13px] text-muted">Parece um teste ou um assunto fora do studio. Você pode só remover da lista.</p>
                      )}
                      {canEdit ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {s.status === "pronta" ? (
                            <Button size="sm" disabled={pending} onClick={() => run(`p${u.id}`, () => publishFaqSuggestionAction(u.id))} data-testid="publicar-sugestao">
                              {busy === `p${u.id}` ? <Loader2 className="animate-spin" /> : <Check />} Publicar no FAQ
                            </Button>
                          ) : null}
                          {s.status !== "fora_do_tema" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setDraft({ category: s.category, question: s.question, answer: s.answer, published: true, linkKey: s.link, fromLog: u.id })
                              }
                              data-testid="editar-sugestao"
                            >
                              <Pencil /> {s.status === "pronta" ? "Editar antes" : "Completar e publicar"}
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(`x${u.id}`, () => dismissAssistantQuestionAction(u.id))}>
                              <X /> Remover da lista
                            </Button>
                          )}
                          {aiAvailable ? (
                            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(`g${u.id}`, () => generateFaqSuggestionsAction([u.id]))} data-testid="refazer-sugestao">
                              {busy === `g${u.id}` ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sugerir de novo
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : canEdit ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {aiAvailable ? (
                        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(`g${u.id}`, () => generateFaqSuggestionsAction([u.id]))} data-testid="sugerir-uma">
                          {busy === `g${u.id}` ? <Loader2 className="animate-spin" /> : <Sparkles />} Sugerir resposta com IA
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDraft({ category: "outros", question: u.question.slice(0, 200), answer: "", published: true, fromLog: u.id })}
                        data-testid="responder-pergunta"
                      >
                        <Plus /> Responder eu mesma
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-display text-xl text-ink">Perguntas escritas por você</p>
            <p className="text-[13px] text-muted">Aparecem na página Dúvidas e a assistente usa como base.</p>
          </div>
          {canEdit ? (
            <Button onClick={() => setDraft({ category: "outros", question: "", answer: "", published: true })} data-testid="nova-pergunta">
              <Plus /> Nova pergunta
            </Button>
          ) : null}
        </div>

        {items.length === 0 ? (
          <EmptyState icon={<HelpCircle />} title="Nenhuma pergunta escrita ainda" description="As respostas automáticas abaixo já aparecem no site. Adicione aqui outras dúvidas que as clientes costumam ter." />
        ) : (
          <div className="space-y-6" data-testid="faq-list">
            {FAQ_CATEGORIES.map((c) => {
              const list = items.filter((i) => i.category === c.key);
              if (!list.length) return null;
              return (
                <div key={c.key}>
                  <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.16em] text-gold-dark">{c.label}</p>
                  <ul className="card-premium divide-y divide-line/70 overflow-hidden">
                    {list.map((f, idx) => (
                      <li key={f.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5 sm:px-5" data-testid={`faq-row-${f.question}`}>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-ink">
                            {f.question}{" "}
                            {!f.published ? <Badge className="ml-1 bg-zinc-100 text-zinc-600 ring-zinc-200">Escondida</Badge> : null}
                          </p>
                          <p className="mt-1 line-clamp-2 whitespace-pre-line text-[13px] text-muted">{f.answer}</p>
                          {isFaqLinkKey(f.link_key) ? (
                            <p className="mt-1 inline-flex items-center gap-1 text-[12px] text-gold-dark">
                              <Link2 className="size-3" /> {FAQ_LINK_LABEL[f.link_key]}
                            </p>
                          ) : null}
                        </div>
                        {canEdit ? (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <Button size="icon" variant="ghost" aria-label="Subir" disabled={pending || idx === 0} onClick={() => run(`u${f.id}`, () => moveFaqItemAction(f.id, "up"))}>
                              <ArrowUp />
                            </Button>
                            <Button size="icon" variant="ghost" aria-label="Descer" disabled={pending || idx === list.length - 1} onClick={() => run(`d${f.id}`, () => moveFaqItemAction(f.id, "down"))}>
                              <ArrowDown />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={f.published ? "Esconder do site" : "Publicar no site"}
                              disabled={pending}
                              onClick={() => run(`v${f.id}`, () => setFaqPublishedAction(f.id, !f.published))}
                            >
                              {f.published ? <EyeOff /> : <Eye />}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="Editar"
                              onClick={() => setDraft({ id: f.id, category: f.category, question: f.question, answer: f.answer, published: f.published, linkKey: isFaqLinkKey(f.link_key) ? f.link_key : null })}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="Excluir"
                              disabled={pending}
                              onClick={() => {
                                if (confirm("Excluir esta pergunta?")) run(`del${f.id}`, () => deleteFaqItemAction(f.id));
                              }}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={draft !== null} onOpenChange={(v) => !v && setDraft(null)}>
        <DialogContent title={draft?.id ? "Editar pergunta" : "Nova pergunta"} description="Escreva do jeito que você responderia para uma cliente.">
          {draft ? <FaqForm draft={draft} onDone={() => setDraft(null)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FaqForm({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const router = useRouter();
  const [category, setCategory] = useState<FaqCategory>(draft.category);
  const [question, setQuestion] = useState(draft.question);
  const [answer, setAnswer] = useState(draft.answer);
  const [published, setPublished] = useState(draft.published);
  const [linkKey, setLinkKey] = useState<FaqLinkKey | "">(draft.linkKey ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4 overflow-y-auto px-6 py-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          if (/\[COMPLETAR/i.test(answer)) {
            setErrors({ answer: "Complete os trechos marcados com [COMPLETAR]" });
            toast.error("Complete os trechos marcados com [COMPLETAR].");
            return;
          }
          const r = await saveFaqItemAction({ id: draft.id ?? null, category, question, answer, published, linkKey: linkKey || null });
          if (r.ok) {
            if (draft.fromLog) await dismissAssistantQuestionAction(draft.fromLog);
            toast.success(r.message ?? "Salvo.");
            router.refresh();
            onDone();
          } else {
            setErrors(r.fieldErrors ?? {});
            toast.error(r.error);
          }
        });
      }}
    >
      <Field label="Assunto" htmlFor="faq-cat">
        <Select id="faq-cat" value={category} onChange={(e) => setCategory(e.target.value as FaqCategory)}>
          {FAQ_CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {FAQ_CATEGORY_LABEL[c.key]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Pergunta" htmlFor="faq-q" error={errors.question}>
        <Input id="faq-q" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={200} placeholder="Ex.: Posso fazer epilação menstruada?" />
      </Field>
      <Field label="Resposta" htmlFor="faq-a" error={errors.answer}>
        <Textarea id="faq-a" rows={7} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={3000} />
      </Field>
      {/\[COMPLETAR/i.test(answer) ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">Troque os trechos [COMPLETAR: ...] pela informação certa antes de salvar.</p>
      ) : null}
      <Field label="Link de apoio (opcional)" htmlFor="faq-link" hint="Aparece como botão embaixo da resposta e a assistente também envia.">
        <Select id="faq-link" value={linkKey} onChange={(e) => setLinkKey(e.target.value as FaqLinkKey | "")} data-testid="faq-link">
          <option value="">Sem link</option>
          {FAQ_LINK_KEYS.map((k) => (
            <option key={k} value={k}>
              {FAQ_LINK_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <label className="flex items-center justify-between gap-3 rounded-2xl bg-ivory p-3 text-sm">
        <span className="text-ink">Mostrar no site e para a assistente</span>
        <Switch checked={published} onCheckedChange={setPublished} aria-label="Publicada" />
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending} data-testid="salvar-pergunta">
          {pending ? <Loader2 className="animate-spin" /> : null} Salvar
        </Button>
      </div>
    </form>
  );
}

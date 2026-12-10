"use client";

import { Fragment, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { Loader2, Send, Sparkles, Trash2 } from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";
import { askAnalystAction } from "@/app/admin/actions/analyst";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Quais clientes fazem aniversário no mês que vem?",
  "No meu banco entrou um valor diferente do painel este mês. Me ajude a achar a diferença.",
  "Faça um relatório completo do financeiro deste mês.",
  "Quais atendimentos concluídos estão sem pagamento registrado?",
  "Quais procedimentos mais venderam nos últimos 90 dias?",
  "Quais clientes estão sumidas há mais de 60 dias?",
];

/** Negrito (**texto**) dentro de uma linha. */
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  );
}

/** Relatório simples: títulos em negrito, listas com "- " e parágrafos. */
function Report({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      out.push(
        <ul key={`l${out.length}`} className="my-1.5 list-disc space-y-1 pl-5">
          {list.map((l, i) => (
            <li key={i}>{inline(l)}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (/^[-•*]\s+/.test(line)) {
      list.push(line.replace(/^[-•*]\s+/, ""));
      continue;
    }
    flush();
    if (!line) continue;
    const heading = line.replace(/^#+\s*/, "");
    if (/^#+\s/.test(line) || /^\*\*[^*]+\*\*:?$/.test(line)) {
      out.push(
        <p key={`h${out.length}`} className="mt-3 font-display text-[15.5px] text-gold-deep first:mt-0">
          {heading.replace(/\*\*/g, "")}
        </p>,
      );
    } else {
      out.push(
        <p key={`p${out.length}`} className="my-1.5">
          {inline(line)}
        </p>,
      );
    }
  }
  flush();
  return <div className="text-[14.5px] leading-relaxed text-ink">{out}</div>;
}

/** Separa os blocos "Mensagem para a Julia" e "Para o Claude" (prontos para encaminhar). */
function splitForward(text: string) {
  const re = /^\s*(?:#+\s*)?\*{0,2}(Mensagem para a Julia|Para o Claude[^*\n]*)\*{0,2}:?\s*$/gim;
  const marks = [...text.matchAll(re)];
  if (!marks.length) return { body: text, blocks: [] as { title: string; text: string }[] };
  const blocks = marks.map((m, i) => ({
    title: m[1].trim(),
    text: text.slice(m.index! + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined).trim(),
  }));
  return { body: text.slice(0, marks[0].index).trim(), blocks: blocks.filter((b) => b.text) };
}

function ForwardBlock({ title, text }: { title: string; text: string }) {
  const julia = /julia/i.test(title);
  const plain = text.replace(/\*\*/g, "").replace(/^[-•*]\s+/gm, "• ");
  return (
    <div
      className={cn("mt-3 rounded-2xl border p-3.5", julia ? "border-champagne bg-ivory" : "border-sky-200 bg-sky-50/60")}
      data-testid={julia ? "forward-julia" : "forward-claude"}
    >
      <p className={cn("mb-1.5 text-[12px] font-semibold uppercase tracking-[0.14em]", julia ? "text-gold-dark" : "text-sky-800")}>
        {julia ? "Mensagem para encaminhar à Julia" : title}
      </p>
      <Report text={text} />
      <div className="mt-2.5 flex flex-wrap gap-2">
        <CopyButton value={plain} label={julia ? "Copiar para a Julia" : "Copiar para o Claude"} successMessage="Copiado!" variant="outline" size="sm" />
        {julia ? (
          <a
            href={`https://api.whatsapp.com/send?text=${encodeURIComponent(plain)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center rounded-full bg-[#1f9d55] px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-[#178246]"
          >
            Enviar no WhatsApp
          </a>
        ) : null}
      </div>
    </div>
  );
}

function MelAvatar({ size = 36 }: { size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-full bg-cream" style={{ width: size, height: size }}>
      <Image src="/brand/mel-avatar-v2.webp" alt="Mel" width={size} height={size} className="size-full object-contain" />
    </span>
  );
}

export function AnalystChat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  function send(question: string) {
    const q = question.trim();
    if (!q || pending) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next);
    setText("");
    setError(null);
    start(async () => {
      const r = await askAnalystAction(next);
      if (r.ok && r.data) setMsgs((cur) => [...cur, { role: "assistant", content: r.data!.text }]);
      else if (!r.ok) setError(r.error);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
    });
  }

  return (
    <div className="card-premium flex min-h-[60vh] flex-col p-4 sm:p-6" data-testid="analyst-chat">
      <div className="flex-1 space-y-4">
        {msgs.length === 0 ? (
          <div className="py-4">
            <div className="flex items-center gap-3">
              <MelAvatar size={56} />
              <p className="flex items-center gap-2 text-[15px] text-ink">
                <Sparkles className="size-4 shrink-0 text-gold" /> Pergunte o que quiser sobre o studio. A Mel consulta os dados e te entrega um relatório,
                com uma mensagem pronta para encaminhar à Julia.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-full border border-line bg-white px-3.5 py-2 text-left text-[13px] text-ink/80 transition hover:border-champagne hover:bg-ivory"
                  data-testid="analyst-suggestion"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-sm bg-gold px-4 py-2.5 text-[14.5px] text-white">{m.content}</p>
            </div>
          ) : (
            <div key={i} className="flex gap-3" data-testid="analyst-answer">
              <MelAvatar />
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-line bg-white px-4 py-3" data-sensitive>
                {(() => {
                  const { body, blocks } = splitForward(m.content);
                  return (
                    <>
                      <Report text={body} />
                      {blocks.map((b) => (
                        <ForwardBlock key={b.title} title={b.title} text={b.text} />
                      ))}
                    </>
                  );
                })()}
              </div>
            </div>
          ),
        )}
        {pending ? (
          <p className="flex items-center gap-2 text-sm text-muted" data-testid="analyst-loading">
            <Loader2 className="size-4 animate-spin" /> A Mel está consultando os dados e montando o relatório…
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700" data-testid="analyst-error">
            {error}
          </p>
        ) : null}
        <div ref={endRef} />
      </div>

      <form
        className="mt-5 border-t border-line/70 pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <Textarea
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(text);
            }
          }}
          placeholder="Ex.: Olá Mel, no meu banco entrou R$ 4.200 em novembro e o painel mostra R$ 4.650. Preciso de um relatório completo."
          aria-label="Pergunta para a Mel"
          data-testid="analyst-input"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            className={cn("inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-rose-700", msgs.length ? "" : "invisible")}
            onClick={() => {
              setMsgs([]);
              setError(null);
            }}
          >
            <Trash2 className="size-3.5" /> Limpar conversa
          </button>
          <Button type="submit" disabled={pending || !text.trim()} data-testid="analyst-send">
            {pending ? <Loader2 className="animate-spin" /> : <Send />} Perguntar
          </Button>
        </div>
      </form>
    </div>
  );
}

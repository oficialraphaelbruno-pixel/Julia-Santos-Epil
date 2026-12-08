"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, EyeOff, Gift, Loader2, Maximize2, Minimize2, PartyPopper, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { drawAction, type DrawnWinner } from "@/app/admin/actions/giveaways";
import { maskedContact, maskedName } from "@/lib/giveaway";
import { cn } from "@/lib/utils";

const ITEM_H = 76; // altura de cada nome no rolo (px)
const VISIBLE = 5;
const SPIN_MS = 7200;

type Phase = "ready" | "drawing" | "spinning" | "revealed";

function shuffle<T>(arr: T[]) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

/** Confete simples em canvas (sem bibliotecas). */
function useConfetti() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fire = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
    ctx.scale(dpr, dpr);
    const W = c.clientWidth;
    const H = c.clientHeight;
    const colors = ["#c9a35f", "#e6c88d", "#b68d40", "#ffffff", "#f4c6d0", "#fbe7b5"];
    const parts = Array.from({ length: 220 }, (_, i) => {
      const fromLeft = i % 2 === 0;
      return {
        x: fromLeft ? -10 : W + 10,
        y: H * (0.55 + Math.random() * 0.3),
        vx: (fromLeft ? 1 : -1) * (6 + Math.random() * 9),
        vy: -(9 + Math.random() * 11),
        s: 5 + Math.random() * 7,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        c: colors[i % colors.length],
        round: Math.random() < 0.3,
      };
    });
    const start = performance.now();
    const frame = (now: number) => {
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      for (const p of parts) {
        p.vy += 0.32;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t / 5200);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.s / 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (t < 5200) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, W, H);
    };
    requestAnimationFrame(frame);
  }, []);
  return { canvas, fire };
}

/** Sons curtos gerados no navegador (sem arquivos). */
function useSounds(enabled: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const ensure = () => {
    if (!enabled) return null;
    if (!ctxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctxRef.current = new AC();
    }
    return ctxRef.current;
  };
  const tick = (pitch = 1) => {
    const ac = ensure();
    if (!ac) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "triangle";
    o.frequency.value = 900 * pitch;
    g.gain.setValueAtTime(0.06, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.05);
    o.connect(g).connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + 0.06);
  };
  const fanfare = () => {
    const ac = ensure();
    if (!ac) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t0 = ac.currentTime + i * 0.13;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + (i === 3 ? 1.2 : 0.35));
      o.connect(g).connect(ac.destination);
      o.start(t0);
      o.stop(t0 + 1.3);
    });
  };
  return { tick, fanfare, unlock: ensure };
}

export interface StageParticipant {
  name: string;
  contact: string;
}

/**
 * Palco do sorteio (modo apresentação, ideal para live ou gravação de tela).
 * O sorteio acontece no servidor ANTES da animação; a animação só revela a ganhadora registrada.
 */
export function GiveawayStage({
  giveawayId,
  title,
  prize,
  artUrl,
  businessName,
  participants,
  totalParticipants,
  alreadyDrawn,
  winnersTarget,
  substitute = false,
  onClose,
}: {
  giveawayId: string;
  title: string;
  prize: string;
  artUrl: string | null;
  businessName: string;
  participants: StageParticipant[];
  totalParticipants: number;
  alreadyDrawn: number;
  winnersTarget: number;
  substitute?: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [full, setFull] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [sound, setSound] = useState(true);
  const [strip, setStrip] = useState<StageParticipant[]>([]);
  const [offset, setOffset] = useState(0);
  const [winner, setWinner] = useState<DrawnWinner | null>(null);
  const [drawnNow, setDrawnNow] = useState<DrawnWinner[]>([]);
  const { canvas, fire } = useConfetti();
  const sounds = useSounds(sound);
  const raf = useRef(0);

  // Contagem congelada na abertura (a página atualiza por trás enquanto a tela está aberta).
  const [baseDrawn] = useState(alreadyDrawn);
  const [baseTotal] = useState(totalParticipants);
  const label = useCallback((p: StageParticipant) => (showFull ? p.name : maskedName(p.name)), [showFull]);
  const contactLabel = (c: string) => (showFull ? c : maskedContact(c));
  const remaining = baseTotal - baseDrawn - drawnNow.length;
  const nextPosition = baseDrawn + drawnNow.length + 1;
  const canDrawMore = remaining > 0 && (substitute ? drawnNow.length === 0 : baseDrawn + drawnNow.length < winnersTarget);

  // Nomes passando enquanto espera (efeito "ao vivo").
  const idleNames = useMemo(() => shuffle(participants).slice(0, 40), [participants]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && phase !== "spinning" && !document.fullscreenElement && onClose();
    const onFs = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
      document.body.style.overflow = "";
    };
  }, [onClose, phase]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      toast.error("Tela cheia não disponível neste aparelho.");
    }
  };

  const draw = async () => {
    sounds.unlock();
    setPhase("drawing");
    const r = await drawAction(giveawayId, 1);
    if (!r.ok || !r.data?.winners.length) {
      toast.error(r.ok ? "Não foi possível sortear." : r.error);
      setPhase("ready");
      return;
    }
    const w = r.data.winners[0];
    // Monta o rolo: nomes aleatórios e a ganhadora parando no centro.
    const pool = participants.length ? participants : [{ name: w.name, contact: w.contact }];
    const target = 58;
    const winnerKey = `${w.name}|${w.contact}`;
    const others = pool.filter((x) => `${x.name}|${x.contact}` !== winnerKey);
    const filler: StageParticipant[] = [];
    while (filler.length < 64) filler.push(...shuffle(pool));
    const built = filler.slice(0, 64);
    // Perto da parada não repete a ganhadora nem nomes iguais lado a lado.
    for (let i = 1; i < built.length; i++) {
      const near = Math.abs(i - target) <= 3 && i !== target;
      const isWinner = `${built[i].name}|${built[i].contact}` === winnerKey;
      if ((near && isWinner) || built[i].name === built[i - 1].name) {
        const alt = shuffle(others).find((o) => o.name !== built[i - 1].name && o.name !== built[i + 1]?.name) ?? others[0];
        if (alt) built[i] = alt;
      }
    }
    built[target] = { name: w.name, contact: w.contact };
    setStrip(built);
    setWinner(w);
    setOffset(0);
    setPhase("spinning");
    const start = performance.now();
    const distance = (target - Math.floor(VISIBLE / 2)) * ITEM_H;
    let lastIndex = -1;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SPIN_MS);
      const y = easeOut(t) * distance;
      setOffset(y);
      const idx = Math.floor(y / ITEM_H);
      if (idx !== lastIndex) {
        lastIndex = idx;
        sounds.tick(1 + t * 0.4);
      }
      if (t < 1) raf.current = requestAnimationFrame(step);
      else {
        setPhase("revealed");
        setDrawnNow((d) => [...d, w]);
        setTimeout(() => document.querySelector("[data-testid=sorteio-ganhadora]")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
        sounds.fanfare();
        fire();
        router.refresh();
      }
    };
    raf.current = requestAnimationFrame(step);
  };

  const ordinal = (n: number) => `${n}ª`;

  return (
    <div
      ref={root}
      className="fixed inset-0 z-[100] overflow-y-auto bg-[radial-gradient(ellipse_at_top,#3a2a14_0%,#1a130a_55%,#0d0905_100%)] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Sorteio ao vivo"
      data-testid="sorteio-palco"
    >
      <canvas ref={canvas} className="pointer-events-none fixed inset-0 z-[3] h-full w-full" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(201,163,95,0.18),transparent_40%),radial-gradient(circle_at_80%_70%,rgba(201,163,95,0.12),transparent_45%)]" />

      <div className="relative z-[2] flex items-center justify-between gap-2 px-4 py-3 sm:px-8">
        <p className="truncate font-display text-[15px] text-[#e6c88d]/90">{businessName}</p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setShowFull((v) => !v)} className="flex items-center gap-1.5 rounded-full px-3 py-2 text-[12px] text-white/70 hover:bg-white/10" title="Mostrar nomes completos">
            {showFull ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            <span className="hidden sm:inline">{showFull ? "Nomes completos" : "Nomes protegidos"}</span>
          </button>
          <button type="button" onClick={() => setSound((v) => !v)} className="rounded-full p-2 text-white/70 hover:bg-white/10" aria-label={sound ? "Desligar som" : "Ligar som"}>
            {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
          <button type="button" onClick={toggleFull} className="rounded-full p-2 text-white/70 hover:bg-white/10" aria-label="Tela cheia">
            {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={phase === "spinning" || phase === "drawing"}
            className="rounded-full p-2 text-white/70 hover:bg-white/10 disabled:opacity-30"
            aria-label="Fechar"
            data-testid="sorteio-fechar"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>

      <div className="relative z-[2] mx-auto grid max-w-6xl items-center gap-6 px-4 pb-10 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-12">
        <div className="mx-auto w-full max-w-[420px]">
          {artUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={artUrl} alt={`Arte oficial: ${title}`} className="w-full rounded-3xl border border-[#c9a35f]/40 object-cover shadow-[0_30px_80px_-30px_rgba(201,163,95,0.6)]" />
          ) : (
            <div className="grid aspect-square w-full place-items-center rounded-3xl border border-[#c9a35f]/40 bg-white/5">
              <Gift className="size-20 text-[#c9a35f]" />
            </div>
          )}
        </div>

        <div className="text-center">
          <p className="text-[12px] uppercase tracking-[0.3em] text-[#c9a35f]">{substitute ? "Sorteio de suplente" : "Sorteio ao vivo"}</p>
          <h1 className="mt-2 font-display text-[30px] leading-tight text-white sm:text-[42px]">{title}</h1>
          {prize ? (
            <p className="mt-2 text-[15px] text-[#f1dfb6] sm:text-[17px]">
              <Gift className="mr-1.5 inline size-4 -translate-y-0.5" />
              {prize}
            </p>
          ) : null}
          <p className="mt-1 text-[13px] text-white/50" data-testid="sorteio-total">
            {baseTotal} participante{baseTotal === 1 ? "" : "s"}
          </p>

          {/* Rolo de nomes */}
          <div
            className="relative mx-auto mt-6 overflow-hidden rounded-3xl border border-[#c9a35f]/50 bg-black/30 shadow-[inset_0_0_40px_rgba(0,0,0,0.6)]"
            style={{ height: ITEM_H * VISIBLE, maxWidth: 520 }}
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-24 bg-gradient-to-b from-[#1a130a] to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-24 bg-gradient-to-t from-[#1a130a] to-transparent" />
            <div
              className={cn(
                "pointer-events-none absolute inset-x-3 z-[1] rounded-2xl border-2 transition-all duration-500",
                phase === "revealed" ? "border-[#e6c88d] bg-[#c9a35f]/20 shadow-[0_0_40px_rgba(230,200,141,0.55)]" : "border-[#c9a35f]/60",
              )}
              style={{ top: ITEM_H * Math.floor(VISIBLE / 2), height: ITEM_H }}
            />
            {phase === "spinning" || phase === "revealed" ? (
              <div style={{ transform: `translateY(${-offset}px)` }}>
                {strip.map((p, i) => (
                  <div key={i} className="flex flex-col items-center justify-center px-6" style={{ height: ITEM_H }}>
                    <span className="max-w-full truncate font-display text-[24px] sm:text-[28px]">{label(p)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="animate-giveaway-idle motion-reduce:animate-none">
                {[...idleNames, ...idleNames].map((p, i) => (
                  <div key={i} className="flex items-center justify-center px-6 text-white/45" style={{ height: ITEM_H }}>
                    <span className="max-w-full truncate font-display text-[22px]">{label(p)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {phase === "revealed" && winner ? (
            <div className="mx-auto mt-6 max-w-[520px] animate-fade-up rounded-3xl border border-[#e6c88d]/60 bg-[linear-gradient(135deg,rgba(201,163,95,0.25),rgba(146,112,46,0.15))] px-6 py-5" data-testid="sorteio-ganhadora">
              <p className="flex items-center justify-center gap-2 text-[13px] uppercase tracking-[0.25em] text-[#e6c88d]">
                <PartyPopper className="size-4" /> {substitute ? "Suplente sorteada" : `${ordinal(winner.position)} ganhadora`}
              </p>
              <p className="mt-2 font-display text-[34px] leading-tight sm:text-[44px]" data-testid="sorteio-nome-ganhadora">
                {showFull ? winner.name : winner.displayName}
              </p>
              {winner.contact ? <p className="mt-1 text-[16px] text-white/80">{contactLabel(winner.contact)}</p> : null}
              <p className="mt-3 text-[15px] text-[#f1dfb6]">Parabéns! 💛</p>
            </div>
          ) : null}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {phase === "ready" || phase === "drawing" ? (
              <button
                type="button"
                onClick={draw}
                disabled={phase === "drawing" || remaining <= 0}
                className="group inline-flex h-16 items-center gap-3 rounded-full bg-[linear-gradient(135deg,#e6c88d_0%,#c9a35f_45%,#92702e_100%)] px-10 font-display text-[22px] text-[#1a130a] shadow-[0_18px_50px_-12px_rgba(201,163,95,0.8)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
                data-testid="sorteio-sortear"
              >
                {phase === "drawing" ? <Loader2 className="size-6 animate-spin" /> : <Sparkles className="size-6 transition group-hover:rotate-12" />}
                {substitute ? "Sortear suplente" : `Sortear ${ordinal(nextPosition)} ganhadora`}
              </button>
            ) : null}
            {phase === "revealed" && canDrawMore ? (
              <button
                type="button"
                onClick={() => {
                  setPhase("ready");
                  setWinner(null);
                }}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-[#c9a35f]/70 px-7 text-[15px] text-[#f1dfb6] hover:bg-white/10"
                data-testid="sorteio-proxima"
              >
                <Sparkles className="size-4" /> Próximo sorteio
              </button>
            ) : null}
            {phase === "revealed" && !canDrawMore ? (
              <button type="button" onClick={onClose} className="inline-flex h-12 items-center gap-2 rounded-full border border-[#c9a35f]/70 px-7 text-[15px] text-[#f1dfb6] hover:bg-white/10">
                Concluir
              </button>
            ) : null}
          </div>
          {remaining <= 0 && phase === "ready" ? <p className="mt-3 text-[13px] text-white/60">Todas as participantes já foram sorteadas.</p> : null}
          <p className="mx-auto mt-6 max-w-[520px] text-[11.5px] leading-relaxed text-white/40">
            Sorteio eletrônico com gerador aleatório seguro. O resultado é registrado no sistema com a data, o número de participantes e um código de conferência da
            lista.
          </p>
        </div>
      </div>
    </div>
  );
}

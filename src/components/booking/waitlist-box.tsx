"use client";
import { useState, useTransition } from "react";
import { BellRing, Check, Loader2 } from "lucide-react";
import { joinWaitlistAction } from "@/app/agendar/actions";

/** "Não achou horário? Entre na lista de espera": avisamos por e-mail se abrir vaga no dia. */
export function WaitlistBox({
  slug,
  serviceIds,
  serviceNames,
  todayKey,
  maxKey,
  defaultDay,
}: {
  slug: string;
  serviceIds: string[];
  serviceNames: string;
  todayKey: string;
  maxKey: string;
  defaultDay?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(defaultDay ?? "");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <p className="mt-4 flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-[13.5px] text-emerald-800" data-testid="waitlist-ok">
        <Check className="mt-0.5 size-4 shrink-0" /> {done}
      </p>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-champagne/80 bg-white px-4 py-3 text-[14px] text-gold-dark hover:bg-cream"
        data-testid="waitlist-open"
      >
        <BellRing className="size-4" /> Não achou o dia ou horário que queria? Entre na lista de espera
      </button>
    );
  }
  const inputCls = "h-11 w-full rounded-full border border-line bg-ivory px-4 text-[14px] outline-none focus:border-champagne focus:ring-4 focus:ring-champagne/15";
  return (
    <form
      className="mt-4 space-y-2.5 rounded-2xl border border-champagne/60 bg-cream/40 p-4"
      data-testid="waitlist-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await joinWaitlistAction({ slug, serviceIds, day, fullName: name, phone, email });
          if (r.ok) setDone(r.message ?? "Você está na lista de espera.");
          else setError(r.error);
        });
      }}
    >
      <p className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
        <BellRing className="size-4 text-gold" /> Lista de espera
      </p>
      <p className="text-[12.5px] text-muted">
        Se abrir um horário no dia escolhido para <b>{serviceNames}</b>, avisamos você por e-mail na hora. Quem agendar primeiro fica com o horário.
      </p>
      <label className="block text-[13px] text-ink/80">
        Dia que você quer
        <input type="date" required min={todayKey} max={maxKey} value={day} onChange={(e) => setDay(e.target.value)} className={`${inputCls} mt-1`} data-testid="waitlist-day" />
      </label>
      <input required placeholder="Seu nome" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="name" data-testid="waitlist-name" />
      <input required type="tel" inputMode="tel" placeholder="WhatsApp com DDD" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} autoComplete="tel" data-testid="waitlist-phone" />
      <input required type="email" inputMode="email" placeholder="Seu e-mail" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" data-testid="waitlist-email" />
      <button type="submit" disabled={pending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gold-dark text-[14px] font-medium text-white disabled:opacity-60" data-testid="waitlist-submit">
        {pending ? <Loader2 className="size-4 animate-spin" /> : null} Quero ser avisada
      </button>
      {error ? (
        <p className="text-[12.5px] text-rose-600" role="alert">
          {error}
        </p>
      ) : (
        <p className="text-[11.5px] text-muted">Usamos seus dados só para avisar sobre a vaga (veja a Política de Privacidade).</p>
      )}
    </form>
  );
}

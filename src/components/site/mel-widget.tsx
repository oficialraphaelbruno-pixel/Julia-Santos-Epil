"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { CalendarClock, CalendarHeart, BookOpen, CalendarSearch, Check, Gift, Loader2, PhoneCall, SendHorizontal, X } from "lucide-react";
import { askMelAction, melAvailabilityAction, melContactAction, type MelAvailability } from "@/app/mel/actions";
import { NewsletterForm } from "@/components/site/newsletter-form";
import { ReferralLinkBox } from "@/components/site/referral-link-box";
import { LoyaltyCardLookup } from "@/components/site/loyalty-card-lookup";
import { InstagramIcon, WhatsAppIcon } from "@/components/site/icons";
import { cleanVisitorName, type MelAction } from "@/lib/mel-prompt";
import { cn } from "@/lib/utils";
import { FAQ_LINK_LABEL, faqLinkHref, type FaqLinkKey } from "@/lib/faq-links";

type Kind = "askName" | "menu" | "services" | "bookingServices" | "slots" | "contact" | "referral" | "loyalty" | "welcomeBack" | "farewell";
interface Msg {
  role: "user" | "assistant";
  content: string;
  actions?: MelAction[];
  /** Link de apoio (página do site) sugerido pela Mel. */
  link?: FaqLinkKey | null;
  /** Mensagem montada no próprio site (não vai para a OpenAI). */
  local?: boolean;
  kind?: Kind;
  availability?: MelAvailability;
}
interface Saved {
  msgs: Msg[];
  visitorName: string | null;
  skippedName: boolean;
  subscribed: boolean;
}
/** Lembrança neste aparelho (só no navegador da pessoa): primeiro nome e último serviço consultado. */
interface Remembered {
  name: string | null;
  serviceId: string | null;
  serviceName: string | null;
}
export interface MelLoyaltyInfo {
  required: number;
  rewardName: string;
}

export interface MelReferralInfo {
  rewardLabel: string;
  friendLabel: string | null;
  validDays: number | null;
}
export interface MelService {
  id: string;
  name: string;
}

const STORAGE_KEY = "mel-chat-v3";
const MEMORY_KEY = "mel-visitante-v1";

function readMemory(): Remembered | null {
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    return raw ? (JSON.parse(raw) as Remembered) : null;
  } catch {
    return null;
  }
}
function writeMemory(patch: Partial<Remembered>) {
  try {
    const cur = readMemory() ?? { name: null, serviceId: null, serviceName: null };
    localStorage.setItem(MEMORY_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    /* armazenamento indisponível */
  }
}

export function MelWidget({
  slug,
  name,
  welcome,
  services,
  referral,
  loyalty = null,
  ownerName,
  bookingHref,
  whatsappHref,
  instagramHref,
  instagramHandle,
}: {
  slug: string;
  name: string;
  welcome: string;
  services: MelService[];
  referral: MelReferralInfo | null;
  /** Programa de Fidelidade ligado (regras básicas para o atalho do menu). */
  loyalty?: MelLoyaltyInfo | null;
  ownerName: string;
  bookingHref: string | null;
  whatsappHref: string | null;
  instagramHref: string | null;
  instagramHandle: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(() => [
    { role: "assistant", content: welcome, local: true },
    { role: "assistant", content: "Para te atender melhor, como posso te chamar?", local: true, kind: "askName" },
  ]);
  const [visitorName, setVisitorName] = useState<string | null>(null);
  const [skippedName, setSkippedName] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [loadingSlots, setLoadingSlots] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const needsName = !visitorName && !skippedName;
  const consultHref = `/agendar/${slug}/consultar`;

  // Restaura a conversa desta aba; se for a primeira visita da aba, reconhece quem já conversou neste aparelho.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Saved;
        if (Array.isArray(saved.msgs) && saved.msgs.length) {
          /* eslint-disable react-hooks/set-state-in-effect -- restaura a conversa salva na aba */
          setMsgs(saved.msgs);
          setVisitorName(cleanVisitorName(saved.visitorName));
          setSkippedName(Boolean(saved.skippedName));
          setSubscribed(Boolean(saved.subscribed));
          return;
        }
      }
    } catch {
      /* armazenamento indisponível */
    }
    const mem = readMemory();
    const remembered = cleanVisitorName(mem?.name);
    if (remembered) {
      setVisitorName(remembered);
      const svc = mem?.serviceId && services.some((s) => s.id === mem.serviceId) ? mem.serviceName : null;
      setMsgs([
        {
          role: "assistant",
          content: `Que bom te ver de novo, ${remembered}! 💛${svc ? ` Da última vez você olhou os horários de ${svc}. Quer ver o que está livre agora?` : " Como posso te ajudar hoje?"}`,
          local: true,
          kind: "welcomeBack",
        },
      ]);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [services]);
  useEffect(() => {
    try {
      const saved: Saved = { msgs: msgs.slice(-40), visitorName, skippedName, subscribed };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      /* armazenamento indisponível */
    }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, pending, loadingSlots, visitorName, skippedName, subscribed]);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  const push = (...m: Msg[]) => setMsgs((prev) => [...prev, ...m]);
  const discountInterest = msgs.some((m) => m.role === "user" && /descont|cupo|cupom|promo/i.test(m.content));

  // Outras partes do site podem abrir a Mel já com uma pergunta (ex.: "Quero saber sobre desconto" no FAQ).
  const [queued, setQueued] = useState<string | null>(null);
  useEffect(() => {
    const onAsk = (e: Event) => {
      const q = (e as CustomEvent<{ question?: string }>).detail?.question?.trim();
      setOpen(true);
      if (!q) return;
      setSkippedName((s) => s || !visitorName);
      setQueued(q.slice(0, 300));
    };
    window.addEventListener("mel:ask", onAsk);
    return () => window.removeEventListener("mel:ask", onAsk);
  }, [visitorName]);
  const greetName = visitorName ? `, ${visitorName}` : "";
  const lastUserQuestion = [...msgs].reverse().find((m) => m.role === "user" && !m.local)?.content ?? null;

  function handleName(value: string) {
    const typed = value.trim();
    if (!typed) return;
    setText("");
    const n = cleanVisitorName(typed);
    if (!n) {
      push({ role: "user", content: typed, local: true }, { role: "assistant", content: "Desculpe, não entendi. Pode me dizer só o seu primeiro nome?", local: true, kind: "askName" });
      return;
    }
    setVisitorName(n);
    writeMemory({ name: n });
    push(
      { role: "user", content: typed, local: true },
      { role: "assistant", content: `Prazer, ${n}! 💛 Como posso te ajudar hoje? Você pode escolher uma opção abaixo ou escrever sua dúvida.`, local: true, kind: "menu" },
    );
  }

  function forgetMe() {
    writeMemory({ name: null, serviceId: null, serviceName: null });
    setVisitorName(null);
    setSkippedName(false);
    setMsgs([
      { role: "assistant", content: welcome, local: true },
      { role: "assistant", content: "Para te atender melhor, como posso te chamar?", local: true, kind: "askName" },
    ]);
  }

  function ask(message: string) {
    const content = message.trim();
    if (!content || pending) return;
    setError(null);
    setText("");
    const history = msgs.filter((m) => !m.local).map((m) => ({ role: m.role, content: m.content }));
    const newsletterOffered = msgs.some((m) => m.actions?.includes("novidades"));
    push({ role: "user", content });
    start(async () => {
      try {
        const r = await askMelAction({ slug, message: content, history, visitorName, newsletterOffered, subscribed });
        if (r.ok) push({ role: "assistant", content: r.reply.answer, actions: r.reply.actions, link: r.reply.link ?? null });
        else if (r.reply) push({ role: "assistant", content: r.reply.answer, actions: r.reply.actions });
        else setError(r.error);
      } catch {
        setError("Sem conexão no momento. Tente de novo.");
      }
    });
  }

  async function showSlots(service: MelService) {
    if (loadingSlots) return;
    setError(null);
    writeMemory({ serviceId: service.id, serviceName: service.name });
    push({ role: "user", content: `Quero ver os horários para ${service.name}.`, local: true });
    setLoadingSlots(true);
    try {
      const r = await melAvailabilityAction(slug, service.id);
      if (!r.ok) {
        push({ role: "assistant", content: r.error, local: true, actions: ["contato"] });
      } else if (!r.data.days.length) {
        push({
          role: "assistant",
          content: `No momento não encontrei horários livres nos próximos dias para ${r.data.serviceName}. Se quiser, a ${ownerName} te chama no WhatsApp para encontrar a melhor data.`,
          local: true,
          actions: ["contato"],
        });
      } else {
        push({
          role: "assistant",
          content: `Estes são os próximos horários livres para ${r.data.serviceName}${greetName}. Toque no horário que preferir para confirmar seus dados:`,
          local: true,
          kind: "slots",
          availability: r.data,
        });
      }
    } catch {
      setError("Sem conexão no momento. Tente de novo.");
    } finally {
      setLoadingSlots(false);
    }
  }

  /** Despedida acolhedora (sem gastar a IA). Oferece os cupons por e-mail só a quem ainda não se inscreveu. */
  function farewell() {
    const offer = !subscribed;
    push(
      { role: "user", content: "Era só isso, obrigada!", local: true },
      {
        role: "assistant",
        content:
          `Eu que agradeço${greetName}! 💛 Foi um prazer conversar com você. Sempre que surgir uma dúvida, é só me chamar por aqui. Até breve! ✨` +
          (offer ? "\n\nSe quiser, deixe seu e-mail aqui embaixo para receber nossos cupons e novidades em primeira mão. 🌸" : ""),
        local: true,
        kind: "farewell",
        ...(offer ? { actions: ["novidades" as MelAction] } : {}),
      },
    );
  }

  function submit() {
    if (needsName) handleName(text);
    else ask(text);
  }

  useEffect(() => {
    if (!queued || needsName || pending) return;
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- envia a pergunta pedida por outra parte do site */
    setQueued(null);
    ask(queued);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, needsName, pending]);

  const askBookingService = () =>
    push({ role: "assistant", content: `Claro${greetName}! Para qual procedimento você quer ver os horários?`, local: true, kind: "bookingServices" });
  const askContact = () =>
    push({
      role: "assistant",
      content: `Sem problema${greetName}! Deixe seu WhatsApp que a ${ownerName} te chama para tirar suas dúvidas e ajudar a escolher o melhor horário 💛`,
      local: true,
      kind: "contact",
    });

  const menuOptions: { label: string; testId: string; run: () => void }[] = [
    ...(bookingHref ? [{ label: "Ver horários disponíveis 📅", testId: "mel-menu-horarios", run: askBookingService }] : []),
    {
      label: "Cuidados antes e depois 🌸",
      testId: "mel-menu-procedimento",
      run: () =>
        push({
          role: "assistant",
          content: `Qual procedimento você vai fazer${greetName}? Assim te passo os cuidados certos de antes e depois.`,
          local: true,
          kind: "services",
        }),
    },
    { label: "Já tenho agendamento", testId: "mel-menu-agendamento", run: () => ask("Já tenho um agendamento e queria mais informações.") },
    { label: "Pagamento e sinal", testId: "mel-menu-pagamento", run: () => ask("Como funciona o pagamento e o sinal?") },
    { label: "Descontos e cupons 🏷️", testId: "mel-menu-desconto", run: () => ask("Quero saber sobre descontos e cupons. Como funciona?") },
    { label: `Falar com a ${ownerName}`, testId: "mel-menu-contato", run: askContact },
    ...(referral
      ? [
          {
            label: "Programa de indicação 💛",
            testId: "mel-menu-indicacao",
            run: () =>
              push(
                { role: "user", content: "Quero saber do programa de indicação.", local: true },
                { role: "assistant", content: referralText(referral), local: true, kind: "referral" },
              ),
          },
        ]
      : []),
    ...(loyalty
      ? [
          {
            label: "Cartão fidelidade 💮",
            testId: "mel-menu-fidelidade",
            run: () =>
              push(
                { role: "user", content: "Quero ver meu cartão fidelidade.", local: true },
                {
                  role: "assistant",
                  content: `No nosso Cartão Fidelidade, a cada ${loyalty.required} atendimentos concluídos você ganha uma ${loyalty.rewardName} de presente${greetName}! 💛 Informe o WhatsApp e o e-mail do seu cadastro que eu te mostro seus carimbos:`,
                  local: true,
                  kind: "loyalty",
                },
              ),
          },
        ]
      : []),
    ...(!subscribed
      ? [
          {
            label: "Receber promoções 🎁",
            testId: "mel-menu-promocoes",
            run: () =>
              push({
                role: "assistant",
                content: `Que bom${greetName}! Deixe seu e-mail e você recebe as promoções, descontos e cupons em primeira mão 💛`,
                actions: ["novidades"],
                local: true,
              }),
          },
        ]
      : []),
  ];

  const serviceChips = (onPick: (s: MelService) => void, testId: string) => (
    <div className="flex flex-wrap gap-2 pt-1" data-testid={testId}>
      {services.map((s) => (
        <Chip key={s.id} onClick={() => onPick(s)}>
          {s.name}
        </Chip>
      ))}
    </div>
  );

  return (
    <>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group fixed bottom-4 right-4 z-50 flex items-center gap-2 sm:bottom-6 sm:right-6"
          aria-label={`Abrir conversa com a ${name}, assistente virtual`}
          data-testid="mel-open"
        >
          <span className="hidden rounded-full bg-white px-4 py-2 text-[13px] font-medium text-ink shadow-lift ring-1 ring-champagne/40 transition group-hover:-translate-x-0.5 sm:block">
            {visitorName ? `Oi, ${visitorName}! Posso ajudar?` : `Dúvidas ou horários? Fale com a ${name} 💛`}
          </span>
          <span className="block animate-mel-float">
            <span className="relative grid size-16 place-items-center rounded-full bg-white shadow-lift ring-2 ring-champagne/70 transition group-hover:scale-105 sm:size-[72px]">
              <Image src="/brand/mel-avatar-v2.webp" alt="" width={72} height={72} className="size-14 origin-bottom animate-mel-wiggle object-contain sm:size-16" />
              <span className="absolute right-0.5 top-0.5 size-3.5 rounded-full border-2 border-white bg-emerald-500" aria-hidden />
              <span className="pointer-events-none absolute -left-1 top-0 animate-mel-sparkle text-base leading-none text-gold opacity-0" aria-hidden>
                ✦
              </span>
            </span>
          </span>
        </button>
      ) : null}

      {open ? (
        <div
          className="fixed inset-x-2 bottom-2 z-50 flex max-h-[min(680px,calc(100dvh-1rem))] flex-col overflow-hidden rounded-3xl border border-champagne/50 bg-ivory shadow-[0_24px_60px_-20px_rgba(60,40,10,0.45)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[410px]"
          role="dialog"
          aria-label={`Conversa com a ${name}`}
          data-testid="mel-panel"
        >
          <div className="flex items-center gap-3 bg-[linear-gradient(135deg,#c9a35f_0%,#b68d40_55%,#92702e_100%)] px-4 py-3 text-white">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-white/95">
              <Image src="/brand/mel-avatar-v2.webp" alt="" width={48} height={48} className="size-11 object-contain" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg leading-tight">{name}</p>
              <p className="text-[12px] text-white/85">Assistente virtual · atendimento na hora</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full hover:bg-white/15" aria-label="Fechar conversa" data-testid="mel-close">
              <X className="size-5" />
            </button>
          </div>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            {msgs.map((m, i) => {
              const isLast = i === msgs.length - 1;
              const idle = isLast && !pending && !loadingSlots;
              return (
                <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[90%]", m.role === "assistant" && "space-y-2")}>
                    <p
                      className={cn(
                        "whitespace-pre-line rounded-2xl px-4 py-2.5 text-[14.5px] leading-relaxed",
                        m.role === "user" ? "rounded-br-md bg-gold-dark text-white" : "rounded-bl-md bg-white text-ink shadow-soft",
                      )}
                      data-testid={m.role === "user" ? "mel-msg-user" : "mel-msg-assistant"}
                    >
                      {m.content}
                    </p>

                    {m.kind === "askName" && isLast && needsName ? (
                      <button
                        type="button"
                        className="text-[12.5px] text-muted underline underline-offset-2"
                        onClick={() => {
                          setSkippedName(true);
                          push({ role: "assistant", content: "Tudo bem! 💛 Como posso te ajudar hoje? Você pode escolher uma opção abaixo ou escrever sua dúvida.", local: true, kind: "menu" });
                        }}
                        data-testid="mel-pular-nome"
                      >
                        Prefiro não dizer
                      </button>
                    ) : null}

                    {m.kind === "welcomeBack" && idle ? (
                      <div className="flex flex-wrap gap-2 pt-1" data-testid="mel-de-volta">
                        {(() => {
                          const mem = readMemory();
                          const svc = services.find((s) => s.id === mem?.serviceId);
                          return svc && bookingHref ? (
                            <Chip onClick={() => void showSlots(svc)} testId="mel-de-volta-horarios">
                              Ver horários de {svc.name}
                            </Chip>
                          ) : null;
                        })()}
                        <Chip onClick={() => push({ role: "assistant", content: "Claro! É só escolher uma opção ou escrever sua dúvida 💛", local: true, kind: "menu" })} testId="mel-de-volta-menu">
                          Ver outras opções
                        </Chip>
                        <button type="button" className="px-1 text-[12px] text-muted underline underline-offset-2" onClick={forgetMe} data-testid="mel-nao-sou">
                          Não sou {visitorName}
                        </button>
                      </div>
                    ) : null}

                    {m.kind === "menu" && idle ? (
                      <div className="flex flex-wrap gap-2 pt-1" data-testid="mel-quick">
                        {menuOptions.map((o) => (
                          <Chip key={o.label} onClick={o.run} testId={o.testId}>
                            {o.label}
                          </Chip>
                        ))}
                      </div>
                    ) : null}

                    {m.kind === "services" && idle
                      ? serviceChips((s) => ask(`Vou fazer ${s.name}. Quais são os cuidados antes e depois?`), "mel-servicos")
                      : null}

                    {m.kind === "bookingServices" && idle ? serviceChips((s) => void showSlots(s), "mel-servicos-horarios") : null}

                    {m.kind === "slots" && m.availability ? (
                      <SlotsBox
                        slug={slug}
                        availability={m.availability}
                        onContact={askContact}
                        interactive={isLast || i >= msgs.length - 3}
                      />
                    ) : null}

                    {m.kind === "contact" ? (
                      <ContactBox
                        slug={slug}
                        visitorName={visitorName}
                        ownerName={ownerName}
                        services={services}
                        defaultService={readMemory()?.serviceName ?? null}
                        context={lastUserQuestion}
                      />
                    ) : null}

                    {m.kind === "loyalty" && loyalty ? <LoyaltyCardLookup slug={slug} bookingHref={bookingHref} compact /> : null}

                    {m.kind === "referral" && referral ? (
                      <ReferralLinkBox slug={slug} visitorName={visitorName} whatsappHref={whatsappHref} bookingHref={bookingHref} friendLabel={referral.friendLabel} />
                    ) : null}

                    {m.role === "assistant" && m.link
                      ? (() => {
                          const href = faqLinkHref(m.link, { slug, instagramUrl: instagramHref, whatsappHref });
                          if (!href) return null;
                          const external = /^https?:/.test(href);
                          return (
                            <a
                              href={href}
                              {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                              className="inline-flex items-center gap-2 self-start rounded-full border border-champagne/70 bg-white px-4 py-2 text-[13px] font-medium text-gold-dark hover:bg-cream"
                              data-testid="mel-link"
                            >
                              <BookOpen className="size-4" /> {FAQ_LINK_LABEL[m.link]}
                            </a>
                          );
                        })()
                      : null}

                    {m.role === "assistant" && m.actions?.length ? (
                      <div className="flex flex-col gap-2">
                        {m.actions.map((a) => {
                          if (a === "indicar") {
                            return referral ? (
                              <ReferralLinkBox key={a} slug={slug} visitorName={visitorName} whatsappHref={whatsappHref} bookingHref={bookingHref} friendLabel={referral.friendLabel} />
                            ) : null;
                          }
                          if (a === "fidelidade") {
                            return loyalty ? <LoyaltyCardLookup key={a} slug={slug} bookingHref={bookingHref} compact /> : null;
                          }
                          if (a === "horarios") {
                            return bookingHref ? (
                              <div key={a} className="rounded-2xl bg-white p-3 shadow-soft" data-testid="mel-action-horarios">
                                <p className="mb-1 flex items-center gap-1.5 text-[13px] font-medium text-ink">
                                  <CalendarClock className="size-4 text-gold" /> Ver horários livres para:
                                </p>
                                {serviceChips((s) => void showSlots(s), "mel-action-horarios-servicos")}
                              </div>
                            ) : null;
                          }
                          if (a === "contato") {
                            return (
                              <button
                                key={a}
                                type="button"
                                onClick={askContact}
                                className="inline-flex items-center justify-center gap-2 rounded-full border border-champagne/70 bg-white px-4 py-2 text-[13px] font-medium text-gold-dark hover:bg-cream"
                                data-testid="mel-action-contato"
                              >
                                <PhoneCall className="size-4" /> Quero que a {ownerName} me chame
                              </button>
                            );
                          }
                          return (
                            <ActionButton
                              key={a}
                              action={a}
                              slug={slug}
                              bookingHref={bookingHref}
                              consultHref={consultHref}
                              whatsappHref={whatsappHref}
                              instagramHref={instagramHref}
                              instagramHandle={instagramHandle}
                              subscribed={subscribed}
                              discountInterest={discountInterest}
                              onSubscribed={() => setSubscribed(true)}
                            />
                          );
                        })}
                      </div>
                    ) : null}

                    {m.role === "assistant" && (!m.local || m.kind === "slots") && idle ? (
                      <div className="flex flex-wrap gap-2 pt-1" data-testid="mel-seguir">
                        <Chip
                          onClick={() => push({ role: "assistant", content: `Claro${greetName}! É só escolher uma opção ou escrever sua dúvida 💛`, local: true, kind: "menu" })}
                          testId="mel-outra-duvida"
                        >
                          Tenho outra dúvida
                        </Chip>
                        <Chip onClick={farewell} testId="mel-era-so-isso">
                          Era só isso, obrigada
                        </Chip>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {pending || loadingSlots ? (
              <div className="flex justify-start" data-testid="mel-typing">
                <span className="inline-flex gap-1 rounded-2xl rounded-bl-md bg-white px-4 py-3 shadow-soft" aria-label={`${name} está digitando`}>
                  <span className="size-2 animate-bounce rounded-full bg-gold [animation-delay:-0.3s]" />
                  <span className="size-2 animate-bounce rounded-full bg-gold [animation-delay:-0.15s]" />
                  <span className="size-2 animate-bounce rounded-full bg-gold" />
                </span>
              </div>
            ) : null}
            {error ? (
              <p className="text-center text-[13px] text-rose-600" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <form
            className="border-t border-line/70 bg-white px-3 pb-3 pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div className="flex items-end gap-2">
              <label htmlFor="mel-input" className="sr-only">
                {needsName ? "Seu nome" : "Sua dúvida"}
              </label>
              <textarea
                id="mel-input"
                ref={inputRef}
                rows={1}
                maxLength={needsName ? 60 : 500}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={needsName ? "Digite seu nome…" : "Escreva sua dúvida…"}
                className="max-h-28 min-h-11 flex-1 resize-none rounded-2xl border border-line bg-ivory px-4 py-2.5 text-[15px] text-ink outline-none placeholder:text-muted/70 focus:border-champagne focus:ring-4 focus:ring-champagne/15"
                data-testid="mel-input"
              />
              <button
                type="submit"
                disabled={pending || !text.trim()}
                className="grid size-11 shrink-0 place-items-center rounded-full bg-gold-dark text-white transition hover:brightness-110 disabled:opacity-40"
                aria-label="Enviar"
                data-testid="mel-send"
              >
                <SendHorizontal className="size-5" />
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] leading-snug text-muted">
              Assistente virtual: confirme informações importantes com o studio. Não envie dados de saúde ou documentos.{" "}
              <Link href="/privacidade" className="underline underline-offset-2">
                Privacidade
              </Link>
            </p>
          </form>
        </div>
      ) : null}
    </>
  );
}

function referralText(r: MelReferralInfo) {
  const friend = r.friendLabel ? ` Ela ganha ${r.friendLabel} no primeiro agendamento.` : "";
  const validity = r.validDays ? ` (válido por ${r.validDays} dias)` : "";
  return `Funciona assim 💛\n\n1. Você envia o seu link pessoal para uma amiga que ainda não é cliente.${friend}\n2. A indicação fica registrada quando ela agenda pelo seu link.\n3. Depois que ela for atendida, você ganha ${r.rewardLabel} no seu próximo agendamento${validity}. O desconto entra sozinho quando você agendar pelo site com o mesmo WhatsApp e e-mail do seu cadastro.\n\nPara gerar o seu link, informe o WhatsApp e o e-mail que você usou no agendamento:`;
}

function Chip({ children, onClick, testId }: { children: React.ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full border border-champagne/60 bg-white px-3.5 py-2 text-left text-[13px] font-medium text-gold-dark transition hover:border-gold hover:bg-cream"
      data-testid={testId}
    >
      {children}
    </button>
  );
}

/** Horários livres de verdade: cada horário abre o agendamento já com serviço, dia e hora escolhidos. */
function SlotsBox({ slug, availability, onContact, interactive }: { slug: string; availability: MelAvailability; onContact: () => void; interactive: boolean }) {
  const base = `/agendar/${slug}?servico=${availability.serviceId}`;
  return (
    <div className="space-y-3 rounded-2xl bg-white p-3 shadow-soft" data-testid="mel-horarios">
      {availability.days.map((d) => (
        <div key={d.date}>
          <p className="mb-1.5 text-[12.5px] font-medium uppercase tracking-wide text-gold-dark">{d.label}</p>
          <div className="flex flex-wrap gap-1.5">
            {d.times.map((t) => (
              <Link
                key={t}
                href={`${base}&data=${d.date}&hora=${encodeURIComponent(t)}`}
                className="rounded-full bg-cream px-3 py-1.5 text-[13px] font-medium text-gold-deep transition hover:bg-gold-dark hover:text-white"
                data-testid="mel-horario"
              >
                {t}
              </Link>
            ))}
          </div>
        </div>
      ))}
      {interactive ? (
        <div className="flex flex-col gap-1.5 border-t border-line pt-2.5">
          <Link href={base} className="inline-flex items-center justify-center gap-2 rounded-full bg-gold-dark px-4 py-2 text-[13px] font-medium text-white" data-testid="mel-mais-datas">
            <CalendarHeart className="size-4" /> Ver mais datas no calendário
          </Link>
          <button type="button" onClick={onContact} className="text-[12.5px] text-muted underline underline-offset-2" data-testid="mel-horarios-contato">
            Prefiro que me chamem no WhatsApp
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Pedido de contato (follow-up): a dona chama a pessoa no WhatsApp. */
function ContactBox({
  slug,
  visitorName,
  ownerName,
  services,
  defaultService,
  context,
}: {
  slug: string;
  visitorName: string | null;
  ownerName: string;
  services: MelService[];
  defaultService: string | null;
  context: string | null;
}) {
  const [name, setName] = useState(visitorName ?? "");
  const [phone, setPhone] = useState("");
  const [service, setService] = useState(defaultService && services.some((s) => s.name === defaultService) ? defaultService : "");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-[13.5px] text-emerald-800" data-testid="mel-contato-ok">
        <Check className="mt-0.5 size-4 shrink-0" /> Prontinho, {done}! A {ownerName} vai te chamar no WhatsApp para te ajudar. Obrigada pela confiança 💛
      </p>
    );
  }
  const field = "h-11 w-full rounded-full border border-line bg-ivory px-4 text-[14px] outline-none focus:border-champagne focus:ring-4 focus:ring-champagne/15";
  return (
    <form
      className="space-y-2 rounded-2xl bg-white p-3 shadow-soft"
      data-testid="mel-contato-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await melContactAction({ slug, name, phone, service: service || null, context, consent: consent as true });
          if (r.ok) setDone(r.firstName);
          else setError(r.error);
        });
      }}
    >
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
        <PhoneCall className="size-4 text-gold" /> Quero que a {ownerName} me chame
      </p>
      <input className={field} placeholder="Seu nome" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Seu nome" required />
      <input className={field} type="tel" inputMode="tel" autoComplete="tel" placeholder="WhatsApp com DDD" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="WhatsApp com DDD" required />
      <select className={field} value={service} onChange={(e) => setService(e.target.value)} aria-label="Procedimento de interesse">
        <option value="">Procedimento de interesse (opcional)</option>
        {services.map((s) => (
          <option key={s.id} value={s.name}>
            {s.name}
          </option>
        ))}
      </select>
      <label className="flex items-start gap-2 px-1 text-[12px] leading-snug text-muted">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-[#b68d40]" data-testid="mel-contato-consentimento" />
        Autorizo o studio a me chamar no WhatsApp sobre este atendimento.
      </label>
      <button type="submit" disabled={pending || !consent} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gold-dark text-[14px] font-medium text-white disabled:opacity-50" data-testid="mel-contato-enviar">
        {pending ? <Loader2 className="size-4 animate-spin" /> : null} Enviar
      </button>
      {error ? (
        <p className="text-[12.5px] text-rose-600" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function ActionButton({
  action,
  slug,
  bookingHref,
  consultHref,
  whatsappHref,
  instagramHref,
  instagramHandle,
  subscribed,
  discountInterest = false,
  onSubscribed,
}: {
  action: MelAction;
  slug: string;
  bookingHref: string | null;
  consultHref: string;
  whatsappHref: string | null;
  instagramHref: string | null;
  instagramHandle: string | null;
  subscribed: boolean;
  discountInterest?: boolean;
  onSubscribed: () => void;
}) {
  const base = "inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium transition";
  if (action === "agendar" && bookingHref) {
    return (
      <Link href={bookingHref} className={cn(base, "bg-gold-dark text-white hover:brightness-110")} data-testid="mel-action-agendar">
        <CalendarHeart className="size-4" /> Agendar meu horário
      </Link>
    );
  }
  if (action === "consultar") {
    return (
      <Link href={consultHref} className={cn(base, "border border-champagne/70 bg-white text-gold-dark hover:bg-cream")} data-testid="mel-action-consultar">
        <CalendarSearch className="size-4" /> Consultar meu agendamento
      </Link>
    );
  }
  if (action === "whatsapp" && whatsappHref) {
    return (
      <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className={cn(base, "bg-[#1f9d55] text-white hover:bg-[#178246]")} data-testid="mel-action-whatsapp">
        <WhatsAppIcon className="size-4" /> Falar no WhatsApp
      </a>
    );
  }
  if (action === "instagram" && instagramHref) {
    return (
      <a href={instagramHref} target="_blank" rel="noopener noreferrer" className={cn(base, "border border-champagne/70 bg-white text-gold-dark hover:bg-cream")} data-testid="mel-action-instagram">
        <InstagramIcon className="size-4" /> Seguir {instagramHandle ?? "no Instagram"}
      </a>
    );
  }
  if (action === "novidades") return <NovidadesBox slug={slug} subscribed={subscribed} discountInterest={discountInterest} onSubscribed={onSubscribed} />;
  return null;
}

/** Caixa de e-mail dentro do chat. Some só se a pessoa já estava inscrita quando a caixa apareceu. */
function NovidadesBox({
  slug,
  subscribed,
  discountInterest,
  onSubscribed,
}: {
  slug: string;
  subscribed: boolean;
  discountInterest: boolean;
  onSubscribed: () => void;
}) {
  const [alreadySubscribed] = useState(subscribed);
  if (alreadySubscribed) return null;
  return (
    <div className="rounded-2xl bg-white p-3 shadow-soft" data-testid="mel-action-novidades">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-ink">
        <Gift className="size-4 text-gold" /> Promoções, descontos e cupons no seu e-mail
      </p>
      {/* quem perguntou sobre desconto/cupom recebe a etiqueta "Quer saber de descontos" */}
      <NewsletterForm slug={slug} source="assistente" interest={discountInterest ? "desconto" : undefined} compact onDone={onSubscribed} />
    </div>
  );
}

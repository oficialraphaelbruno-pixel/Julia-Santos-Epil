"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  CalendarDays,
  Clock,
  Globe,
  LayoutDashboard,
  LogOut,
  Landmark,
  Menu,
  TicketPercent,
  MessagesSquare,
  Plug,
  Plus,
  Settings,
  ShieldCheck,
  HeartHandshake,
  Stamp,
  BellRing,
  FileBarChart,
  HelpCircle,
  Handshake,
  Link2,
  Bell,
  Gift,
  Mail,
  MessageCircleHeart,
  Sparkles,
  Users,
  X,
  Megaphone,
} from "lucide-react";
import { BrandLogo } from "@/components/site/brand-logo";
import { logoutAction } from "@/app/admin/auth-actions";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/admin/theme-toggle";
import { NotificationBell } from "@/components/admin/notification-bell";

interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: typeof Users;
  /** Só aparece para o administrador geral. */
  platformOnly?: boolean;
  /** Só aparece para a proprietária e o administrador geral. */
  ownerOnly?: boolean;
  /** Some do menu quando a área estiver bloqueada. */
  hideWhenLocked?: string;
}

/** Ícone da Mel (avatar) no menu, no lugar de um ícone genérico. */
const MelIcon = (({ className }: { className?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element -- ícone pequeno do menu
  <img src="/brand/mel-avatar-v2.webp" alt="" aria-hidden className={cn(className, "rounded-full object-contain")} />
)) as unknown as typeof Users;

export const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Painel de Controle", short: "Painel", icon: LayoutDashboard },
  { href: "/admin/agenda", label: "Agenda", short: "Agenda", icon: CalendarDays },
  { href: "/admin/lista-de-espera", label: "Lista de espera", short: "Espera", icon: BellRing },
  { href: "/admin/insights", label: "Insights do site", short: "Insights", icon: BarChart3 },
  { href: "/admin/resumo", label: "Resumo do mês", short: "Resumo", icon: FileBarChart, platformOnly: true },
  { href: "/admin/anuncios", label: "Anúncios", short: "Anúncios", icon: Megaphone, ownerOnly: true },
  { href: "/admin/clientes", label: "Clientes", short: "Clientes", icon: Users },
  { href: "/admin/servicos", label: "Serviços", short: "Serviços", icon: Sparkles },
  { href: "/admin/financeiro", label: "Financeiro", short: "Financeiro", icon: Landmark, hideWhenLocked: "financeiro" },
  { href: "/admin/socios", label: "Sócios e pró-labore", short: "Sócios", icon: Handshake, platformOnly: true },
  { href: "/admin/cupons", label: "Cupons", short: "Cupons", icon: TicketPercent },
  { href: "/admin/indicacoes", label: "Indicações", short: "Indicações", icon: HeartHandshake },
  { href: "/admin/fidelidade", label: "Fidelidade", short: "Fidelidade", icon: Stamp },
  { href: "/admin/vale-presente", label: "Vale-presente", short: "Vale", icon: Gift, platformOnly: true },
  { href: "/admin/horarios", label: "Horários e bloqueios", short: "Horários", icon: Clock },
  { href: "/admin/agendamento-online", label: "Agendamento Online", short: "Online", icon: Globe },
  { href: "/admin/comunicacao", label: "Comunicação", short: "Mensagens", icon: MessagesSquare },
  { href: "/admin/emails", label: "E-mails (novidades)", short: "E-mails", icon: Mail },
  { href: "/admin/assistente", label: "FAQ e assistente Mel", short: "FAQ e Mel", icon: HelpCircle },
  { href: "/admin/sorteios", label: "Sorteios", short: "Sorteios", icon: Gift },
  { href: "/admin/follow-up", label: "Follow-up", short: "Follow-up", icon: MessageCircleHeart },
  { href: "/admin/notificacoes", label: "Notificações", short: "Avisos", icon: Bell },
  { href: "/admin/links", label: "Links para enviar", short: "Links", icon: Link2 },
  { href: "/admin/integracoes", label: "Integrações", short: "Integrações", icon: Plug },
  { href: "/admin/configuracoes", label: "Configurações", short: "Config.", icon: Settings },
  { href: "/admin/mel-analista", label: "Mel Analista", short: "Mel Analista", icon: MelIcon, platformOnly: true },
  { href: "/admin/usuarios", label: "Usuários e permissões", short: "Usuários", icon: ShieldCheck, platformOnly: true },
];

/** Itens visíveis para a usuária atual. */
export function visibleNav(isPlatformAdmin: boolean, lockedAreas: string[], isOwner = false) {
  return NAV_ITEMS.filter((i) => (!i.platformOnly || isPlatformAdmin) && (!i.ownerOnly || isOwner || isPlatformAdmin) && !(i.hideWhenLocked && lockedAreas.includes(i.hideWhenLocked)));
}

function isActive(path: string, href: string) {
  return href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/");
}

export function AdminSidebar({
  logo,
  businessName,
  email,
  dark,
  isPlatformAdmin = false,
  isOwner = false,
  lockedAreas = [],
}: {
  logo: string | null;
  businessName: string;
  email: string;
  dark: boolean;
  isPlatformAdmin?: boolean;
  isOwner?: boolean;
  lockedAreas?: string[];
}) {
  const path = usePathname();
  const items = visibleNav(isPlatformAdmin, lockedAreas, isOwner);
  return (
    <aside className="sticky top-0 hidden h-dvh w-68 shrink-0 flex-col border-r border-line/80 bg-white lg:flex">
      <div className="flex items-start justify-between gap-2 pb-4 pl-6 pr-4 pt-7">
        <Link href="/admin" aria-label="Painel">
          <BrandLogo src={logo} name={businessName} className="h-16 w-[100px]" priority />
        </Link>
        <div className="flex items-center gap-1">
          <NotificationBell />
          <ThemeToggle initialDark={dark} compact />
        </div>
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Painel administrativo">
        {items.map((item) => {
          const active = isActive(path, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14px] transition",
                active ? "bg-ivory font-medium text-gold-deep shadow-[inset_2px_0_0_#b68d40]" : "text-ink/70 hover:bg-ivory/70 hover:text-ink",
              )}
            >
              <item.icon className={cn("size-[18px]", active ? "text-gold" : "text-ink/40 group-hover:text-gold")} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-line/70 p-4">
        <p className="truncate px-2 text-xs text-muted" data-sensitive>
          {email}
        </p>
        <ThemeToggle initialDark={dark} className="mt-2" />
        <form action={logoutAction}>
          <button type="submit" className="mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-2 text-sm text-ink/70 transition hover:bg-ivory hover:text-ink">
            <LogOut className="size-4" /> Sair
          </button>
        </form>
      </div>
    </aside>
  );
}

export function AdminMobileNav({
  logo,
  businessName,
  dark,
  isPlatformAdmin = false,
  isOwner = false,
  lockedAreas = [],
}: {
  logo: string | null;
  businessName: string;
  dark: boolean;
  isPlatformAdmin?: boolean;
  isOwner?: boolean;
  lockedAreas?: string[];
}) {
  const path = usePathname();
  const items = visibleNav(isPlatformAdmin, lockedAreas, isOwner);
  const [open, setOpen] = useState(false);
  const bottom = [NAV_ITEMS[0], NAV_ITEMS[1], null, NAV_ITEMS[2]];

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line/70 bg-white/90 px-4 backdrop-blur lg:hidden">
        <Link href="/admin" aria-label="Painel">
          <BrandLogo src={logo} name={businessName} className="h-11 w-[70px]" priority />
        </Link>
        <div className="flex items-center gap-1">
          <span className="font-display text-[15px] text-ink/80">Studio Manager</span>
          <NotificationBell align="right" />
          <ThemeToggle initialDark={dark} compact />
        </div>
      </header>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line/80 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        aria-label="Navegação"
      >
        {bottom.map((item, i) =>
          item ? (
            <Link
              key={item.href}
              href={item.href}
              className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px]", isActive(path, item.href) ? "text-gold-dark" : "text-ink/50")}
            >
              <item.icon className="size-5" />
              {item.short}
            </Link>
          ) : (
            <Link key={`new-${i}`} href="/admin/agenda/novo" className="flex items-center justify-center" aria-label="Novo agendamento">
              <span className="-mt-6 grid size-14 place-items-center rounded-full bg-[linear-gradient(135deg,#c9a35f,#92702e)] text-white shadow-lift">
                <Plus className="size-6" />
              </span>
            </Link>
          ),
        )}
        <button type="button" onClick={() => setOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] text-ink/50">
          <Menu className="size-5" /> Mais
        </button>
      </nav>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-ink/40" aria-label="Fechar menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 animate-fade-up rounded-t-3xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-display text-lg">Menu</p>
              <button onClick={() => setOpen(false)} className="rounded-full p-2 hover:bg-ivory" aria-label="Fechar">
                <X className="size-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-2xl border p-3 text-center text-[12px]",
                    isActive(path, item.href) ? "border-champagne bg-ivory text-gold-deep" : "border-line text-ink/70",
                  )}
                >
                  <item.icon className="size-5 text-gold" />
                  {item.short}
                </Link>
              ))}
              <form action={logoutAction} className="contents">
                <button type="submit" className="flex flex-col items-center gap-2 rounded-2xl border border-line p-3 text-[12px] text-ink/70">
                  <LogOut className="size-5 text-gold" /> Sair
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

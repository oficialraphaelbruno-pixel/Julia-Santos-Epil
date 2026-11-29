import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "@/components/site/brand-logo";

/** Cabeçalho simples das páginas avulsas (Dúvidas, Quiz, Pós-atendimento). */
export function SimpleHeader({ logo, name }: { logo: string | null; name: string }) {
  return (
    <header className="border-b border-line/60">
      <div className="mx-auto flex h-18 max-w-3xl items-center justify-between px-5">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-gold-dark">
          <ArrowLeft className="size-4" /> Site
        </Link>
        <BrandLogo src={logo} name={name} className="h-11 w-[70px]" />
      </div>
    </header>
  );
}

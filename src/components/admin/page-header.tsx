import { PrivacyToggle } from "@/components/admin/privacy-toggle";

export function PageHeader({
  title,
  description,
  actions,
  privacy = true,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Mostra o olhinho para esconder os dados da página (padrão: sim). */
  privacy?: boolean;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-[1.9rem] leading-tight text-ink sm:text-[2.2rem]">{title}</h1>
        {description ? <div className="mt-1.5 text-[15px] text-muted">{description}</div> : null}
      </div>
      {actions || privacy ? (
        <div className="flex flex-wrap items-center gap-2">
          {privacy ? <PrivacyToggle /> : null}
          {actions}
        </div>
      ) : null}
    </div>
  );
}

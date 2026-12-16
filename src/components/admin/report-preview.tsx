"use client";
import { useRef } from "react";

/** Prévia do e-mail do resumo: a moldura cresce até caber o conteúdo inteiro. */
export function ReportPreview({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  return (
    <iframe
      ref={ref}
      title="Prévia do resumo"
      srcDoc={html}
      className="w-full rounded-3xl border border-line bg-[#f6efe3]"
      style={{ height: 1900 }}
      data-sensitive
      data-testid="report-preview"
      onLoad={() => {
        const doc = ref.current?.contentDocument;
        if (ref.current && doc) ref.current.style.height = `${doc.documentElement.scrollHeight + 20}px`;
      }}
    />
  );
}

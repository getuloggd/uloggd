"use client";

import { Download, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * A copy of everything, from the screen that covers everything else.
 *
 * A suspended person's first worry is what happens to what they wrote, and
 * the export lives in settings, which this takeover covers. The same
 * document settings downloads, built from the same session-only read.
 */
export function SuspensionExport({
  lang,
  username,
  className,
}: {
  lang: UiLang;
  username: string | null;
  className: string;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  async function download() {
    if (pending) return;
    setPending(true);
    setState("idle");
    const { data, error } = await settle(
      api.get<{ data: unknown }>("/account/export"),
    );
    setPending(false);
    if (error || !data) {
      setState("failed");
      return;
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `uloggd-${username ?? "conta"}-${new Date().toISOString().slice(0, 10)}.json`;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    // Revoked in the same tick, some browsers dropped the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setState("done");
  }

  return (
    <div className="grid min-w-0 gap-1.5">
      <button
        type="button"
        className={cn(className)}
        disabled={pending}
        data-ui
        onClick={() => void download()}
      >
        {pending ? (
          <LoaderCircle className="spin" size={15} aria-hidden />
        ) : (
          <Download size={15} aria-hidden />
        )}
        {tri(
          lang,
          "Baixar meus dados",
          "Download my data",
          "Descargar mis datos",
        )}
      </button>
      <p
        className={cn(
          "m-0 text-11",
          state === "failed" ? "text-danger" : "text-muted",
        )}
        role="status"
      >
        {state === "done"
          ? tri(
              lang,
              "Arquivo gerado. Confira os downloads do navegador.",
              "File ready. Check your browser's downloads.",
              "Archivo generado. Revisa las descargas del navegador.",
            )
          : state === "failed"
            ? tri(
                lang,
                "Não foi possível gerar o arquivo. Tente de novo.",
                "Could not create the file. Try again.",
                "No se pudo generar el archivo. Inténtalo de nuevo.",
              )
            : null}
      </p>
    </div>
  );
}

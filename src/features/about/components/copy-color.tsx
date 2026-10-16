"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** A swatch's hex code, copied on a click, with a moment of confirmation. */
export function CopyColor({ hex, lang }: { hex: string; lang: UiLang }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(hex);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // A browser that refuses the clipboard leaves the code on screen to copy.
    }
  }

  return (
    <button
      type="button"
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-6 px-1.5 py-1 font-mono text-12 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
      onClick={copy}
      aria-label={tri(lang, `Copiar ${hex}`, `Copy ${hex}`, `Copiar ${hex}`)}
      data-ui
    >
      {hex}
      {copied ? (
        <Check size={13} className="text-success" aria-hidden />
      ) : (
        <Copy size={13} aria-hidden />
      )}
      <span className="sr-only" aria-live="polite">
        {copied ? tri(lang, "Copiado", "Copied", "Copiado") : ""}
      </span>
    </button>
  );
}

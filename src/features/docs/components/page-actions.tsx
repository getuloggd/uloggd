"use client";

import { useState } from "react";
import { Check, ChevronDown, Copy, FileText } from "lucide-react";
import { SiClaude, SiPerplexity } from "react-icons/si";
import { RiOpenaiFill } from "react-icons/ri";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const half =
  "inline-flex h-8 cursor-pointer items-center gap-1.5 border border-fd-border bg-fd-card text-13 font-medium text-fd-foreground transition-colors duration-(--motion-quick) hover:bg-fd-accent focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright";

/**
 * "Copiar página", the way platform docs offer it: the page as Markdown to
 * the clipboard in one click, and beside it the other ways to take it along,
 * as raw Markdown or into an assistant that reads it from its address.
 */
export function PageActions({ lang, slug }: { lang: UiLang; slug: string }) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const [copied, setCopied] = useState(false);
  const markdownPath = `/api/docs/markdown?lang=${lang}&slug=${encodeURIComponent(slug)}`;

  async function copy() {
    try {
      const response = await fetch(markdownPath);
      if (!response.ok) return;
      await navigator.clipboard.writeText(await response.text());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The clipboard can be refused; the button just does not confirm.
    }
  }

  function ask(base: string) {
    const page = `${window.location.origin}${window.location.pathname}`;
    const prompt = t(
      `Leia ${page} para que eu possa fazer perguntas sobre ela.`,
      `Read ${page} so I can ask questions about it.`,
      `Lee ${page} para que pueda hacer preguntas sobre ella.`,
    );
    window.open(`${base}${encodeURIComponent(prompt)}`, "_blank", "noopener");
  }

  return (
    <div className="flex items-center">
      <button
        type="button"
        className={cn(half, "rounded-l-8 px-3")}
        onClick={() => void copy()}
        data-ui
      >
        {copied ? (
          <Check size={14} aria-hidden />
        ) : (
          <Copy size={14} aria-hidden />
        )}
        {copied
          ? t("Copiada", "Copied", "Copiada")
          : t("Copiar página", "Copy page", "Copiar página")}
      </button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className={cn(half, "-ml-px rounded-r-8 px-2")}
            aria-label={t("Mais opções", "More options", "Más opciones")}
            data-ui
          >
            <ChevronDown size={14} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="w-64 p-1.5"
            align="end"
            sideOffset={6}
          >
            <DropdownMenu.Item onSelect={() => void copy()}>
              <Copy size={16} />
              <span className="flex flex-col">
                {t("Copiar página", "Copy page", "Copiar página")}
                <small className="text-11 font-normal text-muted">
                  {t(
                    "Como Markdown, para LLMs",
                    "As Markdown for LLMs",
                    "Como Markdown, para LLMs",
                  )}
                </small>
              </span>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => window.open(markdownPath, "_blank", "noopener")}
            >
              <FileText size={16} />
              <span className="flex flex-col">
                {t(
                  "Ver como Markdown",
                  "View as Markdown",
                  "Ver como Markdown",
                )}
                <small className="text-11 font-normal text-muted">
                  {t(
                    "A página em texto puro",
                    "This page as plain text",
                    "La página en texto plano",
                  )}
                </small>
              </span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item
              onSelect={() => ask("https://chatgpt.com/?hints=search&q=")}
            >
              <RiOpenaiFill size={16} />
              {t("Abrir no ChatGPT", "Open in ChatGPT", "Abrir en ChatGPT")}
            </DropdownMenu.Item>
            <DropdownMenu.Item onSelect={() => ask("https://claude.ai/new?q=")}>
              <SiClaude size={16} />
              {t("Abrir no Claude", "Open in Claude", "Abrir en Claude")}
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => ask("https://www.perplexity.ai/search?q=")}
            >
              <SiPerplexity size={16} />
              {t(
                "Abrir no Perplexity",
                "Open in Perplexity",
                "Abrir en Perplexity",
              )}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

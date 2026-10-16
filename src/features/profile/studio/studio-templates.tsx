"use client";

import { X } from "lucide-react";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { secondaryActionClass } from "@/components/shared/page-sections";
import {
  ALL_TEMPLATES,
  type SectionOutline,
} from "@/features/profile/layout/layout-templates";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { SpansGlyph } from "./studio-menus";
import { langIndex } from "./studio-text";
import {
  dialogClass,
  iconButtonClass,
  overlayClass,
  publishButtonClass,
} from "./studio-ui";

/**
 * The layout templates: each drawn small from its sections (columns, or a
 * canvas as a box of its shape), with its name and what it is for. Picking one is not applying it: the footer
 * says the layout on screen will be replaced and that undo brings it back,
 * and only "Use template" replaces it, as one step of the history.
 */
export function TemplatesDialog({
  open,
  onOpenChange,
  lang,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: UiLang;
  onApply: (templateId: string) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const index = langIndex(lang);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setChosen(null);
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content
          data-studio-templates
          className={cn(
            dialogClass,
            "max-h-[min(720px,calc(100dvh-24px))] w-[min(760px,calc(100vw-24px))] gap-0 p-0",
          )}
        >
          <header className="flex flex-none items-start justify-between gap-3 border-b border-line py-4 pr-3 pl-5">
            <div className="flex min-w-0 flex-col gap-1">
              <Dialog.Title className="text-17 font-semibold text-balance">
                {tri(
                  lang,
                  "Modelos de layout",
                  "Layout templates",
                  "Plantillas de diseño",
                )}
              </Dialog.Title>
              <Dialog.Description className="text-12 leading-normal text-pretty text-dim">
                {tri(
                  lang,
                  "Um ponto de partida pronto, que você muda como quiser. O cabeçalho do perfil e as opções da página continuam os seus.",
                  "A finished starting point that you change as you like. Your profile header and the page's settings stay yours.",
                  "Un punto de partida listo, que cambias como quieras. El encabezado del perfil y las opciones de la página siguen siendo tuyos.",
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label={uiText(lang).close}
              data-ui
              className={iconButtonClass}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <div
            role="group"
            aria-label={tri(lang, "Modelos", "Templates", "Plantillas")}
            className="grid min-h-0 flex-1 auto-rows-min gap-2 overflow-y-auto overscroll-contain p-3 sm:grid-cols-2 sm:p-4 md:grid-cols-3"
          >
            {ALL_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                data-ui
                data-motion="none"
                data-template={template.id}
                aria-pressed={chosen === template.id}
                onClick={() => setChosen(template.id)}
                className="group/template grid cursor-pointer grid-cols-[88px_minmax(0,1fr)] items-start gap-3 rounded-12 border border-line bg-panel p-2.5 text-left transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:border-brand/55 aria-pressed:bg-brand-wash sm:grid-cols-1"
              >
                <TemplateThumbnail outline={template.outline} />
                <span className="flex min-w-0 flex-col gap-0.5 sm:px-0.5 sm:pb-0.5">
                  <span className="truncate text-13 font-semibold text-fg">
                    {template.name[index]}
                  </span>
                  <span className="text-11 leading-normal text-pretty text-muted">
                    {template.description[index]}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <footer className="flex flex-none flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-line px-5 py-4">
            <p className="min-w-0 flex-1 basis-56 text-12 leading-normal text-pretty text-muted">
              {tri(
                lang,
                "Seu layout atual será substituído; você pode desfazer.",
                "Your current layout will be replaced; you can undo it.",
                "Tu diseño actual será reemplazado; puedes deshacerlo.",
              )}
            </p>
            <div className="flex flex-none gap-2">
              <Dialog.Close
                data-ui
                className={cn(secondaryActionClass, "min-h-10 cursor-pointer")}
              >
                {uiText(lang).cancel}
              </Dialog.Close>
              <button
                type="button"
                data-ui
                data-studio-apply-template
                aria-disabled={chosen ? undefined : true}
                onClick={() => {
                  if (!chosen) return;
                  onOpenChange(false);
                  setChosen(null);
                  onApply(chosen);
                }}
                className={cn(
                  publishButtonClass,
                  "min-h-10 rounded-10 px-4 text-13",
                  !chosen &&
                    "cursor-not-allowed bg-raised text-muted hover:bg-raised",
                )}
              >
                {tri(lang, "Usar modelo", "Use template", "Usar plantilla")}
              </button>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * A template's sections drawn small: a row of columns per flow section, and
 * a canvas as a box of its aspect, as wide as the row, so a poster reads as
 * a poster.
 */
function TemplateThumbnail({
  outline,
}: {
  outline: readonly SectionOutline[];
}) {
  return (
    <span
      aria-hidden
      className="flex h-16 flex-col gap-1 overflow-hidden rounded-8 border border-line bg-inset p-1.5 text-muted transition-colors duration-(--motion-quick) group-hover/template:text-dim group-aria-pressed/template:text-brand-bright sm:h-20 sm:gap-1.5 sm:p-2.5"
    >
      {outline.map((section, row) =>
        "canvas" in section ? (
          <span
            key={row}
            data-template-canvas
            className="flex min-h-0 flex-[2] items-center justify-center"
          >
            {/* As tall as its row, its width from its aspect: the shape is
                what matters, not filling the row. */}
            <span
              className="h-full max-w-full rounded-2 border-[1.5px] border-current bg-current/15"
              style={{ aspectRatio: `1 / ${section.canvas}` }}
            />
          </span>
        ) : (
          <SpansGlyph
            key={row}
            spans={section}
            className={cn(
              "h-auto min-h-0 w-full gap-1 sm:gap-1.5",
              // The first section holds the header: the tallest row.
              row === 0 ? "flex-[1.6]" : "flex-1",
            )}
          />
        ),
      )}
    </span>
  );
}

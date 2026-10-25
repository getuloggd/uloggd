"use client";

import { CircleHelp, X } from "lucide-react";
import dynamic from "next/dynamic";
import { iconButtonClass, type ButtonSize } from "@/components/ui/button";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderBarClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { DialectName } from "@/shared/text/markdown/dialects";
import type { FormatSurface } from "./format-help";

const loadBody = () => import("./format-help-body");

/** The guide's rows while its chunk is on its way: a name, then two cells. */
function FormatHelpSkeleton() {
  return (
    <div className="grid gap-3" aria-busy="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className="grid gap-2 border-t border-line py-3 first:border-t-0"
        >
          <span className="skeleton-block h-3.5 w-24 rounded-full" />
          <div className="grid grid-cols-2 gap-3">
            <span className="skeleton-block h-7 rounded-6" />
            <span className="skeleton-block h-3.5 w-3/5 self-center rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/*
 * The guide, its words and the renderers it draws the looks with load only
 * when the button is wanted (docs/architecture/rich-text.md, section 8):
 * the chunk when the pointer or focus reaches the button, the renderer
 * when the dialog draws a look.
 */
const FormatHelpBody = dynamic(
  () => loadBody().then((module) => module.FormatHelpBody),
  { ssr: false, loading: () => <FormatHelpSkeleton /> },
);

/**
 * The "?" beside a rich text field's emoji button: a dialog listing the
 * formatting this field accepts (`format-help.ts`), read from its dialect,
 * so a format that works in a review and not in a comment reads as the
 * field's rule rather than the site's mistake (the owner, 2026-10-25).
 *
 * Drawn by the server, off until the page comes alive, as the emoji button
 * is. A modal on the site's skin, a sheet on a phone; its veil is drawn
 * even inside another dialog (`forceRender`), since a field is often in
 * one. Escape and the X close it, focus back on this button.
 */
export function FormatHelpButton({
  dialect,
  surface,
  lang,
  limit,
  disabled,
  size = "sm",
  className,
}: {
  dialect: DialectName;
  surface: FormatSurface;
  lang: UiLang;
  /** The field's limit, as its counter counts it, or null. */
  limit: number | null;
  disabled?: boolean;
  size?: ButtonSize;
  className?: string;
}) {
  const label = tri(
    lang,
    "Formatação aceita",
    "Accepted formatting",
    "Formato aceptado",
  );
  const preload = () => void loadBody();
  return (
    <Dialog.Root>
      <Tooltip label={label}>
        <Dialog.Trigger
          className={iconButtonClass({ size, className })}
          data-ui
          data-format-help-button=""
          aria-label={label}
          disabled={disabled}
          onPointerEnter={preload}
          onFocus={preload}
        >
          <CircleHelp size={16} aria-hidden />
        </Dialog.Trigger>
      </Tooltip>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} forceRender />
        <Dialog.Content
          className={dialogPopupClass({
            size: "md",
            inset: "flush",
            className: "overflow-hidden",
          })}
        >
          <header className={dialogHeaderBarClass}>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>{label}</Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Cada campo aceita formatações diferentes. Neste, você pode usar:",
                  "Each field takes different formatting. In this one you can use:",
                  "Cada campo acepta formatos distintos. En este puedes usar:",
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={uiText(lang).close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] sm:pb-5">
            <FormatHelpBody
              dialect={dialect}
              surface={surface}
              lang={lang}
              limit={limit}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

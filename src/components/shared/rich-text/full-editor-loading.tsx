"use client";

import { useParams } from "next/navigation";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  fullFootClass,
  fullFrameClass,
  fullTabsRowClass,
  fullToolbarClass,
  fullToolbarRowClass,
} from "./editor-classes";

/**
 * The editor's frame while its chunk downloads, or while TipTap makes the
 * editor on its first effect: the tabs, the bar and a few lines, in the
 * editor's own 336px, so the dialog or the settings around it do not jump.
 * `skeleton-block`, so the fill and the pulse are every other
 * placeholder's. `next/dynamic` passes no props, so the language comes
 * from the route unless it is given.
 *
 * Moved from `lazy-markdown-editor.tsx`, which draws it too until the
 * Markdown editor goes (phase 6): both editors have the same frame, but
 * the rich text editor shows its length at the foot (`lengthRow`), in the
 * same height, where the Markdown editor has it by the tabs. A file of its
 * own because the editor draws it as well, until TipTap has made the
 * editor, and the loader importing the editor that imports the loader
 * would be a cycle.
 */
export function FullEditorLoading({
  lang,
  lengthRow = false,
}: {
  lang?: UiLang;
  lengthRow?: boolean;
}) {
  const params = useParams<{ lang?: string }>();
  const route = params?.lang;
  const ui: UiLang =
    lang ?? (route === "en" || route === "es" ? route : "pt-BR");
  return (
    <div className={cn(fullFrameClass, "min-h-84")} aria-busy="true">
      <span className="sr-only">
        {tri(
          ui,
          "Carregando o editor de texto…",
          "Loading the text editor…",
          "Cargando el editor de texto…",
        )}
      </span>
      <div className={fullTabsRowClass} aria-hidden="true">
        <TabBarSkeleton count={2} className="self-stretch overflow-visible" />
      </div>
      <div className={fullToolbarClass} aria-hidden="true">
        <div className={fullToolbarRowClass}>
          {Array.from({ length: 7 }, (_, index) => (
            <span
              className="skeleton-block size-7.25 flex-none rounded-6"
              key={index}
            />
          ))}
        </div>
      </div>
      <div
        className={cn(
          "flex flex-col gap-3 px-4 py-4.5",
          lengthRow ? "min-h-56" : "min-h-62.5",
        )}
        aria-hidden="true"
      >
        <span className="skeleton-block h-2.25 w-[min(72%,440px)] rounded-full" />
        <span className="skeleton-block h-2.25 w-[min(55%,330px)] rounded-full" />
        <span className="skeleton-block h-2.25 w-[min(64%,380px)] rounded-full" />
      </div>
      {lengthRow && (
        <div className={cn(fullFootClass, "justify-end")} aria-hidden="true">
          <span className="skeleton-block h-1 w-12 rounded-full" />
          <span className="skeleton-block h-2 w-14 rounded-full" />
        </div>
      )}
    </div>
  );
}

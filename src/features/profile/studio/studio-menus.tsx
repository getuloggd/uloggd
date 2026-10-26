"use client";

import { ArrowRightLeft } from "lucide-react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { SECTION_TEMPLATES } from "@/features/profile/layout/layout-operations";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { useStudioActions } from "./studio-context";
import { barButtonClass } from "./studio-ui";

/**
 * The pieces the canvas, the layers and the properties share to talk about
 * columns: a section's columns drawn small, their names, the list of section
 * templates and the "Move to..." menu.
 */

/** A section's columns drawn small: [4, 8] is a narrow box beside a wide one. */
export function SpansGlyph({
  spans,
  highlight,
  className,
}: {
  spans: readonly number[];
  /** One column drawn in the accent: "this one". */
  highlight?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("grid h-4 w-12 flex-none grid-cols-12 gap-0.5", className)}
    >
      {spans.map((span, index) => (
        <span
          key={index}
          className={cn(
            "rounded-2 bg-current",
            highlight === undefined
              ? "opacity-70"
              : index === highlight
                ? "text-brand-bright"
                : "opacity-30",
          )}
          style={{ gridColumn: `span ${span} / span ${span}` }}
        />
      ))}
    </span>
  );
}

export function spansLabel(lang: UiLang, spans: readonly number[]) {
  return spans.length === 1
    ? tri(lang, "Uma coluna", "One column", "Una columna")
    : tri(
        lang,
        `${spans.length} colunas, ${spans.join(" + ")}`,
        `${spans.length} columns, ${spans.join(" + ")}`,
        `${spans.length} columnas, ${spans.join(" + ")}`,
      );
}

/** Every section template as menu items, for "Add section" menus. */
export function SectionTemplateItems({
  lang,
  onPick,
}: {
  lang: UiLang;
  onPick: (spans: readonly number[]) => void;
}) {
  return (
    <>
      {SECTION_TEMPLATES.map((spans) => (
        <DropdownMenu.Item key={spans.join("-")} onSelect={() => onPick(spans)}>
          <SpansGlyph spans={spans} />
          {spansLabel(lang, spans)}
        </DropdownMenu.Item>
      ))}
    </>
  );
}

/** "Move to...": every column, by section and position, the current one marked. */
export function MoveToMenu({
  blockId,
  lang,
  labelled,
}: {
  blockId: string;
  lang: UiLang;
  /** A labelled button (the properties panel) instead of an icon (the toolbar). */
  labelled?: boolean;
}) {
  const label = tri(lang, "Mover para…", "Move to…", "Mover a…");
  const trigger = (
    <DropdownMenu.Trigger asChild>
      <button
        type="button"
        data-ui
        data-motion="none"
        aria-label={labelled ? undefined : label}
        className={
          labelled
            ? barButtonClass
            : "inline-grid size-7 flex-none cursor-pointer place-items-center rounded-7 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-popup-open:bg-hover pointer-coarse:size-11"
        }
      >
        <ArrowRightLeft size={14} aria-hidden />
        {labelled && label}
      </button>
    </DropdownMenu.Trigger>
  );
  return (
    <DropdownMenu.Root>
      {labelled ? trigger : <Tooltip label={label}>{trigger}</Tooltip>}
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="w-72">
          {/* The labelled button already says it, right above the menu. */}
          {!labelled && <DropdownMenu.Label>{label}</DropdownMenu.Label>}
          <MoveToItems blockId={blockId} lang={lang} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The menu's items, read when it opens: the canvas's blocks are memoised and
 * do not redraw when another column fills up, the open menu does.
 */
function MoveToItems({ blockId, lang }: { blockId: string; lang: UiLang }) {
  const actions = useStudioActions();
  return (
    <>
      {actions.columnChoices(blockId).map((choice) => (
        <DropdownMenu.Item
          key={choice.id}
          disabled={choice.current || choice.full}
          onSelect={() => actions.moveBlockTo(blockId, choice.id)}
        >
          <SpansGlyph
            spans={choice.spans}
            highlight={choice.column}
            className="w-9"
          />
          <span className="min-w-0 flex-1 truncate">{choice.label}</span>
          {(choice.current || choice.full) && (
            <span className="text-10 text-muted">
              {choice.current
                ? tri(lang, "atual", "current", "actual")
                : tri(lang, "cheia", "full", "llena")}
            </span>
          )}
        </DropdownMenu.Item>
      ))}
    </>
  );
}

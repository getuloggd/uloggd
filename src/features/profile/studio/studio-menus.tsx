"use client";

import { ContextMenu } from "@base-ui/react/context-menu";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Blend,
  BringToFront,
  Check,
  ClipboardPaste,
  Copy,
  CopyPlus,
  EllipsisVertical,
  Frame,
  Lock,
  LockOpen,
  Scissors,
  SendToBack,
  Trash2,
} from "lucide-react";
import type { ReactElement } from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { SECTION_TEMPLATES } from "@/features/profile/layout/layout-operations";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  OPACITY_CHOICES,
  addCanvasText,
  elementMenuText,
  type OpacityChoice,
} from "./studio-chrome-text";
import { useStudioActions } from "./studio-context";
import { barButtonClass, iconButtonClass } from "./studio-ui";

/**
 * The pieces the canvas, the layers and the properties share to talk about
 * columns: a section's columns drawn small, their names, the list of section
 * templates and the "Move to..." menu; and the menu of an element on a
 * canvas, opened with a right-click, a long press, Shift+F10 or its button.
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

/**
 * Every section template as menu items, for "Add section" menus; with
 * `onAddCanvas`, a canvas (free placement) after them.
 */
export function SectionTemplateItems({
  lang,
  onPick,
  onAddCanvas,
}: {
  lang: UiLang;
  onPick: (spans: readonly number[]) => void;
  onAddCanvas?: () => void;
}) {
  return (
    <>
      {SECTION_TEMPLATES.map((spans) => (
        <DropdownMenu.Item key={spans.join("-")} onSelect={() => onPick(spans)}>
          <SpansGlyph spans={spans} />
          {spansLabel(lang, spans)}
        </DropdownMenu.Item>
      ))}
      {onAddCanvas && (
        <>
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={onAddCanvas} data-studio-add-canvas>
            <Frame size={15} aria-hidden />
            {addCanvasText(lang)}
          </DropdownMenu.Item>
        </>
      )}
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
          <DropdownMenu.Label>{label}</DropdownMenu.Label>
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

/** What the element menu can do; the workspace owns every one. */
export type ElementMenuActions = {
  onDuplicate: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  /** Lock the selection, or unlock it when `locked`. */
  onLock: (locked: boolean) => void;
  onBringToFront: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onSendToBack: () => void;
  onOpacity: (opacity: OpacityChoice) => void;
  onDelete: () => void;
};

export type ElementMenuState = {
  lang: UiLang;
  /** The selection is locked: moving, resizing and deleting are off. */
  locked: boolean;
  /** Something was copied or cut, so "Paste" has something to paste. */
  canPaste: boolean;
  /** How many elements are selected, for the rows that act on all of them. */
  count: number;
  /** The selection's opacity, when it is one value; marks the row. */
  opacity?: number;
};

/**
 * The menu of an element on a canvas. As a context menu (`trigger` left
 * out) it wraps the element: a right-click, a long press on a touch screen
 * or Shift+F10 on the focused element open it, and the site's own context
 * menu stays shut. As a button (`trigger="button"`) it is a kebab for the
 * element's toolbar and the layers, with the same rows.
 */
export function ElementContextMenu({
  trigger,
  children,
  className,
  ...menu
}: ElementMenuState &
  ElementMenuActions & {
    trigger?: "context" | "button";
    /** The element the menu belongs to, in context mode: one element. */
    children?: ReactElement;
    /** The button's extra classes, in button mode. */
    className?: string;
  }) {
  const text = elementMenuText(menu.lang, menu);
  if (trigger === "button")
    return (
      <DropdownMenu.Root>
        <Tooltip label={text.more}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              data-ui
              data-motion="none"
              data-studio-element-menu
              aria-label={text.more}
              className={cn(
                iconButtonClass,
                "data-popup-open:bg-hover",
                className,
              )}
            >
              <EllipsisVertical size={16} aria-hidden />
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="w-64"
            aria-label={text.menu}
          >
            <ElementMenuItems {...menu} />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    );
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={children}
        // The site's context menu listens above the editor; the element's
        // menu is this one, so the event stops here.
        onContextMenu={(event) => event.stopPropagation()}
      />
      <ContextMenu.Portal>
        <ContextMenu.Positioner
          className="z-(--layer-popover)"
          sideOffset={4}
          collisionPadding={8}
        >
          <ContextMenu.Popup
            className={menuPanelClass("w-64")}
            aria-label={text.menu}
            data-studio-element-menu
            onContextMenu={(event) => event.preventDefault()}
          >
            <ElementMenuItems {...menu} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/**
 * The rows, shared by both triggers: the dropdown wrapper's items are Base
 * UI's menu items, which a context menu is made of as well.
 */
function ElementMenuItems({
  lang,
  locked,
  canPaste,
  count,
  opacity,
  onDuplicate,
  onCopy,
  onCut,
  onPaste,
  onLock,
  onBringToFront,
  onBringForward,
  onSendBackward,
  onSendToBack,
  onOpacity,
  onDelete,
}: ElementMenuState & ElementMenuActions) {
  const text = elementMenuText(lang, { count, locked });
  const current = OPACITY_CHOICES.find((choice) => choice === opacity);
  return (
    <>
      <DropdownMenu.Item disabled={locked} onSelect={onDuplicate}>
        <CopyPlus size={15} aria-hidden />
        {text.duplicate}
      </DropdownMenu.Item>
      <DropdownMenu.Item onSelect={onCopy}>
        <Copy size={15} aria-hidden />
        {text.copy}
      </DropdownMenu.Item>
      <DropdownMenu.Item disabled={locked} onSelect={onCut}>
        <Scissors size={15} aria-hidden />
        {text.cut}
      </DropdownMenu.Item>
      <DropdownMenu.Item disabled={!canPaste} onSelect={onPaste}>
        <ClipboardPaste size={15} aria-hidden />
        {text.paste}
      </DropdownMenu.Item>
      <DropdownMenu.Separator />
      <DropdownMenu.Item onSelect={() => onLock(!locked)}>
        {locked ? (
          <LockOpen size={15} aria-hidden />
        ) : (
          <Lock size={15} aria-hidden />
        )}
        {text.lock}
      </DropdownMenu.Item>
      <DropdownMenu.Separator />
      <DropdownMenu.Item disabled={locked} onSelect={onBringToFront}>
        <BringToFront size={15} aria-hidden />
        {text.front}
      </DropdownMenu.Item>
      <DropdownMenu.Item disabled={locked} onSelect={onBringForward}>
        <ArrowUp size={15} aria-hidden />
        {text.forward}
      </DropdownMenu.Item>
      <DropdownMenu.Item disabled={locked} onSelect={onSendBackward}>
        <ArrowDown size={15} aria-hidden />
        {text.backward}
      </DropdownMenu.Item>
      <DropdownMenu.Item disabled={locked} onSelect={onSendToBack}>
        <SendToBack size={15} aria-hidden />
        {text.back}
      </DropdownMenu.Item>
      <DropdownMenu.Separator />
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger disabled={locked}>
          <Blend size={15} aria-hidden />
          <span className="min-w-0 flex-1">{text.opacity}</span>
          {current !== undefined && (
            <span className="text-10 text-muted tabular-nums">
              {Math.round(current * 100)}%
            </span>
          )}
        </DropdownMenu.SubTrigger>
        <DropdownMenu.Portal>
          <DropdownMenu.SubContent
            side="right"
            align="start"
            sideOffset={4}
            className="w-36"
          >
            <DropdownMenu.RadioGroup
              value={current === undefined ? "" : String(current)}
              onValueChange={(value: string) => {
                const choice = OPACITY_CHOICES.find(
                  (one) => String(one) === value,
                );
                if (choice !== undefined) onOpacity(choice);
              }}
            >
              {OPACITY_CHOICES.map((choice) => (
                <DropdownMenu.RadioItem
                  key={choice}
                  value={String(choice)}
                  closeOnClick
                >
                  <span className="min-w-0 flex-1 tabular-nums">
                    {Math.round(choice * 100)}%
                  </span>
                  <Check
                    size={14}
                    aria-hidden
                    className={cn(
                      "flex-none text-brand-bright",
                      current !== choice && "invisible",
                    )}
                  />
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.SubContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Sub>
      <DropdownMenu.Separator />
      <DropdownMenu.Item tone="danger" disabled={locked} onSelect={onDelete}>
        <Trash2 size={15} aria-hidden />
        {text.remove}
      </DropdownMenu.Item>
    </>
  );
}

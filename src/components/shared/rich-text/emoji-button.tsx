"use client";

import { SmilePlus } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState, type KeyboardEvent } from "react";
import { iconButtonClass, type ButtonSize } from "@/components/ui/button";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  pickerHeightClass,
  pickerPerLine,
  pickerWidth,
} from "./emoji-picker-options";

const loadPicker = () => import("./emoji-picker");

/*
 * emoji-mart, its data and the sheets load only once the picker is wanted
 * (docs/architecture/rich-text.md, section 8): the chunk and the data when
 * the pointer or focus reaches the button, the sheet when it opens. Its
 * placeholder is drawn here, so it stays until the grid is drawn, not only
 * until the chunk arrives.
 */
const EmojiPicker = dynamic(
  () => loadPicker().then((module) => module.EmojiPicker),
  { ssr: false, loading: () => null },
);

/**
 * The picker's frame while it loads: its category row, search box, a
 * section's title, rows of emoji and the preview at its foot, in its own
 * width and height.
 */
function EmojiPickerSkeleton({
  lang,
  perLine,
}: {
  lang: UiLang;
  perLine: number;
}) {
  return (
    <div
      className={cn(
        pickerHeightClass,
        "col-start-1 row-start-1 flex min-h-57.5 flex-col pt-3 pl-3 pr-4",
      )}
      aria-busy="true"
    >
      <span className="sr-only">
        {tri(
          lang,
          "Carregando os emojis…",
          "Loading the emoji…",
          "Cargando los emojis…",
        )}
      </span>
      <div className="flex justify-between pb-3" aria-hidden="true">
        {Array.from({ length: 9 }, (_, index) => (
          <span key={index} className="skeleton-block size-4.5 rounded-6" />
        ))}
      </div>
      <span
        className="skeleton-block mt-2.5 h-8.5 flex-none rounded-10"
        aria-hidden="true"
      />
      <span
        className="skeleton-block mt-4 mb-2 h-3 w-28 flex-none rounded-full"
        aria-hidden="true"
      />
      <div
        className="grid min-h-0 flex-1 content-start"
        style={{ gridTemplateColumns: `repeat(${perLine}, 36px)` }}
        aria-hidden="true"
      >
        {Array.from({ length: perLine * 5 }, (_, index) => (
          <span key={index} className="grid size-9 place-items-center">
            <span className="skeleton-block size-6 rounded-full" />
          </span>
        ))}
      </div>
      <div
        className="flex flex-none items-center gap-3 py-4"
        aria-hidden="true"
      >
        <span className="skeleton-block size-9 rounded-full" />
        <span className="skeleton-block h-3 w-24 rounded-full" />
      </div>
    </div>
  );
}

/**
 * The emoji button beside a text field or in an editor's toolbar: a popover
 * with emoji-mart's picker, drawing Twemoji 17 as the page does
 * (docs/architecture/rich-text.md, section 4).
 *
 * `onEmojiSelect` gets the emoji as Unicode and writes it into the field;
 * the popover then closes. The field takes focus back by writing: an editor
 * with `editor.chain().focus().insertContent(emoji).run()`, a textarea or
 * an input with `insertAtCaret(field, emoji)`. Focus left anywhere else
 * returns to this button, as it does when the popover is dismissed.
 *
 * `container` is where the popover is drawn instead of the body, for an
 * editor in full screen, which shows only what is inside it.
 */
export function EmojiButton({
  lang,
  onEmojiSelect,
  disabled,
  size = "sm",
  className,
  container,
  side = "top",
  align = "end",
}: {
  lang: UiLang;
  onEmojiSelect: (emoji: string) => void;
  disabled?: boolean;
  size?: ButtonSize;
  className?: string;
  container?: HTMLElement | null;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [perLine, setPerLine] = useState(9);
  const [autoFocus, setAutoFocus] = useState(false);
  const picked = useRef(false);
  const popup = useRef<HTMLDivElement>(null);
  const label = tri(lang, "Inserir emoji", "Insert emoji", "Insertar emoji");

  function preload() {
    void loadPicker().then((module) => module.preloadEmojiPicker(lang));
  }

  function changeOpen(next: boolean) {
    if (next) {
      // Fixed while it is open; a phone gets fewer per row.
      setPerLine(pickerPerLine(window.innerWidth));
      // Under a finger the search box waits to be touched: focusing it
      // would open the keyboard over the emoji.
      setAutoFocus(window.matchMedia("(pointer: fine)").matches);
      setReady(false);
      picked.current = false;
    }
    setOpen(next);
  }

  function choose(emoji: string) {
    picked.current = true;
    onEmojiSelect(emoji);
    changeOpen(false);
  }

  // After a pick, focus stays in the field the emoji was written into.
  function finalFocus() {
    if (!picked.current) return true;
    const active = document.activeElement;
    return (
      !active ||
      active === document.body ||
      Boolean(popup.current?.contains(active))
    );
  }

  // emoji-mart keeps Escape in its search box, to empty it and then only to
  // leave it, which left the popover open with focus nowhere. Escape in an
  // empty box closes the popover, as it does everywhere else.
  function escape(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    const target = event.nativeEvent.composedPath()[0];
    if (!(target instanceof HTMLInputElement) || target.value) return;
    event.preventDefault();
    event.stopPropagation();
    changeOpen(false);
  }

  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Tooltip label={label}>
        <Popover.Trigger
          className={iconButtonClass({ size, className })}
          data-ui
          aria-label={label}
          disabled={disabled}
          onPointerEnter={preload}
          onFocus={preload}
        >
          <SmilePlus size={16} aria-hidden />
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal container={container ?? undefined}>
        <Popover.Content
          ref={popup}
          side={side}
          align={align}
          className={menuPanelClass("min-w-0 p-0")}
          aria-label={label}
          finalFocus={finalFocus}
          onKeyDownCapture={escape}
        >
          <div className="grid" style={{ width: pickerWidth(perLine) }}>
            <EmojiPicker
              lang={lang}
              perLine={perLine}
              autoFocus={autoFocus}
              onSelect={choose}
              onReady={() => setReady(true)}
            />
            {!ready && <EmojiPickerSkeleton lang={lang} perLine={perLine} />}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

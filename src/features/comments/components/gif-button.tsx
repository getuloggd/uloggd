"use client";

import { X } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { iconButtonClass } from "@/components/ui/button";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import type { CommentGif } from "@/features/comments/comment-types";
import { normalizeCommentBody } from "@/features/comments/comments";
import { klipyEnabled } from "@/integrations/klipy/klipy-key";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { CommentGifView } from "./comment-gif";

/** A GIF picked in the picker, and the search that led to it ("" from trending). */
export type PickedGif = { gif: CommentGif; q: string };

/**
 * One comment form's GIF: what is attached and how to change it. A comment
 * carries one at most, so picking another replaces it.
 */
export type CommentGifField = {
  /** The GIF attached now, or none. */
  value: CommentGif | null;
  /** A pick from the picker, or null when the GIF is taken away. */
  onChange: (picked: PickedGif | null) => void;
  /**
   * An edit: the comment exists, and one with no words cannot lose its GIF
   * (the API refuses an empty comment), so the GIF can be taken away only
   * while the form holds words.
   */
  keepWithoutWords?: boolean;
};

const loadPicker = () => import("./gif-picker");

/*
 * The picker and KLIPY's client load only once the picker is wanted, as the
 * emoji picker does (docs/architecture/rich-text.md, "GIFs in comments"):
 * the chunk when the pointer or focus reaches the button, the results when
 * it opens. Its placeholder is drawn here, so it stays until the picker has
 * drawn its first view.
 */
const GifPicker = dynamic(
  () => loadPicker().then((module) => module.GifPicker),
  { ssr: false, loading: () => null },
);

/**
 * The picker's size: 360px wide, less on a phone (the window's width beside
 * a popup's margins), and 432px tall or what the popup has room for.
 */
const pickerSizeClass =
  "w-[min(22.5rem,calc(100vw-26px))] h-[min(27rem,calc(var(--available-height,27rem)-2px))]";

/**
 * The picker's frame while it loads: the search box with KLIPY's mark at
 * the row's end (under the box when the row is too narrow, as the picker
 * draws it), then the tiles.
 */
function GifPickerSkeleton({ lang }: { lang: UiLang }) {
  return (
    <div
      className="col-start-1 row-start-1 flex min-h-0 flex-col"
      aria-busy="true"
    >
      <span className="sr-only">
        {tri(
          lang,
          "Carregando os GIFs…",
          "Loading the GIFs…",
          "Cargando los GIF…",
        )}
      </span>
      <div
        className="flex flex-none flex-wrap items-center gap-2.5 p-2.5"
        aria-hidden="true"
      >
        <span className="skeleton-block block h-10 min-w-0 grow basis-42 rounded-8" />
        <span className="skeleton-block ml-auto block h-4 w-23.5 flex-none rounded-full" />
      </div>
      <div
        className="grid min-h-0 flex-1 auto-rows-[5.5rem] grid-cols-2 content-start gap-1.5 overflow-hidden px-2.5"
        aria-hidden="true"
      >
        {Array.from({ length: 8 }, (_, index) => (
          <span key={index} className="skeleton-block rounded-8" />
        ))}
      </div>
    </div>
  );
}

const noop = () => () => {};

/** "GIF" in a small frame, where the emoji button has its face. */
function GifGlyph() {
  return (
    <span
      aria-hidden
      className="grid h-4 min-w-5.5 place-items-center rounded-4 border-[1.5px] border-current px-0.5 text-9 leading-none font-bold"
    >
      GIF
    </span>
  );
}

function GifPopover({
  lang,
  onPick,
  disabled,
}: {
  lang: UiLang;
  onPick: (picked: PickedGif) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [autoFocus, setAutoFocus] = useState(false);
  // Off until the page's script runs, as the emoji button beside it is.
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const label = tri(lang, "Adicionar GIF", "Add a GIF", "Añadir un GIF");

  function preload() {
    void loadPicker();
  }

  function changeOpen(next: boolean) {
    if (next) {
      // Under a finger the search box waits to be touched: focusing it
      // would open the keyboard over the GIFs.
      setAutoFocus(window.matchMedia("(pointer: fine)").matches);
      setReady(false);
    }
    setOpen(next);
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next, details) => {
        // Escape in the picker first empties the search box, or goes from
        // a category, trending or a search back to the tiles; only then
        // does it close the picker. The picker takes the key when it has
        // something to undo (it says so with `data-gif-escape` and prevents
        // the key's default, which still holds when the page's own listener
        // sees the key after the picker has redrawn).
        const event = details.event;
        const target = event?.target;
        if (
          !next &&
          details.reason === "escape-key" &&
          (event?.defaultPrevented ||
            (target instanceof Element && target.closest("[data-gif-escape]")))
        ) {
          details.cancel();
          return;
        }
        changeOpen(next);
      }}
    >
      <Tooltip label={label}>
        <Popover.Trigger
          className={iconButtonClass({ size: "sm" })}
          data-ui
          data-gif-button=""
          aria-label={label}
          disabled={disabled || !hydrated}
          onPointerEnter={preload}
          onFocus={preload}
        >
          <GifGlyph />
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          className={menuPanelClass("min-w-0 p-0")}
          aria-label={tri(
            lang,
            "Escolher um GIF",
            "Choose a GIF",
            "Elegir un GIF",
          )}
        >
          {/* The picker and its placeholder in one cell, the picker's
              frame exactly the popup's size, its results scrolling. */}
          <div className={cn("grid grid-cols-1 grid-rows-1", pickerSizeClass)}>
            <GifPicker
              lang={lang}
              autoFocus={autoFocus}
              onReady={() => setReady(true)}
              onPick={(picked) => {
                onPick(picked);
                changeOpen(false);
              }}
            />
            {!ready && <GifPickerSkeleton lang={lang} />}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The GIF button of a comment form, beside the emoji button in the field's
 * corner (`CompactField`'s `tools`): a popover with KLIPY's GIFs. Only the
 * comment forms draw it (an item's thread, the wall, the comment page's
 * reply box), and only in a build with KLIPY's key; without the key it is
 * nothing at all.
 */
export function GifButton(props: {
  lang: UiLang;
  onPick: (picked: PickedGif) => void;
  disabled?: boolean;
}) {
  return klipyEnabled() ? <GifPopover {...props} /> : null;
}

/**
 * The GIF attached to a form, under the field: the GIF itself, small, and a
 * button that takes it away (`removable`).
 */
export function GifAttachment({
  lang,
  gif,
  onRemove,
  removable = true,
  disabled,
}: {
  lang: UiLang;
  gif: CommentGif;
  onRemove: () => void;
  removable?: boolean;
  disabled?: boolean;
}) {
  const label = tri(lang, "Remover GIF", "Remove GIF", "Quitar GIF");
  return (
    <div className="relative w-fit max-w-full" data-gif-attachment="">
      <CommentGifView gif={gif} lang={lang} size="attachment" />
      {removable && (
        <Tooltip label={label}>
          <button
            type="button"
            data-ui
            aria-label={label}
            disabled={disabled}
            onClick={onRemove}
            // Black and white over the picture, as the clip's marks are:
            // it keeps its colours in every theme.
            className={iconButtonClass({
              size: "sm",
              className:
                "absolute top-1 right-1 z-3 bg-black/60 text-white hover:not-disabled:bg-black/75 hover:not-disabled:text-white",
            })}
          >
            <X size={15} aria-hidden />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

/**
 * What a comment form draws for its GIF, from its `CommentGifField`: the
 * button for the field's corner, when this build has KLIPY's key, and the
 * attached GIF for under the field. A form without a field gets neither.
 */
export function gifFormParts({
  field,
  lang,
  text,
  disabled,
}: {
  field?: CommentGifField;
  lang: UiLang;
  /** The form's words as typed, for `keepWithoutWords`. */
  text: string;
  disabled?: boolean;
}): { tools?: ReactNode; preview?: ReactNode } {
  if (!field) return {};
  return {
    tools: klipyEnabled() ? (
      <GifButton lang={lang} disabled={disabled} onPick={field.onChange} />
    ) : undefined,
    preview: field.value ? (
      <GifAttachment
        lang={lang}
        gif={field.value}
        disabled={disabled}
        removable={!field.keepWithoutWords || normalizeCommentBody(text) !== ""}
        onRemove={() => field.onChange(null)}
      />
    ) : undefined,
  };
}

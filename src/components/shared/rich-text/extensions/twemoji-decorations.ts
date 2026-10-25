import { cssUrl } from "@/shared/utils/css-url";

/**
 * How an emoji is drawn while it is edited: its characters stay in the text
 * (so the caret, selection, IME and copy see what is stored) in a
 * transparent colour, with the Twemoji image behind them, the size of the
 * text as `img.twemoji` is on the page. The caret keeps the text's colour,
 * and a selection over the emoji is tinted rather than filled, so the
 * image still shows through it.
 *
 * Twemoji in the editors (docs/architecture/rich-text.md, section 4) are
 * decorations with these attributes (`source-formatting.ts`, from the
 * reading's emoji) rather than images, so an emoji stays text: the
 * page-wide pass (`twemoji-manager.tsx`) skips anything under
 * `[contenteditable]`.
 */
const EMOJI_CLASS =
  "bg-(image:--twemoji) bg-size-[1em] bg-center bg-no-repeat text-transparent caret-fg selection:bg-brand/30";

export function emojiAttributes(src: string) {
  const image = cssUrl(src);
  return image
    ? { class: EMOJI_CLASS, style: `--twemoji: ${image}`, "data-twemoji": "" }
    : null;
}

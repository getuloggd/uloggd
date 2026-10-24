"use client";

import { useRef, useSyncExternalStore, type ComponentProps } from "react";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { compactFrameClass } from "./editor-classes";
import { EmojiButton } from "./emoji-button";
import { insertAtCaret } from "./insert-at-caret";

export type EmojiInputProps = Omit<ComponentProps<"input">, "lang"> & {
  /** The emoji button's words. */
  lang: UiLang;
  /** On the frame: where the field sits in its form. */
  className?: string;
  /** On the input, after its own (a shorter field in a tight row). */
  inputClassName?: string;
};

const noop = () => () => {};

/**
 * A one-line text that is no rich text (a review's title, a play session's
 * note): a plain input with the emoji button, in the compact field's frame
 * (docs/architecture/rich-text.md, section 4). It looks as a thought looks
 * before its editor arrives, and it never becomes one: no formatting, no
 * `@` list, what is typed is what is sent. Enter submits its form as any
 * input's does.
 *
 * Every prop but `lang`, `className` and `inputClassName` is the input's
 * (`id`, `name`, `value`, `onChange`, `maxLength`, `ref`...), so it takes
 * an input's place as it is. Name it with a `<label htmlFor>` or
 * `aria-labelledby`: a label wrapped around it would read the emoji
 * button's name as part of the field's. The emoji is written at the caret
 * (`insertAtCaret`), as typing it would, so React's `onChange` hears it,
 * `maxLength` holds and undo takes it back.
 *
 * The root carries `data-compact-field`, so the rules an older stylesheet
 * scopes away from the compact fields (a form's `input` rule) leave this
 * frame's input alone too.
 */
export function EmojiInput({
  lang,
  className,
  inputClassName,
  disabled,
  type = "text",
  ...props
}: EmojiInputProps) {
  const frame = useRef<HTMLDivElement>(null);
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const invalid =
    props["aria-invalid"] === true || props["aria-invalid"] === "true";

  return (
    <div
      ref={frame}
      data-compact-field=""
      className={cn("relative min-w-0", className)}
    >
      <div
        className={compactFrameClass}
        data-invalid={invalid ? "" : undefined}
        data-disabled={disabled ? "" : undefined}
      >
        <input
          {...props}
          type={type}
          disabled={disabled}
          className={cn(
            "min-w-0 flex-1 bg-transparent px-3 py-2.75 text-12 leading-[1.55] text-fg outline-none placeholder:text-muted disabled:cursor-not-allowed",
            inputClassName,
          )}
        />
      </div>
      {/* At the frame's end, which leaves it room, centred on the line
          whatever the input's height. Drawn by the server too, off until
          the page's script runs. */}
      <EmojiButton
        lang={lang}
        disabled={disabled || !hydrated}
        className="absolute inset-y-0 right-1 my-auto"
        onEmojiSelect={(emoji) => {
          const field = frame.current?.querySelector("input");
          if (field) insertAtCaret(field, emoji);
        }}
      />
    </div>
  );
}

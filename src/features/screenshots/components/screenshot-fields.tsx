import type { ReactNode } from "react";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import type { UiLang } from "@/shared/i18n/ui-text";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";
import { dialectLimit } from "@/shared/text/markdown/dialects";

/**
 * The fields a capture is described with, shared by the form that publishes
 * one and the dialog that edits it, so the two ask the same questions in the
 * same words and the same limits: the edit dialog used to stop a description
 * at 1000 characters that publishing had allowed up to 2200.
 */

/**
 * How long a capture's description may be, as the caption dialect names it
 * for a shot (a clip is a row of the same table): code points of the trimmed
 * text, as the routes and `screenshots_description_check` count them.
 */
export const SHOT_DESCRIPTION_MAX = dialectLimit("caption", "shot") as number;

/** A label over its field. */
export const shotFieldLabelClass = "text-11 font-semibold text-dim";

/**
 * A capture's description: the compact rich text field in the caption
 * dialect (bold, italic, code, lists and mentions; Enter breaks the line),
 * with its label, its counter and the emoji button. Both forms save by
 * themselves, so each hands the field a `saveRef` and sends what
 * `checkedDescription` answers.
 */
export function ShotDescriptionField({
  id,
  label,
  value,
  placeholder,
  disabled,
  lang,
  saveRef,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  lang: UiLang;
  saveRef?: SaveRef;
  onChange: (value: string) => void;
}) {
  return (
    <CompactField
      id={id}
      dialect="caption"
      maxLength={SHOT_DESCRIPTION_MAX}
      lang={lang}
      label={label}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      rows={3}
      saveRef={saveRef}
      onChange={onChange}
    />
  );
}

/**
 * What a description field sends: the editor's save, or, while the field
 * is still the server's textarea, its text as typed. The compact field
 * holds the Markdown as written, so its save is that text and never a
 * refusal; the `ok: false` case stays because the result type is the full
 * editor's too.
 */
export function checkedDescription(
  save: SaveRef | undefined,
  typed: string,
): SaveResult {
  return save?.current ? save.current() : { ok: true, text: typed };
}

/**
 * A capture draft's title in the drafts list: the start of its description
 * when it reads the same as plain words, or else the game's name. The
 * description is Markdown and the drafts list draws a title as it is, so a
 * title holding a marker (`*`, `_`, a backtick, a tilde, a backslash, an
 * entity's `&`, a list's dash or number at the start of a line) would show
 * it; a text's words are worked out on the server only (rich-text.md,
 * section 6), so the game's name stands in for those.
 */
export function shotDraftTitle(description: string, gameName: string) {
  const words = description.replace(/\s+/g, " ").trim();
  if (!words || /[*_`~\\&]|^\s*(?:[-+]|\d+[.)])\s/m.test(description))
    return gameName;
  // Cut by code points, so an emoji at the cut is never split in two.
  return Array.from(words).slice(0, 80).join("").trimEnd();
}

/**
 * A select with its name over it. The shared selects name themselves for a
 * screen reader; this is the name a sighted reader sees.
 */
export function ShotSelectField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1.75">
      <span className={shotFieldLabelClass}>{label}</span>
      {children}
    </div>
  );
}

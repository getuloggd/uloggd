"use client";

import type { AnyExtension } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Tiptap } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { compactEditableClass } from "./editor-classes";
import { typeText } from "./editor-commands";
import {
  createEmojiStore,
  emojiSuggestion,
  emojiSuggestionKey,
} from "./emoji-suggestion";
import { EmojiSuggestions } from "./emoji-suggestions";
import { createHolder } from "./holder";
import { submitImplicitly } from "./implicit-submit";
import { CompactKeymap } from "./extensions/compact-keymap";
import { SelectionOnKeydown } from "./extensions/selection-on-keydown";
import { positionOf, sourceDocument } from "./extensions/source-document";
import { SourceEmoji } from "./extensions/source-emoji";
import { inSourceCode, SourceFormatting } from "./extensions/source-formatting";
import { SourceMentions } from "./extensions/source-mentions";
import { SourceShortcuts } from "./extensions/source-shortcuts";
import {
  createMentionStore,
  mentionSuggestion,
  mentionSuggestionKey,
  sourceMentionOptions,
} from "./mention-suggestion";
import { MentionSuggestions } from "./mention-suggestions";
import type { RichNotice, SaveRef } from "./notices";
import { useSourceEditor } from "./use-source-editor";

/** What the field around the editor can ask of it. */
export type CompactEditorApi = {
  /** Writes at the caret (an emoji), focus back in the text. */
  insert: (text: string) => void;
  /** Puts the caret where `offset` stands in the stored text. */
  place: (offset: number, focus: boolean) => void;
  /** Focus in the text, where its caret was. */
  focus: () => void;
};

export type CompactEditorProps = {
  name?: string;
  value: string;
  onChange: (value: string) => void;
  dialect: DialectName;
  maxLength: number | null;
  lang: UiLang;
  placeholder?: string;
  /** The id of the label that names the text ("Texto" without one). */
  labelledBy?: string;
  describedBy?: string;
  invalid?: boolean;
  disabled?: boolean;
  /** The text's minimum height (a CSS length). */
  minHeight?: string;
  /** Sends the text (a comment), or the form is submitted. */
  onSubmit?: (text: string) => void;
  onReady: (api: CompactEditorApi) => void;
  onNotice: (notice: RichNotice | null) => void;
  saveRef?: SaveRef;
};

/**
 * The compact editor (docs/architecture/rich-text.md, section 3): the chunk
 * `CompactField` loads and swaps its plain field for. A source editor, as
 * Discord's (the owner's decision of 2026-10-24): the text is the Markdown
 * as typed, every marker kept, and the formatting is drawn live over it as
 * the dialect's page reads it (`SourceFormatting`): `**bold**` keeps its
 * asterisks, dimmed, and the word between them is bold. Fenced code is
 * highlighted, Enter does what the dialect's policy says, `@` lists people
 * and writes the name picked, `:` and two letters list emoji by shortcode
 * and a whole `:shortcode:` becomes its emoji (`SourceEmoji`), Ctrl+B, I
 * and E wrap the selection in the markers, emoji are drawn as Twemoji, and
 * a hidden input carries the text for `FormData`.
 */
export function CompactEditor({
  name,
  value,
  onChange,
  dialect,
  maxLength,
  lang,
  placeholder,
  labelledBy,
  describedBy,
  invalid,
  disabled,
  minHeight,
  onSubmit,
  onReady,
  onNotice,
  saveRef,
}: CompactEditorProps) {
  const [sending] = useState(() => ({
    send: createHolder<() => void>(() => {}),
    can: createHolder<() => boolean>(() => false),
  }));
  const latest = useRef({ onReady, onNotice });
  useEffect(() => {
    latest.current = { onReady, onNotice };
  });

  const [mentions] = useState(() => ({
    store: createMentionStore(),
    key: mentionSuggestionKey(),
  }));
  const [emoji] = useState(() => ({
    store: createEmojiStore(),
    key: emojiSuggestionKey(),
  }));
  const [extensions] = useState<AnyExtension[]>(() => [
    ...sourceDocument(DIALECTS[dialect].multiline),
    SourceFormatting.configure({ dialect }),
    SourceShortcuts.configure({ dialect }),
    SourceMentions.configure({
      suggestion: mentionSuggestion(
        mentions.store,
        mentions.key,
        sourceMentionOptions(inSourceCode),
      ),
    }),
    SourceEmoji.configure({
      suggestion: emojiSuggestion(emoji.store, emoji.key, inSourceCode),
      inCode: inSourceCode,
    }),
    UndoRedo,
    Placeholder.configure({
      placeholder: ({ editor }) => (editor.isEmpty ? (placeholder ?? "") : ""),
    }),
    SelectionOnKeydown,
    CompactKeymap.configure({
      policy: DIALECTS[dialect].enter,
      // Either list on screen takes Enter, Tab and Escape.
      suggesting: () =>
        mentions.store.getSnapshot().open || emoji.store.getSnapshot().open,
      canSend: () => sending.can.get()(),
      send: () => sending.send.get()(),
      finePointer: () => window.matchMedia("(pointer: fine)").matches,
    }),
  ]);

  const { editor, notice, save, hiddenInput } = useSourceEditor({
    dialect,
    value,
    onChange,
    maxLength,
    extensions,
    disabled,
    saveRef,
    attributes: {
      // A one-line field's frame is 48px tall under a finger, and its
      // input, the shell, centres its line in it: the editor's line sits in
      // the same place, so nothing moves when it takes over.
      class: DIALECTS[dialect].multiline
        ? compactEditableClass
        : `${compactEditableClass} pointer-coarse:py-[calc((3rem-2px-1lh)/2)]`,
      role: "textbox",
      "aria-multiline": String(DIALECTS[dialect].multiline),
      ...(labelledBy
        ? { "aria-labelledby": labelledBy }
        : { "aria-label": tri(lang, "Texto", "Text", "Texto") }),
      ...(describedBy ? { "aria-describedby": describedBy } : {}),
      ...(invalid ? { "aria-invalid": "true" } : {}),
      ...(disabled ? { "aria-disabled": "true" } : {}),
      ...(minHeight ? { style: `min-height: ${minHeight}` } : {}),
    },
  });

  // Sending reads the text first. Without `onSubmit`, Enter submits the
  // form the field is in, through its first submit button, as Enter in an
  // input would.
  useEffect(() => {
    sending.can.set(() =>
      Boolean(onSubmit ?? hiddenInput.current?.form ?? null),
    );
    sending.send.set(() => {
      const result = save();
      if (!result.ok) return;
      const form = hiddenInput.current?.form;
      if (onSubmit) onSubmit(result.text);
      else if (form) submitImplicitly(form);
    });
  }, [onSubmit, save, hiddenInput, sending]);

  useEffect(() => {
    latest.current.onNotice(notice);
  }, [notice]);

  // Ready once TipTap has made the editor: the field hands over to it.
  useEffect(() => {
    if (!editor) return;
    latest.current.onReady({
      insert: (text) => typeText(editor, text),
      focus: () => editor.commands.focus(),
      // The text is the stored text, so an offset in it is a place in it.
      place: (offset, focus) => {
        const { doc } = editor.state;
        const selection = TextSelection.create(doc, positionOf(doc, offset));
        editor.view.dispatch(editor.state.tr.setSelection(selection));
        if (focus) editor.view.focus();
      },
    });
  }, [editor]);

  if (!editor) return null;
  return (
    <Tiptap editor={editor}>
      {name && (
        <input type="hidden" name={name} value={value} ref={hiddenInput} />
      )}
      <Tiptap.Content className="min-w-0 flex-1" />
      <MentionSuggestions
        editor={editor}
        store={mentions.store}
        pluginKey={mentions.key}
        lang={lang}
      />
      <EmojiSuggestions
        editor={editor}
        store={emoji.store}
        pluginKey={emoji.key}
        lang={lang}
      />
    </Tiptap>
  );
}

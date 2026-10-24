"use client";

import type { AnyExtension, Node } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Tiptap } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { selectionForOffset } from "./caret";
import { compactEditableClass } from "./editor-classes";
import { typeText } from "./editor-commands";
import { createHolder } from "./holder";
import { extensionsFor } from "./extensions-for";
import { submitImplicitly } from "./implicit-submit";
import { CompactKeymap } from "./extensions/compact-keymap";
import { RichPaste } from "./extensions/rich-paste";
import { SelectionOnKeydown } from "./extensions/selection-on-keydown";
import { TopLevelSources } from "./extensions/top-level-sources";
import { TwemojiDecorations } from "./extensions/twemoji-decorations";
import {
  createMentionStore,
  mentionSuggestion,
  mentionSuggestionKey,
} from "./mention-suggestion";
import { MentionSuggestions } from "./mention-suggestions";
import { withNodeViews } from "./node-views/attach";
import { RichEditorContext } from "./node-views/editor-context";
import { SourceBlockView, SourceInlineView } from "./node-views/source-view";
import type { RichNotice, SaveRef } from "./notices";
import { useMarkdownEditor } from "./use-markdown-editor";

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
  /** Sends the checked text (a comment), or the form is submitted. */
  onSubmit?: (text: string) => void;
  onReady: (api: CompactEditorApi) => void;
  onNotice: (notice: RichNotice | null) => void;
  saveRef?: SaveRef;
};

/**
 * The compact editor (docs/architecture/rich-text.md, section 3): the chunk
 * `CompactField` loads and swaps its plain field for. Live formatting as
 * the dialect allows it (in a comment `# ` stays text), fenced code
 * highlighted, Enter as the dialect's policy says, the `@` people list,
 * Twemoji drawn over the emoji, and a hidden input for `FormData`.
 *
 * Only the source atoms' views come with it: no compact dialect has
 * pictures, games or boxes.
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
  const latest = useRef({ onReady, onNotice, value });
  useEffect(() => {
    latest.current = { onReady, onNotice, value };
  });

  const [mentions] = useState(() => ({
    store: createMentionStore(),
    key: mentionSuggestionKey(),
  }));
  const [extensions] = useState<AnyExtension[]>(() => [
    ...withNodeViews(extensionsFor(dialect), {
      sourceBlock: SourceBlockView,
      sourceInline: SourceInlineView,
    }).map((extension) =>
      extension.name === "mention"
        ? (extension as Node).configure({
            suggestion: mentionSuggestion(mentions.store, mentions.key),
          })
        : extension,
    ),
    TwemojiDecorations,
    Placeholder.configure({
      placeholder: ({ editor }) => (editor.isEmpty ? (placeholder ?? "") : ""),
    }),
    RichPaste.configure({ dialect }),
    TopLevelSources,
    SelectionOnKeydown,
    CompactKeymap.configure({
      policy: DIALECTS[dialect].enter,
      suggesting: () => mentions.store.getSnapshot().open,
      canSend: () => sending.can.get()(),
      send: () => sending.send.get()(),
      finePointer: () => window.matchMedia("(pointer: fine)").matches,
    }),
  ]);

  const { editor, notice, save, hiddenInput } = useMarkdownEditor({
    dialect,
    value,
    onChange,
    maxLength,
    extensions,
    disabled,
    saveRef,
    attributes: {
      class: compactEditableClass,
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

  // Sending is a save first: the checked text, or nothing (with the
  // notice). Without `onSubmit`, Enter submits the form the field is in,
  // through its first submit button, as Enter in an input would.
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
      place: (offset, focus) => {
        const selection = selectionForOffset(
          editor.state.doc,
          latest.current.value,
          offset,
        );
        editor.view.dispatch(editor.state.tr.setSelection(selection));
        if (focus) editor.view.focus();
      },
    });
  }, [editor]);

  if (!editor) return null;
  return (
    <RichEditorContext.Provider value={{ lang, dialect }}>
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
      </Tiptap>
    </RichEditorContext.Provider>
  );
}

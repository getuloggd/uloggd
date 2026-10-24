"use client";

import type { AnyExtension } from "@tiptap/core";
import { useEditor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { createHolder } from "./holder";
import { sourceJSON, sourceText } from "./extensions/source-document";
import { SOURCE_LIMIT_SKIP, SourceInput } from "./extensions/source-input";
import type { RichNotice, SaveRef } from "./notices";

/**
 * A text as the editor's lines. A one-line field never holds a line break,
 * even one loaded in: each is a space, as a paste's are.
 */
function lines(dialect: DialectName, value: string) {
  return sourceJSON(
    DIALECTS[dialect].multiline ? value : value.replace(/\r\n?|\n/g, " "),
  );
}

/**
 * The compact field's text kept in step with its editor
 * (docs/architecture/rich-text.md, section 3, "Compact field"). The editor
 * holds the text as typed, a line per line, so there is nothing to write
 * back: every change hands `onChange` the editor's lines joined, the very
 * characters typed.
 *
 * - a `value` that is not what the editor last handed out (a form reset, a
 *   draft restored) is loaded again, outside the undo history and the
 *   limit;
 * - the limit refuses a change past it (`SourceInput`), with a short
 *   notice;
 * - `save()` gives the text: it is always what was typed, so it is never
 *   refused. A form around the hidden input gets it on submit; `saveRef`
 *   gives it to a form that saves by itself.
 *
 * `extensions` is read when the editor is made, so the caller keeps it
 * stable (a `useState` initializer).
 */
export function useSourceEditor({
  dialect,
  value,
  onChange,
  maxLength,
  extensions,
  attributes,
  disabled = false,
  saveRef,
}: {
  dialect: DialectName;
  value: string;
  onChange: (text: string) => void;
  maxLength?: number | null;
  extensions: AnyExtension[];
  attributes: Record<string, string>;
  disabled?: boolean;
  saveRef?: SaveRef;
}) {
  // Read by the editor's callbacks, which are made once with it.
  const [held] = useState(() => ({
    latest: createHolder({ onChange, maxLength }),
    emitted: createHolder(value),
  }));
  useEffect(() => {
    held.latest.set({ onChange, maxLength });
  });
  const hiddenInput = useRef<HTMLInputElement>(null);
  // Each notice is its own object, so a second refusal restarts the clock.
  const [shown, setShown] = useState<{ notice: RichNotice } | null>(null);
  const notice = shown?.notice ?? null;
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), 2600);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const [setup] = useState(() => ({
    content: lines(dialect, value),
    extensions: [
      ...extensions,
      SourceInput.configure({
        dialect,
        multiline: DIALECTS[dialect].multiline,
        max: () => held.latest.get().maxLength,
        onRefuse: () => setShown({ notice: "limit" }),
      }),
    ],
  }));

  const editor = useEditor(
    {
      immediatelyRender: false,
      shouldRerenderOnTransaction: false,
      extensions: setup.extensions,
      content: setup.content,
      editable: !disabled,
      editorProps: { attributes },
      // A copy is the text as stored: its lines joined by one `\n`.
      coreExtensionOptions: {
        clipboardTextSerializer: { blockSeparator: "\n" },
      },
      onUpdate: ({ editor: current }) => {
        const text = sourceText(current.state.doc);
        if (text === held.emitted.get()) return;
        held.emitted.set(text);
        held.latest.get().onChange(text);
      },
    },
    [setup],
  );

  // A value from outside (a reset, a restored draft) is loaded again.
  useEffect(() => {
    if (!editor || editor.isDestroyed || value === held.emitted.get()) return;
    held.emitted.set(value);
    editor
      .chain()
      .setMeta(SOURCE_LIMIT_SKIP, true)
      .setMeta("addToHistory", false)
      .setContent(lines(dialect, value), { emitUpdate: false })
      .run();
  }, [editor, value, dialect, held]);

  // The attributes are the editor's options, given once; these change.
  const attributesKey = JSON.stringify(attributes);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setOptions({
      editorProps: {
        ...editor.options.editorProps,
        attributes: JSON.parse(attributesKey) as Record<string, string>,
      },
    });
  }, [editor, attributesKey]);

  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.setEditable(!disabled, false);
  }, [editor, disabled]);

  const save = useCallback((): SaveResult => {
    const text =
      editor && !editor.isDestroyed
        ? sourceText(editor.state.doc)
        : held.emitted.get();
    if (text !== held.emitted.get()) {
      held.emitted.set(text);
      held.latest.get().onChange(text);
    }
    return { ok: true, text };
  }, [editor, held]);

  useEffect(() => {
    if (!saveRef) return;
    saveRef.current = save;
    return () => {
      saveRef.current = null;
    };
  }, [saveRef, save]);

  // A form reading the hidden input (`FormData`) gets the text as it is
  // now, before a React `onSubmit` up the tree reads it.
  useEffect(() => {
    const form = hiddenInput.current?.form;
    if (!form) return;
    const flush = (event: SubmitEvent) => {
      // Only this form's own submit, not one of a form drawn inside it.
      if (event.target !== form) return;
      if (hiddenInput.current) hiddenInput.current.value = save().text;
    };
    form.addEventListener("submit", flush, true);
    return () => form.removeEventListener("submit", flush, true);
  }, [save, editor]);

  return { editor, notice, save, hiddenInput };
}

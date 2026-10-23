"use client";

import type { AnyExtension, Mark } from "@tiptap/core";
import { useEditor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  parseMarkdown,
  saveMarkdown,
  serializeMarkdown,
  type SaveResult,
} from "@/shared/text/markdown/codec/markdown-codec";
import type { DialectName } from "@/shared/text/markdown/dialects";
import { LENGTH_LIMIT_SKIP, LengthLimit } from "./extensions/length-limit";
import type { SpoilerOptions } from "./extensions/spoiler";
import { createHolder } from "./holder";
import type { RichNotice, SaveRef } from "./notices";

/**
 * The stored text and the editor's document kept in step, for both editors
 * (docs/architecture/rich-text.md, sections 2 and 3):
 *
 * - the text is parsed once into the document; every change is written
 *   back (`serializeMarkdown`, reusing the untouched blocks of the text it
 *   was loaded from) and handed to `onChange`;
 * - a `value` that is not what the editor last handed out (a form reset,
 *   a draft restored) is loaded again, outside the undo history and the
 *   limit;
 * - the limit refuses a change past it, with a short notice, and so does
 *   the spoiler command over code it could never be saved in;
 * - `save()` is the whole-document check (`saveMarkdown`): the text a save
 *   must use, or a refusal with its notice. A form around the editor's
 *   hidden input runs it on submit, so what it sends is checked, and a
 *   refused one is not sent; `saveRef` gives it to a form that saves by
 *   itself.
 *
 * `extensions` is read when the editor is made, so the caller keeps it
 * stable (a `useState` initializer).
 */
export function useMarkdownEditor({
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
    original: createHolder(value),
    emitted: createHolder(value),
  }));
  useEffect(() => {
    held.latest.set({ onChange, maxLength });
  });
  const hiddenInput = useRef<HTMLInputElement>(null);
  // Each notice is its own object, so a second refusal restarts the clock.
  const [shown, setShown] = useState<{ notice: RichNotice } | null>(null);
  const notice = shown?.notice ?? null;
  const show = useCallback(
    (next: RichNotice) => setShown({ notice: next }),
    [],
  );
  const unblock = useCallback(
    () => setShown((now) => (now?.notice === "blocked" ? null : now)),
    [],
  );
  // A refused change or spoiler goes by itself; a blocked save stays until
  // the next change.
  useEffect(() => {
    if (!shown || shown.notice === "blocked") return;
    const timer = window.setTimeout(() => setShown(null), 2600);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const [setup] = useState(() => ({
    content: parseMarkdown(value, dialect),
    extensions: [
      ...extensions.map((extension) =>
        extension.name === "spoiler"
          ? (extension as Mark<SpoilerOptions>).configure({
              onRefuse: () => show("spoiler"),
            })
          : extension,
      ),
      LengthLimit.configure({
        dialect,
        max: () => held.latest.get().maxLength,
        original: () => held.original.get(),
        onRefuse: () => show("limit"),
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
      onUpdate: ({ editor: current }) => {
        const text = serializeMarkdown(
          current.state.doc,
          dialect,
          held.original.get(),
        );
        if (text === held.emitted.get()) return;
        held.emitted.set(text);
        // A change may be what lets a blocked text save again.
        unblock();
        held.latest.get().onChange(text);
      },
    },
    [setup],
  );

  // A value from outside (a reset, a restored draft) is loaded again.
  useEffect(() => {
    if (!editor || editor.isDestroyed || value === held.emitted.get()) return;
    held.original.set(value);
    held.emitted.set(value);
    editor
      .chain()
      .setMeta(LENGTH_LIMIT_SKIP, true)
      .setMeta("addToHistory", false)
      .setContent(parseMarkdown(value, dialect), { emitUpdate: false })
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
    if (!editor || editor.isDestroyed)
      return { ok: true, text: held.emitted.get() };
    let result: SaveResult;
    try {
      result = saveMarkdown(editor.state.doc, dialect, held.original.get());
    } catch (error) {
      // A failure inside the codec blocks the save rather than sending an
      // unchecked text; it still reaches the client error reporter.
      reportError(error);
      result = { ok: false, text: held.emitted.get(), blocks: [] };
    }
    if (!result.ok) {
      show("blocked");
      return result;
    }
    unblock();
    if (result.text !== held.emitted.get()) {
      held.emitted.set(result.text);
      held.latest.get().onChange(result.text);
    }
    return result;
  }, [editor, dialect, show, unblock, held]);

  useEffect(() => {
    if (!saveRef) return;
    saveRef.current = save;
    return () => {
      saveRef.current = null;
    };
  }, [saveRef, save]);

  // A form reading the hidden input (`FormData`) gets the checked text: the
  // save runs on the form itself, before a React `onSubmit` up the tree.
  useEffect(() => {
    const form = hiddenInput.current?.form;
    if (!form) return;
    const flush = (event: SubmitEvent) => {
      // A form drawn inside the editor ("Editar código") submits through
      // this one in the capture phase; only this form's own submit saves.
      if (event.target !== form) return;
      // Only a checked text goes out: a throw stops the submit too.
      let result: SaveResult;
      try {
        result = save();
      } catch (error) {
        reportError(error);
        result = { ok: false, text: "", blocks: [] };
      }
      if (result.ok) {
        if (hiddenInput.current) hiddenInput.current.value = result.text;
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    form.addEventListener("submit", flush, true);
    return () => form.removeEventListener("submit", flush, true);
  }, [save, editor]);

  return { editor, notice, save, hiddenInput };
}

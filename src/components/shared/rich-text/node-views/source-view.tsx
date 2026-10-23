"use client";

import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { FileCode2, Pencil } from "lucide-react";
import { useId, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { DialectName } from "@/shared/text/markdown/dialects";
import { editedSource } from "../source-edit";
import { useRichEditor } from "./editor-context";

function applySource(
  editor: Editor,
  pos: number,
  size: number,
  source: string,
  dialect: DialectName,
  inline: boolean,
  update: (attributes: Record<string, unknown>) => void,
) {
  const next = editedSource(source, dialect);
  const range = { from: pos, to: pos + size };
  if (next.kind === "remove") {
    editor.chain().focus().deleteRange(range).run();
    return;
  }
  if (next.kind === "keep") {
    update({ source });
    return;
  }
  // Inline, the parsed paragraph's words take the atom's place in the line.
  const nodes =
    inline && next.nodes.length === 1 && next.nodes[0].type === "paragraph"
      ? (next.nodes[0].content ?? [])
      : next.nodes;
  editor.chain().focus().insertContentAt(range, nodes).run();
}

/** The textarea an atom's source is edited in, with its answers. */
function SourceEditor({
  lang,
  initial,
  onApply,
  onCancel,
}: {
  lang: UiLang;
  initial: string;
  onApply: (source: string) => void;
  onCancel: () => void;
}) {
  const t = uiText(lang);
  const id = useId();
  const [source, setSource] = useState(initial);
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onApply(source);
      }}
    >
      <label htmlFor={id} className="text-11 font-semibold text-dim">
        {tri(lang, "Código", "Code", "Código")}
      </label>
      <textarea
        id={id}
        value={source}
        autoFocus
        spellCheck={false}
        onChange={(event) => setSource(event.target.value)}
        className={fieldClass({
          size: "md",
          className: "font-mono text-12 leading-normal",
        })}
      />
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          data-ui
          className={buttonClass({ tone: "quiet", size: "sm" })}
          onClick={onCancel}
        >
          {t.cancel}
        </button>
        <button
          type="submit"
          data-ui
          className={buttonClass({ tone: "primary", size: "sm" })}
        >
          {t.apply}
        </button>
      </div>
    </form>
  );
}

const editLabel = (lang: UiLang) =>
  tri(lang, "Editar código", "Edit code", "Editar código");

/**
 * A source block: the exact text the editor has no node for (a table, raw
 * HTML, a footnote), shown as text only, never as HTML, with "Editar
 * código", which opens it in a textarea.
 */
export function SourceBlockView({
  node,
  editor,
  getPos,
  updateAttributes,
}: ReactNodeViewProps) {
  const { lang, dialect } = useRichEditor();
  const [editing, setEditing] = useState(false);
  const source = String(node.attrs.source ?? "");
  const apply = (next: string) => {
    setEditing(false);
    const pos = getPos();
    if (typeof pos !== "number") return;
    applySource(
      editor,
      pos,
      node.nodeSize,
      next,
      dialect,
      false,
      updateAttributes,
    );
  };
  return (
    <NodeViewWrapper
      className="overflow-hidden rounded-9 border border-line bg-inset"
      data-drag-handle
    >
      <div
        contentEditable={false}
        className="flex min-h-9 items-center gap-2 border-b border-line px-2.5 text-10 font-semibold text-muted select-none"
      >
        <FileCode2 size={13} aria-hidden className="flex-none" />
        <span className="min-w-0 flex-1 truncate">
          {tri(
            lang,
            "Bloco em Markdown",
            "Markdown block",
            "Bloque en Markdown",
          )}
        </span>
        {!editing && editor.isEditable && (
          <button
            type="button"
            data-ui
            className={buttonClass({
              tone: "quiet",
              size: "sm",
              className: "min-h-7 px-2 text-10",
            })}
            onClick={() => setEditing(true)}
          >
            <Pencil size={12} aria-hidden />
            {editLabel(lang)}
          </button>
        )}
      </div>
      {editing ? (
        <div className="p-2.5" contentEditable={false}>
          <SourceEditor
            lang={lang}
            initial={source}
            onApply={apply}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        // A div rather than a pre: inside the page's Markdown look a pre
        // takes the code block's frame (`.markdown-body pre`).
        <div
          contentEditable={false}
          className="px-3 py-2.5 font-mono text-11 leading-normal whitespace-pre-wrap text-dim [overflow-wrap:anywhere]"
        >
          {source}
        </div>
      )}
    </NodeViewWrapper>
  );
}

/** Source inside a line: its text as code, edited in a popover. */
export function SourceInlineView({
  node,
  editor,
  getPos,
  updateAttributes,
}: ReactNodeViewProps) {
  const { lang, dialect } = useRichEditor();
  const [open, setOpen] = useState(false);
  const source = String(node.attrs.source ?? "");
  const label = editLabel(lang);
  return (
    <NodeViewWrapper
      as="span"
      className="inline-flex max-w-full items-center gap-1 rounded-5 border border-line bg-inset py-px pr-0.5 pl-1.5 align-middle font-mono text-11 text-dim"
      contentEditable={false}
    >
      <span className="min-w-0 truncate whitespace-pre">{source}</span>
      {editor.isEditable && (
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Tooltip label={label}>
            <Popover.Trigger
              className="grid size-5 flex-none cursor-pointer place-items-center rounded-4 text-muted hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
              data-ui
              aria-label={label}
            >
              <Pencil size={11} aria-hidden />
            </Popover.Trigger>
          </Tooltip>
          <Popover.Portal>
            <Popover.Content
              className={menuPanelClass("w-80 p-3")}
              aria-label={label}
            >
              <SourceEditor
                lang={lang}
                initial={source}
                onCancel={() => setOpen(false)}
                onApply={(next) => {
                  setOpen(false);
                  const pos = getPos();
                  if (typeof pos !== "number") return;
                  applySource(
                    editor,
                    pos,
                    node.nodeSize,
                    next,
                    dialect,
                    true,
                    updateAttributes,
                  );
                }}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </NodeViewWrapper>
  );
}

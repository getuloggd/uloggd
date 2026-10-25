"use client";

import dynamic from "next/dynamic";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  DIALECTS,
  dialectLimit,
  measureText,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";
import type { CompactEditorApi } from "./compact-editor";
import { compactFrameClass } from "./editor-classes";
import { EmojiButton } from "./emoji-button";
import { enterAction, isComposingKey } from "./enter-policy";
import { FormatHelpButton } from "./format-help-button";
import { keepsShell, type ShellFocus } from "./handover";
import { submitImplicitly } from "./implicit-submit";
import { fitText } from "./length";
import { insertAtCaret } from "./insert-at-caret";
import { noticeText, type RichNotice, type SaveRef } from "./notices";

const loadEditor = () => import("./compact-editor");

const CompactEditor = dynamic(
  () => loadEditor().then((module) => module.CompactEditor),
  { ssr: false, loading: () => null },
);

/*
 * Whether the editor's chunk has arrived, for every field on the page: one
 * download, and a field mounted after it (a reply opened later) starts as
 * the editor at once.
 */
let loaded = false;
const waiting = new Set<() => void>();

function preloadEditor() {
  void loadEditor().then(() => {
    if (loaded) return;
    loaded = true;
    waiting.forEach((listener) => listener());
  });
}

function onLoaded(listener: () => void) {
  waiting.add(listener);
  return () => {
    waiting.delete(listener);
  };
}

const noop = () => () => {};

/** Whether a finger can be a pointer here, so a soft keyboard may be open. */
const coarsePointer = () => window.matchMedia("(any-pointer: coarse)").matches;

export type CompactFieldProps = {
  /** The field's id; its label and messages are named from it. */
  id: string;
  /** For a form that reads `FormData`. */
  name?: string;
  value: string;
  onChange: (value: string) => void;
  dialect: DialectName;
  /** The limit, as the dialect counts it; the dialect's own by default. */
  maxLength?: number;
  lang: UiLang;
  /** A visible label over the field (this or `labelledBy` names it). */
  label?: ReactNode;
  /** Or the id of a label elsewhere. */
  labelledBy?: string;
  /**
   * The ids of what describes the field (its hint, a counter of its own),
   * read before the error's.
   */
  describedBy?: string;
  placeholder?: string;
  /** How many lines tall it starts. */
  rows?: number;
  error?: string;
  /** At the footer's start, before the counter: a comment's spoiler mark. */
  start?: ReactNode;
  /** At the footer's end: the send button. */
  action?: ReactNode;
  /**
   * One more button in the frame's corner, beside the emoji button (a
   * comment's GIF button); the frame leaves room for it. Only the comment
   * forms fill it.
   */
  tools?: ReactNode;
  /** What the text carries, under the frame (a comment's GIF). */
  attachment?: ReactNode;
  /** Sends the text (checked by the editor once it is there). */
  onSubmit?: (text: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  /** Receives the editor's checked save, for a form that saves by itself. */
  saveRef?: SaveRef;
};

/**
 * A comment, a bio, a description: the compact rich text field
 * (docs/architecture/rich-text.md, section 3).
 *
 * The server draws a real textarea (an input for a one-line dialect) in
 * the comment field's frame, with its name, placeholder and counter, so it
 * works without JavaScript and grows like every textarea. The editor's
 * chunk loads when the field comes into view or the page is idle (or the
 * pointer or focus reaches it), and then takes the textarea's place with
 * its text and caret. Someone typing in the textarea keeps it until they
 * leave it, and so does a finger that only tapped it, whose soft keyboard
 * would close (`keepsShell`). The emoji button sits in the frame, beside
 * the text, after the "?" that lists the formatting the field accepts
 * (`FormatHelpButton`).
 *
 * The root carries `data-compact-field`: a form's older stylesheet scopes
 * its `label`, `textarea` and `footer` rules with
 * `:not([data-compact-field] *)`, so they never draw over the field's own
 * utilities (unlayered, they would win).
 */
export function CompactField({
  id,
  name,
  value,
  onChange,
  dialect,
  maxLength,
  lang,
  label,
  labelledBy,
  describedBy,
  placeholder,
  rows = 2,
  error,
  start,
  action,
  tools,
  attachment,
  onSubmit,
  disabled = false,
  autoFocus,
  className,
  saveRef,
}: CompactFieldProps) {
  const limit = maxLength ?? dialectLimit(dialect);
  const { multiline } = DIALECTS[dialect];
  const editorLoaded = useSyncExternalStore(
    onLoaded,
    () => loaded,
    () => false,
  );
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  // Typing in the focused textarea: the editor waits for it to be left.
  const [typing, setTyping] = useState(false);
  // How the textarea has focus, if it has: under a finger, a person's
  // focus makes the editor wait too.
  const [focus, setFocus] = useState<ShellFocus | null>(null);
  // The focus `autoFocus` gives is nobody's until the field is touched.
  const autoFocused = useRef(Boolean(autoFocus));
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState<RichNotice | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const editor = useRef<CompactEditorApi | null>(null);
  const handover = useRef<{ offset: number; focus: boolean } | null>(null);

  // Named by its label; without one, as the full editor is.
  const labelId = labelledBy ?? (label ? `${id}-label` : undefined);
  const fallbackName = labelId
    ? undefined
    : tri(lang, "Texto", "Text", "Texto");
  const errorId = `${id}-error`;
  // The textarea and the editor that takes its place are described alike.
  const describedIds =
    [describedBy, error ? errorId : null].filter(Boolean).join(" ") ||
    undefined;
  const minHeight = `calc(${rows} * 1.55em + 22px)`;
  const mountEditor = editorLoaded && (ready || !keepsShell({ typing, focus }));
  const length = measureText(dialect, value);

  // The chunk loads when the field is in view or the page is idle.
  useEffect(() => {
    if (loaded) return;
    const node = frame.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) preloadEditor();
      },
      { rootMargin: "200px" },
    );
    if (node) observer.observe(node);
    const idle =
      "requestIdleCallback" in window
        ? window.requestIdleCallback(preloadEditor, { timeout: 5000 })
        : undefined;
    const timer =
      idle === undefined ? window.setTimeout(preloadEditor, 3000) : undefined;
    return () => {
      observer.disconnect();
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
    };
  }, []);

  // The caret is read off the textarea before it goes, and put in the
  // editor once the editor is on screen (a hidden one cannot take focus).
  function handOver(api: CompactEditorApi) {
    const field = shell.current;
    const focused = field !== null && document.activeElement === field;
    // A focus from before the page's script ran (a tap while it loaded)
    // never reached `onFocus`: a person's, unless `autoFocus` gave it.
    if (focused && !focus) {
      const seen = {
        touched: !autoFocused.current,
        coarsePointer: coarsePointer(),
      };
      autoFocused.current = false;
      if (keepsShell({ typing, focus: seen })) {
        setFocus(seen);
        return;
      }
    }
    editor.current = api;
    handover.current = field
      ? { offset: field.selectionStart ?? field.value.length, focus: focused }
      : null;
    setReady(true);
  }

  useLayoutEffect(() => {
    const caret = handover.current;
    if (!ready || !caret || !editor.current) return;
    handover.current = null;
    editor.current.place(caret.offset, caret.focus);
  }, [ready]);

  function change(next: string) {
    onChange(limit == null ? next : fitText(dialect, next, limit));
  }

  // The textarea follows the dialect's Enter as far as it can: Mod+Enter
  // and, where Enter sends, Enter on a fine pointer send, to `onSubmit` or
  // else through the form's own submit button, as the editor does.
  function keyDown(
    event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
  ) {
    if (event.key !== "Enter") return;
    const form = event.currentTarget.form;
    const action = enterAction({
      policy: DIALECTS[dialect].enter,
      shift: event.shiftKey,
      mod: event.ctrlKey || event.metaKey,
      alt: event.altKey,
      composing: isComposingKey(event.nativeEvent),
      suggesting: false,
      inList: false,
      inCode: false,
      finePointer: window.matchMedia("(pointer: fine)").matches,
      canSend: Boolean(onSubmit ?? form),
    });
    if (action !== "send") return;
    event.preventDefault();
    if (onSubmit) onSubmit(value);
    else if (form) submitImplicitly(form);
  }

  const shellProps = {
    id,
    ref: shell,
    name,
    value,
    placeholder,
    disabled,
    autoFocus,
    "aria-labelledby": labelId,
    "aria-label": fallbackName,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedIds,
    onPointerEnter: preloadEditor,
    onPointerDown: () => {
      // A tap on the field `autoFocus` focused makes it the person's.
      autoFocused.current = false;
      setFocus((now) =>
        now && !now.touched ? { ...now, touched: true } : now,
      );
    },
    onFocus: () => {
      preloadEditor();
      setFocus({
        touched: !autoFocused.current,
        coarsePointer: coarsePointer(),
      });
      autoFocused.current = false;
    },
    onChange: (event: { target: { value: string } }) => {
      setTyping(true);
      change(event.target.value);
    },
    onBlur: () => {
      setTyping(false);
      setFocus(null);
    },
    onKeyDown: keyDown,
    style: { minHeight: multiline ? minHeight : undefined },
    className:
      "min-w-0 flex-1 bg-transparent px-3 py-2.75 text-12 leading-[1.55] text-fg outline-none placeholder:text-muted disabled:cursor-not-allowed",
  };

  return (
    <div data-compact-field="" className={cn("grid min-w-0 gap-2", className)}>
      {label && (
        <label
          id={labelledBy ? undefined : labelId}
          htmlFor={id}
          className="text-11 font-semibold text-dim"
          // The editor's text is no form control a label can focus.
          onClick={(event) => {
            if (!ready || !editor.current) return;
            event.preventDefault();
            editor.current.focus();
          }}
        >
          {label}
        </label>
      )}
      <div className="relative min-w-0">
        <div
          ref={frame}
          // Room for two buttons at the end, where the frame leaves room for
          // one (`EmojiInput`'s), and for a third when `tools` holds one:
          // 32px each (40px under a finger), 2px between, 4px to the edge.
          className={cn(
            compactFrameClass,
            tools
              ? "pr-26.5 pointer-coarse:pr-32.5"
              : "pr-18 pointer-coarse:pr-22",
          )}
          data-invalid={error ? "" : undefined}
          data-disabled={disabled ? "" : undefined}
        >
          {!ready &&
            (multiline ? (
              <textarea {...shellProps} rows={rows} />
            ) : (
              <input
                {...shellProps}
                type="text"
                enterKeyHint={onSubmit ? "send" : "done"}
              />
            ))}
          {mountEditor && (
            <div className={ready ? "contents" : "hidden"}>
              <CompactEditor
                name={name}
                value={value}
                onChange={onChange}
                dialect={dialect}
                maxLength={limit}
                lang={lang}
                placeholder={placeholder}
                labelledBy={labelId}
                describedBy={describedIds}
                invalid={Boolean(error)}
                disabled={disabled}
                minHeight={multiline ? minHeight : undefined}
                onSubmit={onSubmit}
                onReady={handOver}
                onNotice={setNotice}
                saveRef={saveRef}
              />
            </div>
          )}
        </div>
        {/* In the frame's last corner, beside the text (the frame leaves
            them room): the formatting this field accepts, a comment's GIF,
            then the emoji. Drawn by the server too, so nothing moves when
            the page comes alive; off until then, as they need the page's
            script. */}
        <div className="absolute right-1 bottom-1 flex items-center gap-0.5">
          <FormatHelpButton
            dialect={dialect}
            surface="compact"
            lang={lang}
            limit={limit}
            disabled={disabled || !hydrated}
          />
          {tools}
          <EmojiButton
            lang={lang}
            disabled={disabled || !hydrated}
            onEmojiSelect={(emoji) => {
              if (ready && editor.current) editor.current.insert(emoji);
              else if (shell.current) insertAtCaret(shell.current, emoji);
            }}
          />
        </div>
      </div>
      {attachment}
      {error && (
        <p
          id={errorId}
          className="m-0 text-10 leading-[1.45] font-[560] text-danger"
          role="alert"
        >
          {error}
        </p>
      )}
      <div role="status" aria-live="polite" className="empty:hidden">
        {notice && (
          <p className="m-0 text-10 leading-[1.45] text-danger">
            {noticeText(notice, lang)}
          </p>
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {start}
        <small
          className="ml-auto text-10 text-muted tabular-nums data-warning:text-danger"
          data-warning={limit != null && length > limit * 0.9 ? "" : undefined}
        >
          {length}
          {limit == null ? "" : `/${limit}`}
        </small>
        {action}
      </footer>
    </div>
  );
}

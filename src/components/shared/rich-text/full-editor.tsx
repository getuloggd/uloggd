"use client";

import type { AnyExtension, Editor } from "@tiptap/core";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Tiptap } from "@tiptap/react";
import {
  Columns2,
  Eye,
  GripVertical,
  Maximize2,
  Minimize2,
  Pencil,
  type LucideIcon,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  dialectLimit,
  measureText,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";
import {
  fullFootClass,
  fullFrameClass,
  fullSourceEditableClass,
  fullTabsRowClass,
} from "./editor-classes";
import {
  createEmojiStore,
  emojiSuggestion,
  emojiSuggestionKey,
} from "./emoji-suggestion";
import { EmojiSuggestions } from "./emoji-suggestions";
import { isComposingKey } from "./enter-policy";
import { CompactKeymap } from "./extensions/compact-keymap";
import { EscapeGoesOn } from "./extensions/escape-goes-on";
import { SelectionOnKeydown } from "./extensions/selection-on-keydown";
import { sourceDocument } from "./extensions/source-document";
import { SourceEmoji } from "./extensions/source-emoji";
import { inSourceCode, SourceFormatting } from "./extensions/source-formatting";
import { SourceMentions } from "./extensions/source-mentions";
import { SourceShortcuts } from "./extensions/source-shortcuts";
import { SourceToolShortcuts } from "./extensions/source-tool-shortcuts";
import { FullEditorToolbar } from "./full-editor-toolbar";
import { createHolder } from "./holder";
import { FullEditorLoading } from "./full-editor-loading";
import {
  createMentionStore,
  mentionSuggestion,
  mentionSuggestionKey,
  sourceMentionOptions,
} from "./mention-suggestion";
import { MentionSuggestions } from "./mention-suggestions";
import { noticeText, type SaveRef } from "./notices";
import { FULL_LOOKS } from "./source-looks";
import { useSourceEditor } from "./use-source-editor";

type Tab = "write" | "preview" | "sidebyside";

/** Whether a media query matches now, following it as it changes. */
function useMatches(query: string) {
  return useSyncExternalStore(
    (change) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", change);
      return () => media.removeEventListener("change", change);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Scrolls the line the caret is on into view. ProseMirror's own scroll
 * follows the page's selection, which is not in the text when the focus
 * went to the full screen button, so the line itself is scrolled to.
 */
function revealCaret(editor: Editor) {
  const { doc, selection } = editor.state;
  const $head = doc.resolve(selection.head);
  if ($head.depth < 1) return;
  const line = editor.view.nodeDOM($head.before(1));
  if (line instanceof HTMLElement) line.scrollIntoView({ block: "nearest" });
}

export type FullEditorProps = {
  value: string;
  onChange: (value: string) => void;
  /** A hidden input's name, for a form that reads `FormData`. */
  name?: string;
  dialect: DialectName;
  /** The limit, as the dialect counts it; the dialect's own by default. */
  maxLength?: number;
  lang: UiLang;
  /** The id of a visible label, for the text's accessible name. */
  labelledBy?: string;
  placeholder?: string;
  /** Receives the checked save, for a form that saves by itself. */
  saveRef?: SaveRef;
  /** Added to the frame's classes (a settings card's 8px corners). */
  frameClassName?: string;
  /** The text's minimum height, on the text and its panes (224px). */
  minHeightClass?: string;
};

/**
 * The review and showcase editor, and the Studio's text block
 * (docs/architecture/rich-text.md, section 3): a source editor, as the
 * compact field is since the owner's decision of 2026-10-24. The text is
 * the Markdown as typed, every marker kept, and the formatting is drawn
 * live over it as the dialect's page reads it, at the long editor's size
 * (`FULL_LOOKS`). On the Composable API (`<Tiptap>` with `useTiptap()`),
 * because the bar, the counter, the lists and the preview are siblings
 * that all need the editor.
 *
 * As the Markdown editor was: Write and Preview tabs, Side by side in full
 * screen from 1024px and wherever the editor itself is 960px wide (a
 * draggable split from 20 to 80%), the counter and its bar on the stored
 * text's length (at the foot here, where the Markdown editor had them by
 * the tabs), full screen drawn beside the dialog it is in, and a hidden
 * input for `name`, outside the full screen, so it stays in its form.
 *
 * Enter continues a list or a quote and Shift+Enter writes a plain line
 * (`paragraph`); Tab leaves the field except inside fenced code, and
 * Ctrl+] and Ctrl+[ indent and outdent (`SourceToolShortcuts`). `@` lists
 * people and `:` with two letters lists emoji. The editor is made once:
 * the tabs hide its pane, and full screen moves it, so its undo history
 * and its caret stay.
 */
export function FullEditor({
  value,
  onChange,
  name,
  dialect,
  maxLength,
  lang,
  labelledBy,
  placeholder,
  saveRef,
  frameClassName,
  minHeightClass = "min-h-56",
}: FullEditorProps) {
  const limit = maxLength ?? dialectLimit(dialect);
  const [tab, setTab] = useState<Tab>("write");
  const [fullscreen, setFullscreen] = useState(false);
  // Where the full-screen frame is drawn (`fullScreenHost`).
  const [frameHost, setFrameHost] = useState<HTMLElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  const [split, setSplit] = useState(50);
  const largeScreen = useMatches("(min-width: 1024px)");
  const splitRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const toggled = useRef(false);
  const backToText = useRef(false);
  const draggingRef = useRef(false);
  const [linkRequest] = useState(() => createHolder<(() => void) | null>(null));
  const counterId = useId();
  const deferred = useDeferredValue(value);

  const [mentions] = useState(() => ({
    store: createMentionStore(),
    key: mentionSuggestionKey(),
  }));
  const [emoji] = useState(() => ({
    store: createEmojiStore(),
    key: emojiSuggestionKey(),
  }));
  const [extensions] = useState<AnyExtension[]>(() => [
    ...sourceDocument(true),
    SourceFormatting.configure({ dialect, looks: FULL_LOOKS }),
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
      policy: "paragraph",
      // Either list on screen takes Enter, Tab and Escape.
      suggesting: () =>
        mentions.store.getSnapshot().open || emoji.store.getSnapshot().open,
      canSend: () => false,
    }),
    SourceToolShortcuts.configure({
      dialect,
      onLink: () => linkRequest.get()?.(),
    }),
    EscapeGoesOn.configure({
      listing: () =>
        mentions.store.getSnapshot().open || emoji.store.getSnapshot().open,
    }),
  ]);

  const { editor, notice, hiddenInput } = useSourceEditor({
    dialect,
    value,
    onChange,
    maxLength: limit,
    extensions,
    saveRef,
    attributes: {
      // The minimum height is the text's own, so a click anywhere in the
      // stage puts the caret in it; in full screen it fills its pane.
      class: cn(
        fullSourceEditableClass,
        fullscreen ? "min-h-full" : minHeightClass,
      ),
      role: "textbox",
      "aria-multiline": "true",
      "aria-describedby": counterId,
      ...(labelledBy
        ? { "aria-labelledby": labelledBy }
        : { "aria-label": tri(lang, "Texto", "Text", "Texto") }),
    },
  });

  const sideBySide = (fullscreen && largeScreen) || wide;
  const activeTab = tab === "sidebyside" && !sideBySide ? "write" : tab;
  const showEditor = activeTab !== "preview";
  const showPreview = activeTab !== "write";
  const length = measureText(dialect, value);
  const percent = limit ? Math.min(100, (length / limit) * 100) : 0;

  // The editor's own width: side by side wherever it is wide enough.
  useEffect(() => {
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) =>
      setWide(entry.contentRect.width >= 960),
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);

  // Full screen holds the page still, and gives back what it found: a
  // dialog around the editor already holds it (Base UI writes the body's
  // or the root's `overflow-x` and `overflow-y`), and clearing the body's
  // overflow on the way out, as the editor did, could free the page
  // behind the dialog. Given back only while it is still ours: a dialog
  // closed meanwhile has put back its own.
  useEffect(() => {
    if (!fullscreen) return;
    const { style } = document.body;
    const found = { overflowX: style.overflowX, overflowY: style.overflowY };
    style.overflowX = "hidden";
    style.overflowY = "hidden";
    return () => {
      if (style.overflowX === "hidden" && style.overflowY === "hidden")
        Object.assign(style, found);
    };
  }, [fullscreen]);

  // After a full screen toggle the frame is drawn again elsewhere, and
  // focus was left on nothing: it goes back into the text after an Escape
  // typed there, otherwise to the full screen button. The text's new pane
  // starts at its top, and so does the page's after Preview, so the
  // caret's line is scrolled into view, then and on returning to Write.
  const shown = useRef({ fullscreen, showEditor });
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const before = shown.current;
    shown.current = { fullscreen, showEditor };
    const backToWrite = showEditor && !before.showEditor;
    if (before.fullscreen === fullscreen && !backToWrite) return;
    if (backToText.current) editor.commands.focus();
    else if (toggled.current) toggleRef.current?.focus();
    backToText.current = false;
    toggled.current = false;
    if (showEditor) revealCaret(editor);
  }, [editor, fullscreen, showEditor]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!draggingRef.current || !splitRef.current) return;
      const rect = splitRef.current.getBoundingClientRect();
      setSplit(
        Math.min(
          80,
          Math.max(20, ((event.clientX - rect.left) / rect.width) * 100),
        ),
      );
    };
    const end = () => {
      draggingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };
  }, []);

  if (!editor) return <FullEditorLoading lang={lang} />;

  /*
   * Escape, on the outermost element the editor draws (the full screen's
   * layer, its scrim included, or the frame). A dialog around the editor
   * closes on any Escape that reaches it, whether or not something took it
   * first (Base UI's dismiss does not read `defaultPrevented`), and the
   * Studio deselects its block on one:
   *
   * - one something in the frame already took is stopped here;
   * - in full screen, Escape leaves it and goes no further, focus back
   *   where it was typed;
   * - otherwise it goes on, and closes the dialog.
   *
   * A key from the text is never one taken: an open people or emoji list
   * stops its Escape before it gets here (`compact-keymap.ts`), and any
   * other goes on uncancelled (`EscapeGoesOn`), which the Studio needs to
   * give the focus back to the block.
   *
   * It works because the editor is always inside a React portal (the
   * dialog's, or the full screen's), where React stops the key before the
   * document, on which Base UI listens. Only a key from the editor's own
   * elements: a popup opened from the bar is drawn in another portal, and
   * closes on its own Escape. Never a key a keyboard is composing with.
   */
  const onEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || isComposingKey(event.nativeEvent)) return;
    const target = event.target as Node;
    if (!event.currentTarget.contains(target)) return;
    const inText = editor.view.dom.contains(target);
    if (event.defaultPrevented && !inText) {
      event.stopPropagation();
      return;
    }
    if (!fullscreen) return;
    event.preventDefault();
    event.stopPropagation();
    if (inText) backToText.current = true;
    else toggled.current = true;
    setFullscreen(false);
  };

  const exitLabel = tri(
    lang,
    "Sair da tela cheia",
    "Exit fullscreen",
    "Salir de pantalla completa",
  );
  const tabs: Array<[Tab, LucideIcon, string]> = [
    ["write", Pencil, tri(lang, "Escrever", "Write", "Escribir")],
    ["preview", Eye, tri(lang, "Visualizar", "Preview", "Previsualizar")],
    ...(sideBySide
      ? [
          [
            "sidebyside",
            Columns2,
            tri(lang, "Lado a lado", "Side by side", "Lado a lado"),
          ] as [Tab, LucideIcon, string],
        ]
      : []),
  ];

  const content = (
    <Tiptap editor={editor}>
      <div
        ref={setFrame}
        data-full-editor=""
        data-dialect={dialect}
        onKeyDown={fullscreen ? undefined : onEscape}
        className={cn(
          fullFrameClass,
          frameClassName,
          // Below 621px the full screen frame is the window, with no border
          // to take the focus edge, so it draws none: its outline alone
          // was a stray line 1px in from the window's edge.
          fullscreen &&
            "relative z-1 size-full animate-popover-in rounded-16 bg-overlay max-sm:rounded-none max-sm:border-0 max-sm:has-[[contenteditable]:focus]:outline-none",
        )}
      >
        <div className={fullTabsRowClass}>
          <div
            // Two or three tabs: never wide enough to need the bar's own
            // scroller. The row draws the line under them, so the bar's own
            // would be a second one stopping after the last tab.
            className={tabBarClass({
              className: "self-stretch overflow-visible border-b-0",
            })}
            role="tablist"
            aria-label={tri(
              lang,
              "Modo do editor",
              "Editor mode",
              "Modo del editor",
            )}
          >
            {tabs.map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={tabClass({
                  className: "min-w-8.5 aria-selected:font-[640]",
                })}
                data-ui
                onClick={() => setTab(id)}
              >
                <Icon size={15} aria-hidden />
                {label}
              </button>
            ))}
          </div>
          <button
            ref={toggleRef}
            type="button"
            data-ui
            aria-label={
              fullscreen
                ? exitLabel
                : tri(lang, "Tela cheia", "Fullscreen", "Pantalla completa")
            }
            onClick={(event) => {
              if (!fullscreen)
                setFrameHost(fullScreenHost(event.currentTarget));
              toggled.current = true;
              setFullscreen((current) => !current);
            }}
            className="relative inline-flex min-w-8.5 cursor-pointer items-center justify-center gap-1.5 px-2.25 text-muted transition-colors duration-(--motion-quick) hover:text-dim focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright max-sm:px-2"
          >
            {fullscreen ? (
              <Minimize2 size={16} aria-hidden />
            ) : (
              <Maximize2 size={16} aria-hidden />
            )}
          </button>
        </div>
        {showEditor && (
          <FullEditorToolbar
            dialect={dialect}
            lang={lang}
            linkRequest={linkRequest}
            limit={limit}
          />
        )}
        <div
          ref={splitRef}
          className={cn(
            "flex flex-1 overflow-hidden",
            fullscreen ? "min-h-0" : minHeightClass,
          )}
        >
          {/* A grid, as is the text's own wrapper, so the text stretches
              to its pane wherever the pane is taller (full screen, or
              beside a longer preview) and a click there finds it. The
              wrapper's `min-w-0`, as in the compact field: TipTap's own
              stylesheet sets `break-word`, which leaves a long link's
              width in the text's smallest width, and a grid item without
              it would grow the pane to that link instead of wrapping it. */}
          <div
            className={cn(
              "grid min-w-0",
              fullscreen ? "min-h-0 overflow-y-auto" : minHeightClass,
            )}
            hidden={!showEditor}
            style={{
              width: activeTab === "sidebyside" ? `${split}%` : "100%",
            }}
          >
            <Tiptap.Content className="grid min-w-0" />
          </div>
          {activeTab === "sidebyside" && (
            <button
              type="button"
              data-ui
              className="relative grid w-0.75 flex-none cursor-col-resize touch-none place-items-center border-0 bg-line-strong p-0 text-transparent before:absolute before:h-full before:w-4.25 before:content-[''] hover:bg-brand-bright hover:text-fg focus-visible:bg-brand-bright focus-visible:text-fg focus-visible:outline-none [&>svg]:pointer-events-none [&>svg]:absolute [&>svg]:rounded-5 [&>svg]:bg-brand [&>svg]:py-0.75"
              aria-label={tri(
                lang,
                "Redimensionar painéis",
                "Resize panels",
                "Redimensionar paneles",
              )}
              onPointerDown={(event) => {
                event.preventDefault();
                draggingRef.current = true;
                document.body.style.cursor = "col-resize";
                document.body.style.userSelect = "none";
              }}
              onKeyDown={(event) => {
                const step =
                  event.key === "ArrowLeft"
                    ? -5
                    : event.key === "ArrowRight"
                      ? 5
                      : 0;
                if (!step) return;
                event.preventDefault();
                setSplit((current) =>
                  Math.min(80, Math.max(20, current + step)),
                );
              }}
            >
              <GripVertical size={14} aria-hidden />
            </button>
          )}
          {showPreview && (
            <div
              className={cn(
                "min-w-0 overflow-y-auto overscroll-contain bg-panel p-4",
                fullscreen ? "min-h-0" : minHeightClass,
              )}
              style={{
                width: activeTab === "sidebyside" ? `${100 - split}%` : "100%",
              }}
            >
              {deferred.trim() ? (
                <MarkdownContent
                  content={deferred}
                  lang={lang}
                  variant={dialect === "review" ? "review" : "showcase"}
                />
              ) : (
                <p className="text-12 text-muted">
                  {tri(
                    lang,
                    "Nada para visualizar.",
                    "Nothing to preview.",
                    "Nada que previsualizar.",
                  )}
                </p>
              )}
            </div>
          )}
        </div>
        {/* The length at the foot, at every width: under the tabs, its
            bar read as a second tab underline, and on a phone, where the
            counter had no room beside the tabs, the bar was all there
            was. A short track beside the count, with the notice before
            them. */}
        <div className={fullFootClass}>
          <div role="status" aria-live="polite" className="min-w-0 flex-1">
            {notice && (
              <p className="m-0 text-11 text-danger">
                {noticeText(notice, lang)}
              </p>
            )}
          </div>
          {limit ? (
            <span
              aria-hidden
              className="h-1 w-12 flex-none overflow-hidden rounded-full bg-inset"
            >
              <span
                className="block h-full rounded-full bg-brand-bright transition-[width] duration-(--motion-enter) data-warning:bg-danger"
                data-warning={percent > 90 || undefined}
                style={{ width: `${percent}%` }}
              />
            </span>
          ) : null}
          <span
            id={counterId}
            className="flex-none text-10 text-muted tabular-nums data-warning:text-danger"
            data-warning={percent > 90 || undefined}
          >
            {length.toLocaleString(lang)}
            {limit ? `/${limit.toLocaleString(lang)}` : ""}
          </span>
        </div>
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
      </div>
    </Tiptap>
  );

  return (
    <>
      {name && (
        <input type="hidden" name={name} value={value} ref={hiddenInput} />
      )}
      {fullscreen
        ? createPortal(
            <div
              data-full-editor-fullscreen=""
              onKeyDown={onEscape}
              className="fixed inset-0 z-(--layer-dialog) grid p-4 max-sm:p-0"
            >
              <button
                type="button"
                data-ui
                aria-label={exitLabel}
                onClick={() => {
                  toggled.current = true;
                  setFullscreen(false);
                }}
                // The scrim reaches the strip the root keeps for a classic
                // scrollbar, which no fixed layer covers (`rootVeilClass`),
                // over a dialog's veil when the editor is in one (its host).
                // Below 621px the frame fills the window to that strip,
                // which takes the frame's surface instead.
                className={cn(
                  "absolute inset-0 z-0 size-full border-0 bg-(--overlay-scrim) backdrop-blur-[7px]",
                  rootVeilClass(frameHost ? "scrimOverSkin" : "scrim"),
                  "max-sm:[:root:has(&:not([data-ending-style]))]:bg-overlay",
                )}
              />
              {content}
            </div>,
            frameHost ?? document.body,
          )
        : content}
    </>
  );
}

/**
 * Where the full-screen frame goes: beside the popup of the Base UI dialog
 * or sheet the editor is in (its portal's node), or the body.
 *
 * Every popup shares one layer, and the one added to the page later is drawn
 * on top. A popup opened inside the frame (the bar's menus and tooltips, the
 * people list, a game card's in the preview) goes to the portal of the
 * dialog the editor is in, because React's context crosses `createPortal`
 * and Base UI's portals nest in the nearest one. Drawn inside that same
 * portal, the frame comes after the dialog's popup and before anything
 * opened from it.
 */
function fullScreenHost(from: Element) {
  return from.closest<HTMLElement>("[data-base-ui-portal]");
}

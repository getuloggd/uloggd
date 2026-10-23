"use client";

import type { AnyExtension, Node } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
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
  fullEditableClass,
  fullFootClass,
  fullFrameClass,
  fullTabsRowClass,
} from "./editor-classes";
import { extensionsFor } from "./extensions-for";
import { RichPaste } from "./extensions/rich-paste";
import { RichShortcuts } from "./extensions/rich-shortcuts";
import { SelectionOnKeydown } from "./extensions/selection-on-keydown";
import { TopLevelSources } from "./extensions/top-level-sources";
import { TwemojiDecorations } from "./extensions/twemoji-decorations";
import { FullEditorToolbar } from "./full-editor-toolbar";
import { createHolder } from "./holder";
import { FullEditorLoading } from "./full-editor-loading";
import {
  createMentionStore,
  mentionSuggestion,
  mentionSuggestionKey,
} from "./mention-suggestion";
import { MentionSuggestions } from "./mention-suggestions";
import { withNodeViews, type NodeViews } from "./node-views/attach";
import { CalloutView } from "./node-views/callout-view";
import { DetailsView } from "./node-views/details-view";
import { RichEditorContext } from "./node-views/editor-context";
import { GameEmbedView } from "./node-views/game-embed-view";
import { ImageView, SpoilerImageView } from "./node-views/image-view";
import { RegionView } from "./node-views/region-view";
import { SourceBlockView, SourceInlineView } from "./node-views/source-view";
import { noticeText, type SaveRef } from "./notices";
import { useMarkdownEditor } from "./use-markdown-editor";

type Tab = "write" | "preview" | "sidebyside";

const VIEWS: NodeViews = {
  gameEmbed: GameEmbedView,
  image: ImageView,
  spoilerImage: SpoilerImageView,
  callout: CalloutView,
  details: DetailsView,
  region: RegionView,
  sourceBlock: SourceBlockView,
  sourceInline: SourceInlineView,
};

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
};

/**
 * The review and showcase editor (docs/architecture/rich-text.md, section
 * 3): TipTap over the stored Markdown, through the codec, on the Composable
 * API (`<Tiptap>` with `useTiptap()`), because the bar, the counter, the
 * people list and the preview are siblings that all need the editor.
 *
 * As the Markdown editor was: Write and Preview tabs, Side by side in full
 * screen from 1024px and wherever the editor itself is 960px wide (a
 * draggable split from 20 to 80%), the counter and its bar on the stored
 * text's length (at the foot here, where the Markdown editor had them by
 * the tabs), full screen drawn beside the dialog it is in, and a hidden
 * input for `name`.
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
  const draggingRef = useRef(false);
  const [linkRequest] = useState(() => createHolder<(() => void) | null>(null));
  const counterId = useId();
  const deferred = useDeferredValue(value);

  const [mentions] = useState(() => ({
    store: createMentionStore(),
    key: mentionSuggestionKey(),
  }));
  const [extensions] = useState<AnyExtension[]>(() => [
    ...withNodeViews(extensionsFor(dialect), VIEWS).map((extension) =>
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
    RichShortcuts.configure({ onLink: () => linkRequest.get()?.() }),
  ]);

  const { editor, notice, hiddenInput } = useMarkdownEditor({
    dialect,
    value,
    onChange,
    maxLength: limit,
    extensions,
    saveRef,
    attributes: {
      class: fullEditableClass,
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

  useEffect(() => {
    document.body.style.overflow = fullscreen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [fullscreen]);

  // Focus follows the full screen button into and out of full screen: the
  // frame is drawn again elsewhere, and focus was left on nothing.
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    toggleRef.current?.focus();
  }, [fullscreen]);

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

  if (!editor) return <FullEditorLoading lang={lang} lengthRow />;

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
    <RichEditorContext.Provider value={{ lang, dialect }}>
      <Tiptap editor={editor}>
        <div
          ref={setFrame}
          className={cn(
            fullFrameClass,
            fullscreen &&
              "relative z-1 size-full animate-popover-in rounded-16 bg-overlay max-sm:rounded-none max-sm:border-0",
          )}
        >
          {name && (
            <input type="hidden" name={name} value={value} ref={hiddenInput} />
          )}
          <div className={fullTabsRowClass}>
            <div
              // Two or three tabs: never wide enough to need the bar's own
              // scroller.
              className={tabBarClass({
                className: "self-stretch overflow-visible",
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
            />
          )}
          <div
            ref={splitRef}
            className={cn(
              "flex flex-1 overflow-hidden",
              fullscreen ? "min-h-0" : "min-h-56",
            )}
          >
            <div
              className={cn(
                "min-w-0",
                fullscreen ? "min-h-0 overflow-y-auto" : "min-h-56",
              )}
              hidden={!showEditor}
              style={{
                width: activeTab === "sidebyside" ? `${split}%` : "100%",
              }}
            >
              <Tiptap.Content />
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
                  fullscreen ? "min-h-0" : "min-h-56",
                )}
                style={{
                  width:
                    activeTab === "sidebyside" ? `${100 - split}%` : "100%",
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
        </div>
      </Tiptap>
    </RichEditorContext.Provider>
  );

  return fullscreen
    ? createPortal(
        <div className="fixed inset-0 z-(--layer-dialog) grid p-4 max-sm:p-0">
          <button
            type="button"
            data-ui
            aria-label={exitLabel}
            onClick={() => {
              toggled.current = true;
              setFullscreen(false);
            }}
            // The scrim reaches the strip the root keeps for a classic
            // scrollbar, which no fixed layer covers (`rootVeilClass`).
            // Below 621px the frame fills the window to that strip, which
            // takes the frame's surface instead.
            className={cn(
              "absolute inset-0 z-0 size-full border-0 bg-(--overlay-scrim) backdrop-blur-[7px]",
              rootVeilClass("scrim"),
              "max-sm:[html:has(&:not([data-ending-style]))]:bg-overlay",
            )}
          />
          {content}
        </div>,
        frameHost ?? document.body,
      )
    : content;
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

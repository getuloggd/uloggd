"use client";

import type { Editor } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { useTiptap, useTiptapState } from "@tiptap/react";
import {
  AlertCircle,
  AlignCenter,
  AtSign,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  Code,
  Contrast,
  EyeOff,
  FileCode2,
  GalleryHorizontal,
  Gamepad2,
  Heading,
  Image,
  ImageOff,
  ImagePlus,
  Italic,
  Languages,
  LayoutGrid,
  Link2,
  List,
  ListCollapse,
  ListOrdered,
  Minus,
  Monitor,
  Plus,
  Quote,
  Smartphone,
  Strikethrough,
  Table,
  Tag,
  Video,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import { eyebrowClass } from "@/components/ui/eyebrow";
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";
import { typeText } from "./editor-commands";
import type { Holder } from "./holder";
import { EmojiButton } from "./emoji-button";
import { FormatHelpButton } from "./format-help-button";
import {
  fullToolbarClass,
  fullToolbarRowClass,
  toolbarButtonClass,
} from "./editor-classes";
import { offsetOf } from "./extensions/source-document";
import { drawnReading } from "./extensions/source-formatting";
import { GamePicker } from "./game-picker";
import type { PickedGame } from "./game-slugs";
import { MediaForm, type MediaValues } from "./media-form";
import {
  activeTools,
  GAME_TOOL_KINDS,
  gameAt,
  gameEditKind,
  headingLevelAt,
  linkAt,
  replaceGame,
  replaceLink,
  setHeading,
  takesSeveralGames,
  toolEdit,
  unlink,
  type GameUnder,
  type LinkUnder,
} from "./source-commands";
import {
  TOGGLE_TOOLS,
  toolLabel,
  toolbarFor,
  type RichTool,
} from "./toolbar-tools";

const ICONS: Record<RichTool, LucideIcon> = {
  bold: Bold,
  italic: Italic,
  strikethrough: Strikethrough,
  link: Link2,
  image: Image,
  imagesize: ImagePlus,
  youtube: Video,
  code: Code,
  codeblock: FileCode2,
  ul: List,
  ol: ListOrdered,
  checklist: CheckSquare,
  quote: Quote,
  spoiler: EyeOff,
  spoilerimage: ImageOff,
  hr: Minus,
  alert: AlertCircle,
  center: AlignCenter,
  desktop: Monitor,
  mobile: Smartphone,
  mention: AtSign,
  game: Gamepad2,
  gamemini: Tag,
  gamegrid: LayoutGrid,
  gamegridauto: GalleryHorizontal,
  table: Table,
  details: ListCollapse,
  lang: Languages,
  theme: Contrast,
};

/** Tools that ask for something (an address, games) before inserting. */
type FormTool =
  | "link"
  | "image"
  | "imagesize"
  | "spoilerimage"
  | "youtube"
  | "game"
  | "gamemini"
  | "gamegrid"
  | "gamegridauto";

const FORM_TOOLS = new Set<RichTool>([
  "link",
  "image",
  "imagesize",
  "spoilerimage",
  "youtube",
  "game",
  "gamemini",
  "gamegrid",
  "gamegridauto",
]);

/**
 * A command of `source-commands.ts` on the text: its change dispatched as
 * one, and focus back in the text, the selection as the change left it.
 */
function edit(
  editor: Editor,
  command: (state: EditorState) => Transaction | null,
) {
  const tr = command(editor.state);
  if (tr) editor.view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
}

/** The bar's pressed toggles and the heading level of the caret's line. */
type Pressed = { on: Partial<Record<RichTool, boolean>>; heading: number };

const NOTHING_PRESSED: Pressed = { on: {}, heading: 0 };

/**
 * Whether the bar draws two pressed states alike. One not read (null,
 * while a long text waits to be read again) is taken as the one shown, so
 * the bar keeps what it last showed rather than ask for a reading.
 */
function samePressed(shown: Pressed | null, next: Pressed | null) {
  if (next === null) return true;
  if (shown === null || shown.heading !== next.heading) return false;
  return [...TOGGLE_TOOLS].every(
    (tool) => Boolean(shown.on[tool]) === Boolean(next.on[tool]),
  );
}

/**
 * A form asked for, and what it edits, read from the text once, when it
 * is asked for: the link or the game shortcode the selection is on, if
 * any, and whether a new link needs its words asked for (nothing is
 * selected to be them).
 */
type Pending = {
  tool: FormTool;
  anchor: HTMLElement | null;
  link: LinkUnder | null;
  game: GameUnder | null;
  withText: boolean;
};

function pendingFor(
  state: EditorState,
  tool: FormTool,
  anchor: HTMLElement | null,
): Pending {
  const link = tool === "link" ? linkAt(state) : null;
  return {
    tool,
    anchor,
    link,
    game: GAME_TOOL_KINDS[tool] ? gameAt(state) : null,
    withText: tool === "link" && !link && state.selection.empty,
  };
}

/**
 * The full editor's formatting bar (docs/architecture/rich-text.md,
 * section 3): the heading menu and the dialect's groups in a row that
 * scrolls, then, held at the bar's end, the formatting guide's "?", the
 * emoji button and, in a showcase, the "+" menu, as the Markdown editor had
 * them with the guide added. A toolbar with one stop for Tab, the arrows
 * moving between its buttons, and each toggle saying whether it is on
 * (`aria-pressed`).
 *
 * Every tool writes its Markdown into the text, or takes it out, as a
 * person would type it (`source-commands.ts`); what is pressed is read
 * from the reading the field is drawn from. The tools that ask for
 * something (an address, a picture, games) answer in one popover, anchored
 * to the button that asked, and edit the link or the game shortcode the
 * caret is on; `linkRequest` is where the editor's Ctrl+K asks for the
 * link's.
 */
export function FullEditorToolbar({
  dialect,
  lang,
  linkRequest,
  limit,
}: {
  dialect: DialectName;
  lang: UiLang;
  linkRequest: Holder<(() => void) | null>;
  /** The text's limit, for the formatting guide. */
  limit: number | null;
}) {
  const { editor } = useTiptap();
  const t = uiText(lang);
  const toolbar = toolbarFor(dialect);
  const bar = useRef<HTMLDivElement>(null);
  const { ref: row, fade } = useScrollFade<HTMLDivElement>();
  const plus = useRef<HTMLButtonElement>(null);
  const linkButton = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const sized = DIALECTS[dialect].imageSize;

  const pressed =
    useTiptapState(({ editor: current }): Pressed | null => {
      // The reading the field is drawn from, never a fresh one: this runs
      // on every change, and a long text is read once the typing pauses
      // (null until then, which `samePressed` keeps as it was shown).
      const reading = drawnReading(current.state);
      if (!reading) return null;
      const { doc, selection } = current.state;
      const from = offsetOf(doc, selection.from);
      return {
        on: activeTools(reading, from, offsetOf(doc, selection.to)),
        heading: headingLevelAt(reading, from),
      };
    }, samePressed) ?? NOTHING_PRESSED;

  function ask(tool: FormTool, anchor: HTMLElement | null) {
    answered.current = false;
    setPending(pendingFor(editor.state, tool, anchor));
  }

  useEffect(() => {
    linkRequest.set(() => {
      answered.current = false;
      setPending(
        pendingFor(editor.state, "link", linkButton.current ?? bar.current),
      );
    });
    return () => linkRequest.set(null);
  }, [editor, linkRequest]);

  function apply(tool: RichTool, anchor: HTMLElement | null, fromMenu = false) {
    if (FORM_TOOLS.has(tool)) {
      // From the menu, after it has closed and handed focus back.
      if (fromMenu) window.setTimeout(() => ask(tool as FormTool, anchor), 0);
      else ask(tool as FormTool, anchor);
      return;
    }
    edit(editor, (current) => toolEdit(current, tool, { lang, dialect }));
  }

  function answer(run: () => void) {
    answered.current = true;
    setPending(null);
    run();
  }

  // One Tab stop: the last button used, or the first.
  useLayoutEffect(() => {
    const buttons = [
      ...(bar.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ];
    const current =
      buttons.find((button) => button.tabIndex === 0) ?? buttons[0];
    for (const button of buttons) button.tabIndex = button === current ? 0 : -1;
  });

  function rove(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [
      ...(bar.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ].filter((button) => !button.disabled);
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const to =
      event.key === "ArrowRight"
        ? (at + 1) % buttons.length
        : event.key === "ArrowLeft"
          ? (at - 1 + buttons.length) % buttons.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : -1;
    if (to < 0) return;
    event.preventDefault();
    for (const button of buttons) button.tabIndex = -1;
    buttons[to].tabIndex = 0;
    buttons[to].focus();
  }

  const button = (tool: RichTool) => {
    const Icon = ICONS[tool];
    const label = toolLabel(tool, lang);
    return (
      <Tooltip key={tool} label={label}>
        <button
          type="button"
          data-ui
          ref={tool === "link" ? linkButton : undefined}
          className={toolbarButtonClass}
          aria-label={label}
          aria-pressed={
            TOGGLE_TOOLS.has(tool) ? Boolean(pressed.on[tool]) : undefined
          }
          // The text keeps its selection; the command puts focus back.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => apply(tool, event.currentTarget)}
          onFocus={(event) => {
            for (const other of bar.current?.querySelectorAll("button") ?? [])
              other.tabIndex = other === event.currentTarget ? 0 : -1;
          }}
        >
          <Icon size={16} aria-hidden />
        </button>
      </Tooltip>
    );
  };

  const headingLabel = tri(lang, "Título", "Heading", "Encabezado");
  const pendingLabel = pending ? toolLabel(pending.tool, lang) : "";
  const toolGameKind = pending ? GAME_TOOL_KINDS[pending.tool] : undefined;
  // Over a shortcode, what the picker writes it again as: a card's tool
  // over a grid edits the grid, its games shown, rather than drop them.
  const gameKind =
    toolGameKind && pending?.game
      ? gameEditKind(toolGameKind, pending.game.kind)
      : toolGameKind;

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={tri(lang, "Formatação", "Formatting", "Formato")}
      className={fullToolbarClass}
      onKeyDown={rove}
    >
      <div
        ref={row}
        // No right padding: the buttons held at the end always follow, and
        // the fade meets their divider.
        className={cn(
          fullToolbarRowClass,
          dialect === "review" && "px-1.5",
          "pr-0",
          fade,
        )}
      >
        {toolbar.heading && (
          <DropdownMenu.Root>
            <Tooltip label={headingLabel}>
              <DropdownMenu.Trigger
                // A menu button says its state through the menu's tick, not
                // `aria-pressed`; the fill still shows a heading is on.
                className={cn(
                  toolbarButtonClass,
                  "w-auto px-1.5 data-active:bg-brand-wash data-active:text-brand-bright",
                )}
                data-ui
                data-active={pressed.heading > 0 || undefined}
                aria-label={headingLabel}
              >
                <Heading size={16} aria-hidden />
                <ChevronDown size={11} aria-hidden />
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="min-w-41.25" sideOffset={5}>
                {[1, 2, 3, 4, 5, 6].map((level) => (
                  <DropdownMenu.Item
                    key={level}
                    // The ticked level again takes the heading away.
                    onSelect={() =>
                      edit(editor, (current) => setHeading(current, level))
                    }
                    className="items-baseline gap-2.25"
                  >
                    <strong className="min-w-5.5 text-12">H{level}</strong>
                    <span className="text-10 text-muted">{headingLabel}</span>
                    {pressed.heading === level && (
                      <Check size={13} aria-hidden className="self-center" />
                    )}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
        {toolbar.groups.map((group, index) => (
          <div
            key={index}
            className="flex gap-0.5 border-l border-line pl-1 first:border-l-0 first:pl-0"
          >
            {group.map(button)}
          </div>
        ))}
      </div>
      {/* The formatting this text accepts, then the emoji, as in the
          compact field's corner, and in a showcase the "+": at the bar's
          end, outside the row, so on a phone the groups scroll and fade out
          before them and none of them ever starts off screen. */}
      <div
        // The gap between groups before the divider, and the edge of the
        // row after the last button.
        className={cn(
          "flex flex-none items-center pl-0.5",
          dialect === "review" ? "pr-1.5" : "pr-2",
        )}
      >
        <div className="flex gap-0.5 border-l border-line pl-1">
          <FormatHelpButton
            dialect={dialect}
            surface="full"
            lang={lang}
            limit={limit}
            className={cn(toolbarButtonClass, "pointer-coarse:size-7.75")}
          />
          <EmojiButton
            lang={lang}
            className={cn(toolbarButtonClass, "pointer-coarse:size-7.75")}
            side="bottom"
            onEmojiSelect={(emoji) => typeText(editor, emoji)}
          />
        </div>
        {toolbar.insert && (
          // The "+" at the bar's far end, as the Markdown editor had it.
          <div className="flex flex-none pl-1.5">
            <DropdownMenu.Root>
              <Tooltip label={t.insert}>
                <DropdownMenu.Trigger
                  ref={plus}
                  // In the accent colour, as the Markdown editor drew it: where
                  // the tools reached for now and then are.
                  className={cn(
                    toolbarButtonClass,
                    "text-brand-bright hover:text-brand-bright data-popup-open:text-brand-bright",
                  )}
                  data-ui
                  aria-label={t.insert}
                >
                  <Plus size={16} aria-hidden />
                </DropdownMenu.Trigger>
              </Tooltip>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="grid max-h-[min(420px,70dvh)] min-w-52 gap-1 overflow-y-auto p-1.5"
                  align="end"
                  sideOffset={6}
                  collisionPadding={12}
                >
                  {toolbar.insert.map((group) => (
                    <div
                      key={group.titleEn}
                      className="[&+&]:mt-1 [&+&]:border-t [&+&]:border-line [&+&]:pt-1.5"
                    >
                      <span
                        className={cn(
                          eyebrowClass,
                          "block px-2 pt-0.5 pb-1.25",
                        )}
                      >
                        {tri(lang, group.titlePt, group.titleEn, group.titleEs)}
                      </span>
                      {group.tools.map((tool) => {
                        const Icon = ICONS[tool];
                        return (
                          <DropdownMenu.Item
                            key={tool}
                            onSelect={() => apply(tool, plus.current, true)}
                            className="gap-2.25 text-12 [&>svg]:text-muted data-highlighted:[&>svg]:text-brand-bright"
                          >
                            <Icon size={15} aria-hidden />
                            {toolLabel(tool, lang)}
                          </DropdownMenu.Item>
                        );
                      })}
                    </div>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        )}
      </div>
      <Popover.Root
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        {pending && (
          <Popover.Portal>
            <Popover.Content
              anchor={pending.anchor}
              side="bottom"
              align="start"
              sideOffset={6}
              className={menuPanelClass("w-80 p-3")}
              aria-label={pendingLabel}
              // The form focuses its own field once drawn, without scrolling
              // (`useFocusWhenDrawn`). After an insert the text has focus
              // again; otherwise back to the button that asked.
              initialFocus={false}
              finalFocus={() => !answered.current}
            >
              {gameKind ? (
                <GamePicker
                  lang={lang}
                  multiple={takesSeveralGames(gameKind)}
                  initial={pending.game?.games}
                  editing={pending.game !== null}
                  onCancel={() => setPending(null)}
                  onPick={(games: PickedGame[]) =>
                    answer(() =>
                      edit(editor, (current) =>
                        pending.game
                          ? replaceGame(current, gameKind, games)
                          : toolEdit(current, pending.tool, {
                              lang,
                              dialect,
                              values: { games },
                            }),
                      ),
                    )
                  }
                />
              ) : (
                <MediaForm
                  kind={
                    pending.tool === "link"
                      ? "link"
                      : pending.tool === "youtube"
                        ? "youtube"
                        : pending.tool === "spoilerimage"
                          ? "spoilerimage"
                          : "image"
                  }
                  lang={lang}
                  sized={
                    pending.tool === "imagesize" ||
                    (pending.tool === "spoilerimage" && sized)
                  }
                  withText={pending.withText}
                  editing={pending.link !== null}
                  initial={pending.link ? { url: pending.link.url } : undefined}
                  onCancel={() => setPending(null)}
                  // Only a link with words loses its link and keeps them; an
                  // address alone would still be one, written bare.
                  onRemove={
                    pending.link && pending.link.wordsFrom !== null
                      ? () => answer(() => edit(editor, unlink))
                      : undefined
                  }
                  onSubmit={(values: MediaValues) =>
                    answer(() =>
                      edit(editor, (current) =>
                        pending.link
                          ? replaceLink(current, values.url)
                          : toolEdit(current, pending.tool, {
                              lang,
                              dialect,
                              values,
                            }),
                      ),
                    )
                  }
                />
              )}
            </Popover.Content>
          </Popover.Portal>
        )}
      </Popover.Root>
    </div>
  );
}

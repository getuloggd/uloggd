"use client";

import type { Editor, JSONContent } from "@tiptap/core";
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
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";
import { insertBlocks, typeText } from "./editor-commands";
import type { Holder } from "./holder";
import { EmojiButton } from "./emoji-button";
import {
  fullToolbarClass,
  fullToolbarRowClass,
  toolbarButtonClass,
} from "./editor-classes";
import { GamePicker } from "./game-picker";
import { slugsRawOf, type PickedGame } from "./game-slugs";
import { linkAddress, MediaForm, type MediaValues } from "./media-form";
import {
  TOGGLE_TOOLS,
  toolLabel,
  toolbarFor,
  type RichTool,
} from "./toolbar-tools";
import type { GameEmbedKind } from "./extensions/game-embed";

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

/** The mark or node each toggle tool shows the state of. */
const ACTIVE: Partial<Record<RichTool, string>> = {
  bold: "bold",
  italic: "italic",
  strikethrough: "strike",
  link: "link",
  code: "code",
  codeblock: "codeBlock",
  ul: "bulletList",
  ol: "orderedList",
  checklist: "taskList",
  quote: "blockquote",
  spoiler: "spoiler",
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

const GAME_KINDS: Partial<Record<RichTool, GameEmbedKind>> = {
  game: "card",
  gamemini: "mini",
  gamegrid: "grid",
  gamegridauto: "grid-auto",
};

const paragraph = (text: string): JSONContent => ({
  type: "paragraph",
  content: text ? [{ type: "text", text }] : [],
});

const region = (tag: string, text: string): JSONContent => ({
  type: "region",
  attrs: { tag },
  content: [paragraph(text)],
});

/**
 * What a tool does that needs nothing asked (a mark, a list, a block put
 * in), as editor commands. The words put in a new block are the Markdown
 * editor's, so the block shows where to write.
 */
function runCommand(editor: Editor, tool: RichTool, lang: UiLang) {
  const chain = () => editor.chain().focus();
  const text = tri(lang, "texto", "text", "texto");
  switch (tool) {
    case "bold":
      return chain().toggleBold().run();
    case "italic":
      return chain().toggleItalic().run();
    case "strikethrough":
      return chain().toggleStrike().run();
    case "code":
      return chain().toggleCode().run();
    case "codeblock":
      return chain().toggleCodeBlock().run();
    case "ul":
      return chain().toggleBulletList().run();
    case "ol":
      return chain().toggleOrderedList().run();
    case "checklist":
      return chain().toggleTaskList().run();
    case "quote":
      return chain().toggleBlockquote().run();
    case "spoiler":
      return chain().toggleSpoiler().run();
    case "hr":
      return chain().setHorizontalRule().run();
    case "alert":
      return (
        chain().wrapIn("callout", { type: "info", form: "container" }).run() ||
        insertBlocks(editor, [
          {
            type: "callout",
            attrs: { type: "info", form: "container" },
            content: [
              paragraph(
                tri(lang, "Texto do alerta", "Alert text", "Texto del aviso"),
              ),
            ],
          },
        ])
      );
    case "center":
    case "desktop":
    case "mobile":
      return (
        chain().wrapIn("region", { tag: tool }).run() ||
        insertBlocks(editor, [region(tool, text)])
      );
    case "theme":
      return insertBlocks(editor, [
        region(
          "dark",
          tri(
            lang,
            "Aparece no tema escuro",
            "Shows on the dark theme",
            "Aparece en el tema oscuro",
          ),
        ),
        region(
          "light",
          tri(
            lang,
            "Aparece no tema claro",
            "Shows on the light theme",
            "Aparece en el tema claro",
          ),
        ),
      ]);
    case "lang":
      return insertBlocks(editor, [
        region("pt", "Texto em português"),
        region("en", "English text"),
        region("es", "Texto en español"),
      ]);
    case "details":
      return insertBlocks(editor, [
        {
          type: "details",
          content: [
            {
              type: "detailsSummary",
              content: [
                {
                  type: "text",
                  text: tri(
                    lang,
                    "Título da seção",
                    "Section title",
                    "Título de la sección",
                  ),
                },
              ],
            },
            paragraph(text),
          ],
        },
      ]);
    case "table": {
      const column = tri(lang, "Coluna", "Column", "Columna");
      const cell = tri(lang, "dado", "data", "dato");
      return insertBlocks(editor, [
        {
          type: "sourceBlock",
          attrs: {
            source: `| ${column} 1 | ${column} 2 |\n| --- | --- |\n| ${cell} | ${cell} |`,
          },
        },
      ]);
    }
    case "mention": {
      // The `@` opens the people list where it is typed; a space first
      // when it would touch a word.
      const { $from } = editor.state.selection;
      const before = $from.parent.textBetween(
        Math.max(0, $from.parentOffset - 1),
        $from.parentOffset,
        undefined,
        " ",
      );
      return typeText(editor, /[\p{L}\p{N}_@/.]/u.test(before) ? " @" : "@");
    }
    default:
      return false;
  }
}

/** What a form's answer inserts. */
function runForm(
  editor: Editor,
  tool: FormTool,
  values: MediaValues,
  dialect: DialectName,
) {
  const chain = () => editor.chain().focus();
  const url = values.url.trim();
  const alt = values.text.trim() || null;
  const width = values.width.trim() ? Number(values.width) : null;
  switch (tool) {
    case "link": {
      const href = linkAddress(url);
      if (editor.state.selection.empty && !editor.isActive("link"))
        return chain()
          .insertContent({
            type: "text",
            text: values.text.trim() || href,
            marks: [{ type: "link", attrs: { href } }],
          })
          .run();
      return chain().extendMarkRange("link").setLink({ href }).run();
    }
    case "image":
      return chain()
        .insertContent({ type: "image", attrs: { form: "md", src: url, alt } })
        .run();
    case "imagesize":
      return chain()
        .insertContent({
          type: "image",
          attrs: { form: "html", src: url, alt, width },
        })
        .run();
    case "spoilerimage":
      return chain()
        .insertContent({
          type: "spoilerImage",
          attrs: {
            src: url,
            alt,
            width: DIALECTS[dialect].imageSize ? width : null,
          },
        })
        .run();
    case "youtube":
      return insertBlocks(editor, [paragraph(url)]);
    default:
      return false;
  }
}

type Pending = { tool: FormTool; anchor: HTMLElement | null };

/**
 * The full editor's formatting bar (docs/architecture/rich-text.md,
 * section 3): the heading menu, the dialect's groups, the emoji button and,
 * in a showcase, the "+" menu, as the Markdown editor had them. A toolbar
 * with one stop for Tab, the arrows moving between its buttons, and each
 * toggle saying whether it is on (`aria-pressed`).
 *
 * The tools that ask for something (an address, a picture, games) answer in
 * one popover, anchored to the button that asked; `linkRequest` is where the
 * editor's Ctrl+K asks for the link's.
 */
export function FullEditorToolbar({
  dialect,
  lang,
  linkRequest,
}: {
  dialect: DialectName;
  lang: UiLang;
  linkRequest: Holder<(() => void) | null>;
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

  const state = useTiptapState(({ editor: current }) => {
    const has = (name: string) =>
      Boolean(current.schema.nodes[name] ?? current.schema.marks[name]);
    const on: Partial<Record<RichTool, boolean>> = {};
    for (const [tool, name] of Object.entries(ACTIVE))
      on[tool as RichTool] = has(name) && current.isActive(name);
    const heading = has("heading")
      ? ([1, 2, 3, 4, 5, 6].find((level) =>
          current.isActive("heading", { level }),
        ) ?? 0)
      : 0;
    return { on, heading };
  });

  function ask(tool: FormTool, anchor: HTMLElement | null) {
    answered.current = false;
    setPending({ tool, anchor });
  }

  useEffect(() => {
    linkRequest.set(() => {
      answered.current = false;
      setPending({ tool: "link", anchor: linkButton.current ?? bar.current });
    });
    return () => linkRequest.set(null);
  }, [linkRequest]);

  function apply(tool: RichTool, anchor: HTMLElement | null, fromMenu = false) {
    if (FORM_TOOLS.has(tool)) {
      // From the menu, after it has closed and handed focus back.
      if (fromMenu) window.setTimeout(() => ask(tool as FormTool, anchor), 0);
      else ask(tool as FormTool, anchor);
      return;
    }
    runCommand(editor, tool, lang);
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
            TOGGLE_TOOLS.has(tool) ? Boolean(state.on[tool]) : undefined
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
        className={cn(
          fullToolbarRowClass,
          dialect === "review" && "px-1.5",
          toolbar.insert && "pr-0",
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
                data-active={state.heading > 0 || undefined}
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
                    onSelect={() =>
                      editor
                        .chain()
                        .focus()
                        .toggleHeading({
                          level: level as 1 | 2 | 3 | 4 | 5 | 6,
                        })
                        .run()
                    }
                    className="items-baseline gap-2.25"
                  >
                    <strong className="min-w-5.5 text-12">H{level}</strong>
                    <span className="text-10 text-muted">{headingLabel}</span>
                    {state.heading === level && (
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
        <div className="flex gap-0.5 border-l border-line pl-1">
          <EmojiButton
            lang={lang}
            className={cn(toolbarButtonClass, "pointer-coarse:size-7.75")}
            side="bottom"
            onEmojiSelect={(emoji) => typeText(editor, emoji)}
          />
        </div>
      </div>
      {toolbar.insert && (
        // The "+" stays at the bar's far end, outside the row: the groups
        // scroll and fade out before it.
        <div className="flex flex-none pr-2 pl-1.5">
          <DropdownMenu.Root>
            <Tooltip label={t.insert}>
              <DropdownMenu.Trigger
                ref={plus}
                className={toolbarButtonClass}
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
                    <span className="block px-2 pt-0.5 pb-1.25 text-[0.59375rem] font-[680] tracking-[0.08em] text-muted uppercase">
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
              // After an insert the text has focus again; otherwise back to
              // the button that asked.
              finalFocus={() => !answered.current}
            >
              {GAME_KINDS[pending.tool] ? (
                <GamePicker
                  lang={lang}
                  multiple={
                    pending.tool === "gamegrid" ||
                    pending.tool === "gamegridauto"
                  }
                  onCancel={() => setPending(null)}
                  onPick={(games: PickedGame[]) =>
                    answer(() =>
                      editor
                        .chain()
                        .focus()
                        .insertContent({
                          type: "gameEmbed",
                          attrs: {
                            kind: GAME_KINDS[pending.tool],
                            slugsRaw: slugsRawOf(games),
                          },
                        })
                        .run(),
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
                  withText={
                    pending.tool === "link" &&
                    editor.state.selection.empty &&
                    !editor.isActive("link")
                  }
                  editing={pending.tool === "link" && editor.isActive("link")}
                  initial={
                    pending.tool === "link"
                      ? { url: String(editor.getAttributes("link").href ?? "") }
                      : undefined
                  }
                  onCancel={() => setPending(null)}
                  onRemove={
                    pending.tool === "link" && editor.isActive("link")
                      ? () =>
                          answer(() =>
                            editor
                              .chain()
                              .focus()
                              .extendMarkRange("link")
                              .unsetLink()
                              .run(),
                          )
                      : undefined
                  }
                  onSubmit={(values) =>
                    answer(() => runForm(editor, pending.tool, values, dialect))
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

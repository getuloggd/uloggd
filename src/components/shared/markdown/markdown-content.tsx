"use client";

import Link from "next/link";
import { GameMetaLine } from "@/features/games/components/game-meta-line";
import {
  AlertTriangle,
  Bug,
  CircleCheck,
  CircleHelp,
  Flame,
  FlaskConical,
  Gamepad2,
  Info,
  Lightbulb,
  NotebookPen,
  OctagonAlert,
  Crown,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ComponentType,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import {
  QuickGameCard,
  type QuickGameCardState as LibraryCardState,
} from "@/features/library/components/quick-game-card";
import remarkBreaks from "remark-breaks";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { visit } from "unist-util-visit";
import { rehypeEmoji } from "@/shared/text/rehype-emoji";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { useStill } from "@/shared/hooks/use-still";
import { cssUrl } from "@/shared/utils/css-url";
import { cn } from "@/shared/utils/utils";
import {
  SpoilerGroupScope,
  SpoilerMark,
} from "@/components/shared/spoiler-mark";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import {
  coverSpoilers,
  rehypeSpoilerMarks,
  restoreCode,
  shieldCode,
} from "./spoiler-syntax";

// Ported from the legacy uloggd markdown editor: shortcut syntax becomes
// custom elements that survive sanitization and render as rich components.
const CONTENT_TRANSFORMS: Array<{
  pattern: RegExp;
  replace: string;
}> = [
  {
    pattern: /!game:mini\(([^)\n]+)\)/g,
    replace: '<game-card slug="$1" variant="mini"></game-card>',
  },
  {
    pattern: /!game:grid-auto\(([^)\n]+)\)/g,
    replace: '<game-grid slugs="$1" auto="true"></game-grid>',
  },
  {
    pattern: /!game:grid\(([^)\n]+)\)/g,
    replace: '<game-grid slugs="$1"></game-grid>',
  },
  {
    pattern: /!game\(([^)\n]+)\)/g,
    replace: '<game-card slug="$1"></game-card>',
  },
];

export type MarkdownContentVariant = "showcase" | "review";

function processContent(content: string, variant: MarkdownContentVariant) {
  // Code spans and fences are shielded from every transform.
  const { shielded, code } = shieldCode(content);
  let result = shielded;
  // Single newlines become <br> via remark-breaks; markdown would otherwise
  // swallow the blank lines beyond the first, so keep them as explicit spacers.
  // Lines holding only spaces count as blank, editors leave those behind
  // constantly and the author still meant them as vertical space.
  result = result.replace(/^[^\S\n]+$/gm, "");
  result = result.replace(
    /\n{3,}/g,
    (run) => `\n\n${"<br />\n\n".repeat(run.length - 2)}`,
  );
  if (variant === "showcase")
    for (const { pattern, replace } of CONTENT_TRANSFORMS)
      result = result.replace(pattern, replace);
  // `<spoilerimg ... />` is not a void element in HTML, so the parser took
  // the slash for nothing and everything after it became the picture's
  // children, which are never drawn: the rest of the text vanished.
  result = result.replace(
    /<spoilerimg\b([^>]*?)\s*\/>/gi,
    "<spoilerimg$1></spoilerimg>",
  );
  result = result.replace(/@(\w[\w.-]{0,38})/g, "<mention>$1</mention>");
  // Code inside a spoiler is covered with it; the rest goes back as it was.
  result = coverSpoilers(result, code);
  return restoreCode(result, code);
}

// remark-directive also reads `:name` inside a line as an inline (text)
// directive, and any letter or digit can start the name: "Final:Aerith
// morre", "às 10:30" or "mailto:ana" lost the word after the colon and the
// paragraph split around an empty block. Only the block forms (`:::info` and
// `::info`) mean anything here, so the inline construct is left out and such
// text stays exactly as typed.
function remarkBlockDirectives(this: { data(): object }) {
  const data = this.data() as {
    micromarkExtensions?: Array<{ text?: unknown }>;
  };
  const before = data.micromarkExtensions?.length ?? 0;
  remarkDirective.call(this);
  const extensions = data.micromarkExtensions ?? [];
  for (let index = before; index < extensions.length; index++) {
    const blocks = { ...extensions[index] };
    delete blocks.text;
    extensions[index] = blocks;
  }
}

function remarkAlert() {
  return (tree: import("unist").Node) => {
    visit(
      tree,
      (node: import("unist").Node & { name?: string; data?: unknown }) => {
        if (
          node.type === "containerDirective" ||
          node.type === "leafDirective"
        ) {
          const data = ((node.data as Record<string, unknown>) ??= {});
          data.hName = "alert-box";
          data.hProperties = { type: node.name };
        }
      },
    );
  };
}

const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "spoiler",
    "mention",
    "center",
    "desktop",
    "mobile",
    "dark",
    "light",
    "spoilerimg",
    "pt",
    "en",
    "es",
    "game-card",
    "game-grid",
    "alert-box",
    "details",
    "summary",
  ],
  attributes: {
    ...defaultSchema.attributes,
    img: ["src", "alt", "width", "height", "loading"],
    "alert-box": ["type"],
    "game-card": ["slug", "variant"],
    "game-grid": ["slugs", "auto"],
    spoilerimg: ["src", "alt", "width", "height"],
    mention: [],
    // The spoiler a covered line belongs to (`wrapSpoiler`).
    spoiler: ["group"],
    center: [],
    desktop: [],
    mobile: [],
    dark: [],
    light: [],
    pt: [],
    en: [],
    es: [],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: ["https"],
  },
};

const REVIEW_TAGS = new Set([
  "a",
  "blockquote",
  "br",
  "code",
  "del",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "img",
  "li",
  "mention",
  "ol",
  "p",
  "pre",
  "spoiler",
  "spoilerimg",
  "strong",
  "ul",
]);

// Reviews deliberately accept a much smaller language than profile showcases.
// The server stores plain Markdown; this render boundary permits only inert
// images alongside prose and strips game embeds, active media and layout
// directives even if someone hand-types them.
const reviewSanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []).filter((tag) => REVIEW_TAGS.has(tag)),
    "mention",
    "spoiler",
    "spoilerimg",
  ],
  attributes: {
    ...defaultSchema.attributes,
    img: ["src", "alt", "loading"],
    mention: [],
    spoiler: ["group"],
    spoilerimg: ["src", "alt"],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: ["https"],
  },
};

const remarkPlugins = [
  remarkGfm,
  remarkBreaks,
  remarkBlockDirectives,
  remarkAlert,
];
// Spoiler marks are built from their tags before the HTML is parsed: left to
// the parser, a mark whose tags Markdown put at different depths was closed
// early (`rehypeSpoilerMarks`).
const rehypePlugins = [
  rehypeSpoilerMarks,
  rehypeRaw,
  [rehypeSanitize, sanitizeSchema],
  rehypeEmoji,
] as never[];
const reviewRehypePlugins = [
  rehypeSpoilerMarks,
  rehypeRaw,
  [rehypeSanitize, reviewSanitizeSchema],
  rehypeEmoji,
] as never[];

/**
 * `<spoilerimg>`: the picture under the shared veil (blurred, a scrim, the
 * "Spoiler" pill) rather than a slab, revealed in place by a click, Enter or
 * Space, one way like the inline mark. Its frame is as wide as the picture,
 * so the veil covers the picture and not the line it sits on.
 */
function SpoilerImage({
  lang,
  src,
  alt,
  style,
}: {
  lang: UiLang;
  src?: string;
  alt: string;
  style?: { width?: string; height?: string };
}) {
  const [revealed, setRevealed] = useState(false);
  const reveal = () => setRevealed(true);
  // A width the author gave (`min(400px, 100%)`) sizes the frame, and the
  // picture fills it: on the picture, the percentage had nothing to resolve
  // against while the frame sized itself, so the frame took the file's own
  // width and the veil ran past the picture.
  const framed = Boolean(style?.width);
  return (
    <span
      style={framed ? style : undefined}
      role={revealed ? undefined : "button"}
      tabIndex={revealed ? -1 : 0}
      data-ui
      data-spoiler={revealed ? "revealed" : "hidden"}
      // The context menu leaves "Ver imagem" off a covered picture.
      data-spoilers={revealed ? undefined : "true"}
      aria-label={
        revealed
          ? undefined
          : tri(
              lang,
              "Revelar imagem com spoiler",
              "Reveal spoiler image",
              "Revelar imagen con spoiler",
            )
      }
      onClick={(event) => {
        if (revealed) return;
        event.preventDefault();
        reveal();
      }}
      onKeyDown={(event) => {
        if (revealed || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        reveal();
      }}
      className={cn(
        "relative inline-block w-fit max-w-full overflow-hidden rounded-9 align-top focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
        // Covered, it keeps room for its pill while the picture loads (it
        // is lazy) or if it never does.
        !revealed && "min-h-16 min-w-40 cursor-pointer bg-inset",
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        style={framed ? undefined : style}
        className={cn(
          "block transition-[filter,scale] duration-(--motion-enter)",
          framed && "w-full",
          !revealed && veiledPictureClass,
        )}
      />
      {!revealed && <SpoilerVeil lang={lang} />}
    </span>
  );
}

const alertVariants: Record<
  string,
  { icon: ComponentType<{ size?: number }>; tone: string }
> = {
  info: { icon: Info, tone: "info" },
  note: { icon: NotebookPen, tone: "info" },
  tip: { icon: Lightbulb, tone: "success" },
  success: { icon: CircleCheck, tone: "success" },
  important: { icon: Flame, tone: "warning" },
  warning: { icon: AlertTriangle, tone: "warning" },
  danger: { icon: OctagonAlert, tone: "danger" },
  bug: { icon: Bug, tone: "danger" },
  question: { icon: CircleHelp, tone: "info" },
  example: { icon: FlaskConical, tone: "neutral" },
  neutral: { icon: Info, tone: "neutral" },
};

type HastElement = {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastElement[];
};

/**
 * How deep a list sits in lists of its own kind, which picks its marker:
 * discs, then circles, then squares; numbers, then letters, then roman
 * numerals. Tailwind's base takes the markers off every list, and the
 * stylesheet never gave them back, so a list read as indented lines and a
 * list item covered by a spoiler as a bar floating in the text.
 */
const ListDepth = createContext({ ul: 0, ol: 0 });

const LIST_MARKERS = {
  ul: ["list-disc", "list-[circle]", "list-[square]"],
  ol: ["list-decimal", "list-[lower-alpha]", "list-[lower-roman]"],
} as const;

/**
 * A Markdown list: its marker for its depth, in the body text's dim step
 * even inside a muted quote, since a number is text and reads with the words
 * it numbers (chosen when muted was under 4.5:1 in onyx; both steps reach it
 * in every theme now); its items 4px apart and the markers in the 20px it is
 * indented by.
 */
function MarkdownList({
  kind,
  className,
  start,
  children,
}: {
  kind: "ul" | "ol";
  className?: string;
  start?: number;
  children?: ReactNode;
}) {
  const depth = useContext(ListDepth);
  const level = depth[kind];
  const classes = cn(
    className,
    "grid gap-1 pl-5 marker:text-dim",
    LIST_MARKERS[kind][level % LIST_MARKERS[kind].length],
  );
  return (
    <ListDepth.Provider value={{ ...depth, [kind]: level + 1 }}>
      {kind === "ol" ? (
        <ol start={start} className={classes}>
          {children}
        </ol>
      ) : (
        <ul className={classes}>{children}</ul>
      )}
    </ListDepth.Provider>
  );
}

/**
 * A task item's checkbox is its marker, so it has no bullet besides. Read
 * from the item itself: a review's schema drops the checkbox, and the item
 * is then a plain one, with its bullet.
 */
function isTaskItem(node?: HastElement) {
  const first = node?.children?.find((child) => child.type === "element");
  const box =
    first?.tagName === "p"
      ? first.children?.find((child) => child.type === "element")
      : first;
  return box?.tagName === "input";
}

// Tags that keep a paragraph a paragraph; anything else forces a block wrapper.
const INLINE_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "bdo",
  "br",
  "cite",
  "code",
  "del",
  "em",
  "i",
  "img",
  "ins",
  "kbd",
  "mark",
  "mention",
  "q",
  "s",
  "small",
  "span",
  "spoiler",
  "strong",
  "sub",
  "sup",
  "u",
]);

const YOUTUBE_URL =
  /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/;

function youtubeId(href?: string) {
  if (!href) return null;
  return href.trim().match(YOUTUBE_URL)?.[1] ?? null;
}

function YouTubeEmbed({ videoId }: { videoId: string }) {
  return (
    <span className="md-video">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${videoId}`}
        title="YouTube"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </span>
  );
}

type MdImageProps = {
  src?: string;
  alt?: string;
  width?: string | number;
  height?: string | number;
};

// The editor can emit <img width="400">; honour it without letting an image
// escape its container on narrow screens.
function sizeStyle({ width, height }: MdImageProps) {
  const style: { width?: string; height?: string } = {};
  if (width) {
    style.width = `min(${Number(width) || 0}px, 100%)`;
    style.height = "auto";
  } else if (height) {
    style.height = `${Number(height) || 0}px`;
    style.width = "auto";
  }
  return Object.keys(style).length ? style : undefined;
}

function slugLabel(slug: string) {
  return slug
    .trim()
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

type MarkdownGame = {
  id: number;
  name: string;
  slug: string;
  coverUrl: string;
  heroUrl: string | null;
  summary: string;
  releaseYear: number | null;
  genres: string[];
  platforms: string[];
  developers: string[];
  publishers: string[];
};

const EMPTY_GAMES: Map<string, MarkdownGame | null> = new Map();

// All game slugs in the document resolve through one batched request, like
// the legacy GamesBatchProvider.
const MarkdownGamesContext = createContext<{
  bySlug: Map<string, MarkdownGame | null>;
  ready: boolean;
  /** The viewer's own library state for these games, when signed in. */
  states: Map<number, LibraryCardState>;
  signedIn: boolean;
}>({ bySlug: new Map(), ready: true, states: new Map(), signedIn: false });

const GAME_SYNTAX = /!game(?::mini|:grid-auto|:grid)?\(([^)\n]+)\)/g;

function cleanSlug(raw: string) {
  return raw.trim().replace(/\+$/, "").toLowerCase();
}

function collectGameSlugs(content: string) {
  const slugs = new Set<string>();
  for (const match of content.matchAll(GAME_SYNTAX)) {
    for (const part of match[1].split(",")) {
      const slug = cleanSlug(part);
      if (/^[a-z0-9-]{1,80}$/.test(slug)) slugs.add(slug);
    }
  }
  return [...slugs].sort();
}

function useMarkdownGame(slug: string) {
  const { bySlug, ready, states, signedIn } = useContext(MarkdownGamesContext);
  const game = bySlug.get(slug) ?? null;
  return {
    game,
    ready,
    state: game ? (states.get(game.id) ?? null) : null,
    signedIn,
  };
}

function GameCardSkeleton({ variant }: { variant: "card" | "mini" | "tile" }) {
  return (
    <span className={`md-gc-skeleton md-gc-skeleton-${variant}`} aria-hidden />
  );
}

function GameCardError({ slug }: { slug: string }) {
  return (
    <span className="md-gc-error">
      <Gamepad2 size={14} aria-hidden />
      {slugLabel(slug)}
    </span>
  );
}

function MdGameCard({ slug, lang }: { slug: string; lang: UiLang }) {
  const { game, ready } = useMarkdownGame(slug);
  if (!ready) return <GameCardSkeleton variant="card" />;
  if (!game) return <GameCardError slug={slug} />;
  const backdrop = cssUrl(game.heroUrl);
  return (
    <span className="md-gc">
      {backdrop && (
        <span
          className="md-gc-backdrop"
          style={{ backgroundImage: backdrop }}
          aria-hidden
        />
      )}
      <Link className="md-gc-cover" href={`/${lang}/game/${game.slug}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={game.coverUrl} alt="" loading="lazy" />
      </Link>
      <span className="md-gc-copy">
        <span className="md-gc-title">
          <Link href={`/${lang}/game/${game.slug}`}>{game.name}</Link>
        </span>
        {/* The year and who made it, said the way every other card here says
            it, with the studio leading to its page. This card used to put the
            studio first and separate with a bullet, the mini card used a
            bullet the other way round, and the tile said only the year: three
            spellings of one line. */}
        <small>
          <GameMetaLine game={game} lang={lang} />
        </small>
        {game.summary && <span className="md-gc-summary">{game.summary}</span>}
        {game.platforms.length > 0 && (
          <small className="md-gc-platforms">
            {game.platforms.slice(0, 4).join(" · ")}
          </small>
        )}
      </span>
    </span>
  );
}

function MdGameMini({ slug, lang }: { slug: string; lang: UiLang }) {
  const { game, ready } = useMarkdownGame(slug);
  if (!ready) return <GameCardSkeleton variant="mini" />;
  if (!game) return <GameCardError slug={slug} />;
  return (
    <span className="md-gc-mini">
      {/* The anchor lays out as nothing and still covers the cover and the
          name, so the studio's own link in the line below is beside it rather
          than inside it: a link within a link is neither. */}
      <Link className="md-gc-open" href={`/${lang}/game/${game.slug}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={game.coverUrl} alt="" loading="lazy" />
        <strong>{game.name}</strong>
      </Link>
      <small>
        <GameMetaLine game={game} lang={lang} />
      </small>
    </span>
  );
}

function MdGameTile({
  slug,
  favorite,
  lang,
}: {
  slug: string;
  favorite: boolean;
  lang: UiLang;
}) {
  const { game, ready, state, signedIn } = useMarkdownGame(slug);
  if (!ready) return <GameCardSkeleton variant="tile" />;
  // An unknown slug keeps its place instead of vanishing, so a typo is
  // visible in the grid rather than silently shortening it.
  if (!game)
    return (
      <span className="md-gc-tile md-gc-tile-missing">
        <span className="md-gc-tile-cover">
          <Gamepad2 size={18} aria-hidden />
        </span>
        <strong>{slugLabel(slug)}</strong>
      </span>
    );
  // The library card, the same as every other shelf of games on the site,
  // quick actions included for a signed-in viewer. A favourite keeps its
  // band across the foot of the cover.
  return (
    <div className="md-gc-quick" data-favorite={favorite || undefined}>
      <QuickGameCard
        game={game}
        initial={state}
        lang={lang}
        enabled={signedIn}
        coverMark={
          favorite ? (
            <b className="md-gc-favorite">
              <Crown size={11} aria-hidden />
              {tri(lang, "Favorito", "Favourite", "Favorito")}
            </b>
          ) : null
        }
      />
    </div>
  );
}

function MdGameRow({
  slugs,
  auto,
  lang,
}: {
  slugs: string;
  auto: boolean;
  lang: UiLang;
}) {
  const items = slugs
    .split(",")
    .map((raw) => ({
      slug: cleanSlug(raw),
      favorite: raw.trim().endsWith("+"),
    }))
    .filter((item) => /^[a-z0-9-]{1,80}$/.test(item.slug))
    .slice(0, 24);
  if (!items.length) return null;
  if (!auto) {
    return (
      <div className="md-gc-row">
        {items.map((item, index) => (
          <MdGameTile
            key={`${item.slug}-${index}`}
            slug={item.slug}
            favorite={item.favorite}
            lang={lang}
          />
        ))}
      </div>
    );
  }
  // The carousel loops a duplicated track, like the legacy grid-auto; the
  // duplicate is aria-hidden so content is only announced once.
  const looped: typeof items = [];
  while (looped.length < Math.max(8, items.length)) looped.push(...items);
  return <MdGameCarousel items={looped} lang={lang} />;
}

function MdGameCarousel({
  items,
  lang,
}: {
  items: Array<{ slug: string; favorite: boolean }>;
  lang: UiLang;
}) {
  const viewport = useRef<HTMLSpanElement>(null);
  const drag = useRef({ pointerId: -1, x: 0, scrollLeft: 0, moved: false });
  const paused = useRef(false);
  // Whether the pointer is still on the strip, which is what a finished drag
  // asks: letting go with the cursor where it is used to start it moving
  // again, sliding the cover out from under the click about to be made.
  const hovering = useRef(false);

  function normalizeLoop(node: HTMLSpanElement) {
    const loopWidth = node.scrollWidth / 3;
    if (loopWidth <= 0) return;
    while (node.scrollLeft >= loopWidth * 2) node.scrollLeft -= loopWidth;
    while (node.scrollLeft < loopWidth * 0.25) node.scrollLeft += loopWidth;
  }

  // Motion only where it is wanted, as on every auto shelf: a reader who asked
  // for less, in either place, gets a strip that holds still and still drags.
  const still = useStill();

  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const placeInMiddleCopy = () => {
      const loopWidth = node.scrollWidth / 3;
      if (loopWidth > 0 && node.scrollLeft === 0) node.scrollLeft = loopWidth;
    };
    placeInMiddleCopy();
    const resizeObserver = new ResizeObserver(placeInMiddleCopy);
    resizeObserver.observe(node);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    const node = viewport.current;
    // `useStill` learns of the site's own switch in an effect of its own, a
    // render after this one first runs, so the attribute it watches is read
    // here as well: with the switch on, not one frame of drift is requested.
    // Turning the switch on later stops the strip where it is.
    if (
      !node ||
      still ||
      document.documentElement.dataset.reduceMotion === "true"
    )
      return;
    let frame = 0;
    let previous = performance.now();
    // The position is kept as a float. The drift is well under a pixel a
    // frame, and scrollLeft rounds every write down to a whole pixel, so
    // adding to it directly never moved the strip at all.
    let position = node.scrollLeft;
    const tick = (now: number) => {
      const elapsed = Math.min(now - previous, 40);
      previous = now;
      if (paused.current) {
        // A hand or the pointer has it: carry on from wherever it is left.
        normalizeLoop(node);
        position = node.scrollLeft;
      } else {
        const loopWidth = node.scrollWidth / 3;
        position += elapsed * 0.04;
        if (loopWidth > 0) {
          while (position >= loopWidth * 2) position -= loopWidth;
          while (position < loopWidth * 0.25) position += loopWidth;
        }
        node.scrollLeft = position;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [still]);

  function onPointerDown(event: ReactPointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const node = viewport.current;
    if (!node) return;
    paused.current = true;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      scrollLeft: node.scrollLeft,
      moved: false,
    };
    // Deliberately no pointer capture here. Capturing on the way down sends
    // the click that follows to this element instead of to the cover it
    // landed on, so every tile in an auto-scrolling grid could be dragged and
    // none of them could be opened. It is taken below, once the pointer has
    // actually moved, which is the only case that needs it.
  }

  function onPointerMove(event: ReactPointerEvent<HTMLSpanElement>) {
    const node = viewport.current;
    if (!node || drag.current.pointerId !== event.pointerId) return;
    const distance = event.clientX - drag.current.x;
    if (Math.abs(distance) > 4 && !drag.current.moved) {
      drag.current.moved = true;
      // Now it is a drag, so the pointer belongs to the track: leaving the
      // strip mid-drag should keep scrolling rather than drop it.
      node.setPointerCapture(event.pointerId);
    }
    if (drag.current.moved) {
      event.preventDefault();
      node.scrollLeft = drag.current.scrollLeft - distance;
      normalizeLoop(node);
    }
  }

  function finishDrag(event: ReactPointerEvent<HTMLSpanElement>) {
    if (drag.current.pointerId !== event.pointerId) return;
    drag.current.pointerId = -1;
    const node = viewport.current;
    if (node) {
      if (node.hasPointerCapture(event.pointerId))
        node.releasePointerCapture(event.pointerId);
      normalizeLoop(node);
    }
    paused.current = hovering.current;
  }

  function preventDraggedClick(event: ReactMouseEvent<HTMLSpanElement>) {
    if (!drag.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    drag.current.moved = false;
  }

  return (
    <span
      className="md-gc-carousel"
      onPointerEnter={() => {
        hovering.current = true;
        paused.current = true;
      }}
      onPointerLeave={(event) => {
        hovering.current = false;
        if (drag.current.pointerId < 0) paused.current = false;
        else finishDrag(event);
      }}
    >
      <span
        ref={viewport}
        className="md-gc-carousel-track"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClickCapture={preventDraggedClick}
      >
        {["a", "b", "c"].map((copy) => (
          <span
            className="md-gc-row md-gc-row-loop"
            aria-hidden={copy !== "b" || undefined}
            key={copy}
          >
            {items.map((item, index) => (
              <MdGameTile
                key={`${copy}-${item.slug}-${index}`}
                slug={item.slug}
                favorite={item.favorite}
                lang={lang}
              />
            ))}
          </span>
        ))}
      </span>
    </span>
  );
}

export function MarkdownContent({
  content,
  lang,
  coverOwnerId,
  variant = "showcase",
}: {
  content: string;
  lang: UiLang;
  coverOwnerId?: string;
  variant?: MarkdownContentVariant;
}) {
  const processed = useMemo(
    () => processContent(content, variant),
    [content, variant],
  );
  const slugs = useMemo(
    () => (variant === "showcase" ? collectGameSlugs(content) : []),
    [content, variant],
  );
  const slugKey = slugs.join(",");
  const requestKey = `${coverOwnerId ?? "viewer"}:${slugKey}`;
  // Keyed by the slug list so a content change resets to loading without an
  // extra render pass.
  const [resolved, setResolved] = useState<{
    key: string;
    bySlug: Map<string, MarkdownGame | null>;
  }>({ key: "", bySlug: EMPTY_GAMES });
  const [viewer, setViewer] = useState<{
    key: string;
    states: Map<number, LibraryCardState>;
    signedIn: boolean;
  }>({ key: "", states: new Map(), signedIn: false });
  const gameIds =
    resolved.key === requestKey
      ? [...resolved.bySlug.values()]
          .filter((game): game is MarkdownGame => Boolean(game))
          .map((game) => game.id)
          .sort((a, b) => a - b)
          .join(",")
      : "";
  useEffect(() => {
    if (!gameIds || variant !== "showcase") return;
    const controller = new AbortController();
    // The viewer's own state for these games, for the cards' quick actions;
    // signed out (401) the cards show without them.
    fetch(`/api/v1/library/cards?ids=${gameIds}`, {
      signal: controller.signal,
      credentials: "same-origin",
    })
      .then(async (response) => {
        if (!response.ok) {
          setViewer({ key: gameIds, states: new Map(), signedIn: false });
          return;
        }
        const body = (await response.json()) as {
          data?: Array<LibraryCardState & { igdb_id: number }>;
        };
        setViewer({
          key: gameIds,
          states: new Map((body.data ?? []).map((row) => [row.igdb_id, row])),
          signedIn: true,
        });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [gameIds, variant]);
  const games = useMemo(() => {
    const own =
      viewer.key === gameIds
        ? { states: viewer.states, signedIn: viewer.signedIn }
        : { states: new Map<number, LibraryCardState>(), signedIn: false };
    if (!slugKey) return { bySlug: EMPTY_GAMES, ready: true, ...own };
    if (resolved.key === requestKey)
      return { bySlug: resolved.bySlug, ready: true, ...own };
    return { bySlug: EMPTY_GAMES, ready: false, ...own };
  }, [gameIds, requestKey, resolved, slugKey, viewer]);

  useEffect(() => {
    if (!slugKey) return;
    let active = true;
    const params = new URLSearchParams({ slugs: slugKey });
    if (coverOwnerId) params.set("coverOwner", coverOwnerId);
    fetch(`/api/igdb/games?${params.toString()}`)
      .then((response) => (response.ok ? response.json() : { results: [] }))
      .then((payload: { results?: MarkdownGame[] }) => {
        if (!active) return;
        const bySlug = new Map<string, MarkdownGame | null>(
          slugKey.split(",").map((slug) => [slug, null]),
        );
        for (const game of payload.results ?? []) bySlug.set(game.slug, game);
        setResolved({ key: requestKey, bySlug });
      })
      .catch(() => {
        if (active) setResolved({ key: requestKey, bySlug: EMPTY_GAMES });
      });
    return () => {
      active = false;
    };
  }, [coverOwnerId, requestKey, slugKey]);

  const components = useMemo(() => {
    const custom = {
      // A paragraph holding block-level content (game cards, embeds) becomes a
      // div so the layout is not constrained by inline flow.
      p: ({ children, node }: { children?: ReactNode; node?: HastElement }) => {
        const only = node?.children?.length === 1 ? node.children[0] : null;
        const href =
          only?.type === "element" && only.tagName === "a"
            ? String(only.properties?.href ?? "")
            : only?.type === "text"
              ? only.value
              : "";
        const videoId = variant === "showcase" ? youtubeId(href) : null;
        if (videoId) return <YouTubeEmbed videoId={videoId} />;
        const hasBlock = node?.children?.some(
          (child) =>
            child.type === "element" && !INLINE_TAGS.has(child.tagName ?? ""),
        );
        return hasBlock ? <div>{children}</div> : <p>{children}</p>;
      },
      a: ({ href, children }: { href?: string; children?: ReactNode }) => {
        const videoId = variant === "showcase" ? youtubeId(href) : null;
        if (videoId) return <YouTubeEmbed videoId={videoId} />;
        return (
          <a href={href} target="_blank" rel="noreferrer noopener nofollow">
            {children}
          </a>
        );
      },
      emoji: (props: { src?: string; alt?: string }) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="twemoji"
          src={props.src}
          alt={props.alt ?? ""}
          draggable={false}
          loading="lazy"
          decoding="async"
        />
      ),
      img: (props: MdImageProps) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={props.src}
          alt={props.alt ?? ""}
          loading="lazy"
          style={sizeStyle(props)}
        />
      ),
      ul: ({
        className,
        children,
      }: {
        className?: string;
        children?: ReactNode;
      }) => (
        <MarkdownList kind="ul" className={className}>
          {children}
        </MarkdownList>
      ),
      ol: ({
        className,
        start,
        children,
      }: {
        className?: string;
        start?: number;
        children?: ReactNode;
      }) => (
        <MarkdownList kind="ol" className={className} start={start}>
          {children}
        </MarkdownList>
      ),
      li: ({
        node,
        className,
        id,
        children,
      }: {
        node?: HastElement;
        className?: string;
        id?: string;
        children?: ReactNode;
      }) => (
        <li
          id={id}
          className={
            cn(className, isTaskItem(node) && "list-none") || undefined
          }
        >
          {children}
        </li>
      ),
      table: ({ children }: { children?: ReactNode }) => (
        <div className="md-table-wrap">
          <table>{children}</table>
        </div>
      ),
      details: ({ children }: { children?: ReactNode }) => (
        <details className="md-details">{children}</details>
      ),
      summary: ({ children }: { children?: ReactNode }) => (
        <summary className="md-summary">{children}</summary>
      ),
      mention: ({ children }: { children?: ReactNode }) => {
        const username = String(children ?? "").trim();
        if (!username) return null;
        return (
          <Link className="md-mention" href={`/${lang}/u/${username}`}>
            @{username}
          </Link>
        );
      },
      spoiler: ({
        children,
        group,
      }: {
        children?: ReactNode;
        group?: string;
      }) => (
        <SpoilerMark lang={lang} group={group}>
          {children}
        </SpoilerMark>
      ),
      center: ({ children }: { children?: ReactNode }) => (
        <div className="md-center">{children}</div>
      ),
      desktop: ({ children }: { children?: ReactNode }) => (
        <div className="md-desktop-only">{children}</div>
      ),
      mobile: ({ children }: { children?: ReactNode }) => (
        <div className="md-mobile-only">{children}</div>
      ),
      // Theme blocks are resolved in CSS, not here: the theme lives on the
      // client and this renders on the server, so picking one at render time
      // would bake whichever theme the server guessed into the HTML.
      dark: ({ children }: { children?: ReactNode }) => (
        <div className="md-dark-only">{children}</div>
      ),
      light: ({ children }: { children?: ReactNode }) => (
        <div className="md-light-only">{children}</div>
      ),
      // Language blocks render only for the reader's current locale, so one
      // drawer can carry both versions of the text.
      pt: ({ children }: { children?: ReactNode }) =>
        lang === "pt-BR" ? <span className="md-lang">{children}</span> : null,
      en: ({ children }: { children?: ReactNode }) =>
        lang === "en" ? <span className="md-lang">{children}</span> : null,
      es: ({ children }: { children?: ReactNode }) =>
        lang === "es" ? <span className="md-lang">{children}</span> : null,
      spoilerimg: (props: MdImageProps) => (
        <SpoilerImage
          lang={lang}
          src={props.src}
          alt={props.alt ?? ""}
          style={sizeStyle(props)}
        />
      ),
      "game-card": ({ slug, variant }: { slug?: string; variant?: string }) => {
        const safe = cleanSlug(String(slug ?? ""));
        if (!/^[a-z0-9-]{1,80}$/.test(safe)) return null;
        return variant === "mini" ? (
          <MdGameMini slug={safe} lang={lang} />
        ) : (
          <MdGameCard slug={safe} lang={lang} />
        );
      },
      "game-grid": ({ slugs, auto }: { slugs?: string; auto?: string }) => (
        <MdGameRow
          slugs={String(slugs ?? "")}
          auto={auto === "true"}
          lang={lang}
        />
      ),
      "alert-box": ({
        type,
        children,
      }: {
        type?: string;
        children?: ReactNode;
      }) => {
        const variant = alertVariants[type ?? ""] ?? alertVariants.neutral;
        const Icon = variant.icon;
        return (
          <div className="md-alert" data-tone={variant.tone}>
            <span aria-hidden>
              <Icon size={15} />
            </span>
            <div>{children}</div>
          </div>
        );
      },
    };
    return custom as unknown as Components;
  }, [lang, variant]);

  if (!processed.trim()) return null;
  return (
    <MarkdownGamesContext.Provider value={games}>
      <SpoilerGroupScope>
        <div className="markdown-body" data-variant={variant}>
          <ReactMarkdown
            remarkPlugins={remarkPlugins}
            rehypePlugins={
              variant === "review" ? reviewRehypePlugins : rehypePlugins
            }
            components={components}
          >
            {processed}
          </ReactMarkdown>
        </div>
      </SpoilerGroupScope>
    </MarkdownGamesContext.Provider>
  );
}

import type { CSSProperties, ReactElement, ReactNode } from "react";
import { avatarInitial } from "@/features/profile/avatar";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The share cards' one frame: what every picture a link previewer shows for
 * a uloggd address is drawn from.
 *
 * Every kind of card is the same spread: the wordmark at the top left, then,
 * at the foot of the text column, the subject's title in Inter 800, its
 * secondary lines, and the kind's facts under a hairline; the subject's art
 * stands on the right, edge to edge. A card with no picture at all is the
 * same frame without the art, its text widened. The cards used to be one
 * template with a picture squared at 224 points and two more frames copied
 * from it by hand; a game, a list and a wallet read alike at chat size and
 * the tier list and the year drifted from both. Every card is built from the
 * pieces here, and nothing else draws a header.
 *
 * No card names its own kind. Each title stood under the kind in small
 * tracked accent capitals ("Perfil", "Jogo · 2018", "Premiação · 2026"),
 * which a friend of the owner read as filler (2026-10-26): the art, the
 * title and the facts already say what a card is. What such a line carried
 * beyond the kind, a year or a day, is said on the line its card already has
 * (a game's credits, a session's time, an edition's facts).
 *
 * Dark only: a preview is one picture, shown in whatever theme the chat it
 * lands in has, so it cannot follow the reader's. The colours are the dark
 * theme's tokens (src/styles/tokens.css), named, and no other: no glow, no
 * gradient.
 *
 * Text is held by its box, never by counting characters: a title or a body
 * is clamped to its lines with an ellipsis (`lines`), so a 60 character name,
 * a 120 character title or a 300 character bio cannot push the facts off the
 * card.
 *
 * Deliberately built from data the page already loaded rather than from a
 * fresh query per image. Nothing private reaches a card: each route resolves
 * its subject with the rules it already applies and passes only what a
 * signed-out visitor would see; an unresolvable subject draws the plain card
 * (`plainCard`) instead of the reason it could not be resolved.
 *
 * This module only draws. A route hands its drawing to `shareImage`
 * (share-image.ts), which serves the finished JPEG from Redis or renders it
 * once (og-render.ts).
 */
export const OG_SIZE = { width: 1200, height: 630 };
/** JPEG, drawn opaque; converted from the renderer's PNG in og-render.ts. */
export const OG_CONTENT_TYPE = "image/jpeg";

/** The dark theme's tokens, by the names tokens.css gives them. */
export const OG_COLOR = {
  /** --console-black */
  black: "#0b0a0d",
  /** --console-canvas: the card's ground. */
  canvas: "#0f0e11",
  /** --console-panel: the art's plate when it has no backdrop. */
  panel: "#17151b",
  /** --console-raised: a missing cover, a board's rows. */
  raised: "#1c1a20",
  /** --screen-white */
  fg: "#f4f2f6",
  /** --screen-dim */
  dim: "#aaa5af",
  /** --screen-muted */
  muted: "#8f8a94",
  /** --brand-blurple: a person without a picture. */
  blurple: "#5865f2",
  /** --tonal-brand-text */
  tonal: "#cfd2ff",
  /** --achievement-gold: an earned star. */
  gold: "#d3b55b",
  /** --logo-plate: what a company's logo stands on. */
  plate: "#ffffff",
  /** --logo-plate-dark: what a light logo cut out of its ground stands on. */
  plateDark: "#1c1a20",
  /** --shell-line-strong */
  line: "rgba(255,255,255,0.11)",
  /** --console-black over a backdrop, so the art in front of it reads. */
  veil: "rgba(11,10,13,0.5)",
  /** --shadow-modal */
  shadow: "rgba(0,0,0,0.52)",
} as const;

/** The measures every card shares, in the card's points (1200x630). */
export const OG_MEASURE = {
  width: 1200,
  height: 630,
  /** Left margin of the text column. */
  padX: 64,
  /** Top and bottom margins. */
  padY: 52,
  /** Between the text column and the art. */
  gutter: 52,
  /** The art's margin inside its plate. */
  inset: 44,
} as const;

/**
 * The verified mark, the same file the site draws (`public/verified-badge.svg`,
 * a unit test holds the two together). Drawn wherever a verified person is,
 * on every card: the mark is the one thing about a name that cannot be
 * self-declared, and a share card is where it is most likely to be taken at
 * face value.
 */
export const VERIFIED_MARK =
  "data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PSIwIDAgNTEyIDUxMiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KICA8Y2lyY2xlIGN4PSIyNTYiIGN5PSIyNTYiIHI9IjI0MCIgZmlsbD0iIzJkOTZmZiIgLz4KICA8cGF0aCBkPSJNMTU1IDI1MSAyNDAgMzE4IDM1MyAxODciIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSI1MiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiAvPgo8L3N2Zz4K";

/**
 * The uloggd mark at 64px, as a data URI, inlined rather than fetched: this
 * renders on every unfurl, and a request for our own icon is a request that
 * can fail and leave the card unbranded.
 */
export const BRAND_MARK =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAB41BMVEUXFxkYGBoZGRsbGx0aGhwUFBYMDA4GBggPDxITExULCw0HBwkhISNJSUt0dHY9PT4PDxENDQ8QEBIpKStTU1SFhYa6urrn5+f////y8vMzMzURERNLS0yUlJTFxcXv7+/9/f339/diYmMJCQtgYGL8/Pz6+vr7+/v+/v77+/xfX2AICAq0tLRfX2EKCgyzs7S0tLVgYGEWFhgLCw4GBgkODhC1tbYmJihPT1GBgYLc3NzT09NOTk9ZWVuNjY7CwsLr6+vX19cVFRe1tbW8vLzj4+MgICIcHB5HR0jh4eEeHiAdHR9MTE3i4uJLS022trYfHyBXV1iwsLBMTE7x8fFtbW81NTYKCg38/P2urq48PD6UlJXu7u4lJSfy8vJkZGVSUlPd3d7s7OxSUlSAgIHq6uomJidKSkwfHyHj4+T19fUoKCoCAgSrq6zh4eJVVVehoaIsLC7T09SLi4xTU1Xd3d2+vr/b29taWltUVFXBwcFUVFaGhod3d3j4+Pj5+fk0NDUSEhTAwMFVVVaQkJHS0tLe3t74+PnHx8cQEBPAwMDw8PBXV1nGxsdYWFo/P0H6+vuTk5RhYWPGxsb09PTp6emioqIwMDFhYWKOjo+ysrPLy8zMzMzDwsOqqqtWVlgjIyWE8k4iAAACZElEQVRYw+2W13fTMBTGI1tNcVxoEihcKEMl2BINDTTUYVNIaUspKavsvcNeZY8S9l5l7z8VyT3OiVPOiSzeOP5e/PT9fL97ryVHIqFC/e9Cmq6pm7Gu1UXrx6kR+JuNmBltGD+hMa5C0BL1yYmTmiZPAZg6rTk4AcWnz5g5C7hIC8xO4aB+HJsjzJZNCZsLrQqA9DxosQgTotCmAMjMB8rY3wBIErCgAtDuAfhccRbJdNQPcCsQS2Es7IjphiNRBM7kqipA2YzpLFq8JLd02XKndg1jAMjQVqzsXCVGA6vzMhV0+QB6JLLGXQqbUujuydcM4a+gLdWbWAtULAVjBPrWyQC6fID+6HoY3QoOKEgBclWAgaCADb4e+AEbVSL8E6BVJUKuKkLgJpYrIDZsyvQGj+BVYANsRhEc3aIG4K8f3LpNAIJG2O6OcQfAzl279+w1cPAIAkBg3/4DB+GQACg1kcDhIwDs6LE8do5XAIqSPSBwYgCAwslTTvF0e3kqcoDUGQE4e85mzILz+cSFi2B5gG4JgG5eEoDCkAXCcvnKoOfnvKv8XKwd4ZoLuC4A3ANlP1/MGxJHGsr39/H0hZsugFmUeH6+Wbc69JoAnuE23PEqqBSB4btJmYMdle4BFO6PAQzDg7TUPaWVGh7Co6EqAHkMT7K1Wzjax6fFZ89f0Ir0/Mtg8LKnJHvX45Lx6jXhm0SpZVmUvuHDIG+z0n6eAkXj70beQ1kfPjaa2UD/GhjFnE+fv3wd+fb9x8+mX7/TcV0ufwVCa06ZmaRhOPxRh1V+lsSVjhDSxEPBHipUqED6Aw80q0lGVqLtAAAAAElFTkSuQmCC";

const W = OG_MEASURE.width;
const H = OG_MEASURE.height;

/**
 * What a route hands to `shareImage`: the element to draw, and whether it is
 * the plain card drawn because the subject could not be read (missing,
 * private, deleted). A plain card is kept for a minute, not for its kind's
 * hours, so a subject that becomes readable shows its own card soon after.
 */
export type ShareDrawing = { element: ReactElement; plain?: boolean };

// ---------------------------------------------------------------------------
// Type.

const box = (style: CSSProperties, ...children: ReactNode[]) => (
  <div style={{ display: "flex", ...style }}>{children}</div>
);

/** The lockup as the brand page draws it: the mark, then the name at -0.055em. */
export function Brand({ size = 30 }: { size?: number }) {
  const mark = Math.round(size * 1.34);
  return box(
    { alignItems: "center", gap: Math.round(size * 0.4), flexShrink: 0 },
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key="mark"
      src={BRAND_MARK}
      alt=""
      width={mark}
      height={mark}
      style={{ width: mark, height: mark, borderRadius: mark * 0.22 }}
    />,
    <span
      key="name"
      style={{
        fontSize: size,
        fontWeight: 800,
        letterSpacing: -0.055 * size,
        color: OG_COLOR.fg,
        lineHeight: 1,
      }}
    >
      uloggd
    </span>,
  );
}

/**
 * Text clamped to `lines`: one line ellipsised, several clamped. A word
 * wider than the column ("metroidvanias" beside a list's wall) breaks where
 * it meets the edge, as a browser's `overflow-wrap` does, instead of running
 * under the art and losing its end with no ellipsis.
 */
function clamped(lines: number): CSSProperties {
  return lines === 1
    ? { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }
    : { overflow: "hidden", lineClamp: lines, wordBreak: "break-word" };
}

/** The headline: Inter 800 at -0.04em, clamped by lines, never by characters. */
export function Title({
  text,
  size,
  lines = 2,
  style,
}: {
  text: string;
  size: number;
  lines?: number;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        display: "block",
        fontSize: size,
        fontWeight: 800,
        letterSpacing: -0.04 * size,
        lineHeight: 1.06,
        color: OG_COLOR.fg,
        ...clamped(lines),
        ...style,
      }}
    >
      {text}
    </div>
  );
}

/** Running text in the dim colour, clamped by lines. */
export function Body({
  text,
  lines,
  size = 27,
  style,
}: {
  text: string;
  lines: number;
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        display: "block",
        fontSize: size,
        lineHeight: 1.4,
        color: OG_COLOR.dim,
        letterSpacing: -0.01 * size,
        ...clamped(lines),
        ...style,
      }}
    >
      {text}
    </div>
  );
}

/**
 * A figure's caption or a quiet fact, in the muted grey and written as the
 * site writes it ("Jogos", "Nota da comunidade · 1 avaliação"). These were
 * the last small tracked capitals on the cards after the kind's line went,
 * and the site's own counters are not set in capitals (2026-10-26). At 22
 * points a lower-case letter is about as tall as the old 16 point capital,
 * so a caption reads as well at chat size, in about the same width.
 */
export function Label({
  text,
  style,
}: {
  text: string;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        display: "block",
        fontSize: 22,
        fontWeight: 600,
        letterSpacing: -0.2,
        color: OG_COLOR.muted,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        ...style,
      }}
    >
      {text}
    </div>
  );
}

// ---------------------------------------------------------------------------
// People, figures, ratings.

/** Who a card is about or by: the fields every person row carries. */
export type OgPerson = {
  username: string;
  display_name?: string | null;
  verified?: boolean | null;
};

export function personName(person: OgPerson) {
  return person.display_name?.trim() || person.username;
}

/**
 * A person's picture: their avatar, round, or the site's letter for them
 * (`avatarInitial`, the username's first) on a blurple disc.
 */
export function Avatar({
  src,
  person,
  size,
  ring,
}: {
  src: string | null;
  person: OgPerson;
  size: number;
  /** A ring of the card's ground, for an avatar standing on a picture. */
  ring?: number;
}) {
  const border = ring ? { border: `${ring}px solid ${OG_COLOR.canvas}` } : {};
  if (src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        style={{
          width: size,
          height: size,
          borderRadius: 999,
          objectFit: "cover",
          flexShrink: 0,
          ...border,
        }}
      />
    );
  return box(
    {
      width: size,
      height: size,
      borderRadius: 999,
      background: OG_COLOR.blurple,
      alignItems: "center",
      justifyContent: "center",
      fontSize: Math.round(size * 0.44),
      fontWeight: 800,
      color: OG_COLOR.fg,
      flexShrink: 0,
      ...border,
    },
    avatarInitial(person),
  );
}

/** The verified mark at a size, or nothing for a person without it. */
function Verified({ person, size }: { person: OgPerson; size: number }) {
  if (!person.verified) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={VERIFIED_MARK}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size, flexShrink: 0 }}
    />
  );
}

/**
 * A person as every card draws one: round avatar, name, then the verified
 * mark, and a quiet detail after (a date). The name gives way to the rest.
 */
export function Byline({
  person,
  avatar,
  detail,
  size = 44,
}: {
  person: OgPerson;
  avatar: string | null;
  detail?: string | null;
  size?: number;
}) {
  return box(
    {
      alignItems: "center",
      gap: 14,
      minWidth: 0,
      maxWidth: "100%",
      flexShrink: 1,
      overflow: "hidden",
    },
    <Avatar key="avatar" src={avatar} person={person} size={size} />,
    box(
      {
        alignItems: "center",
        gap: 9,
        minWidth: 0,
        flexShrink: 1,
        overflow: "hidden",
      },
      <span
        key="name"
        style={{
          fontSize: 25,
          fontWeight: 600,
          letterSpacing: -0.4,
          color: OG_COLOR.fg,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          minWidth: 0,
          flexShrink: 1,
        }}
      >
        {personName(person)}
      </span>,
      <Verified key="mark" person={person} size={22} />,
    ),
    detail ? (
      <span
        key="detail"
        style={{
          fontSize: 22,
          color: OG_COLOR.muted,
          whiteSpace: "nowrap",
          letterSpacing: -0.2,
          flexShrink: 0,
        }}
      >
        {detail}
      </span>
    ) : null,
  );
}

/**
 * A person as the title of their own card (a workspace, a wallet, their
 * numbers): the avatar, the name at title size with the mark after it, the
 * handle under it. The handle and the mark follow the name's size, so a
 * small one (the year card's) still reads name first, then handle; the mark
 * has a floor, or at that size it reads as a dot.
 */
export function PersonTitle({
  person,
  avatar,
  size = 60,
}: {
  person: OgPerson;
  avatar: string | null;
  size?: number;
}) {
  const picture = Math.round(size * 1.5);
  const handle = Math.max(20, Math.round(size * 0.46));
  const mark = Math.max(20, Math.round(size * 0.5));
  return box(
    { alignItems: "center", gap: 22, minWidth: 0 },
    <Avatar key="avatar" src={avatar} person={person} size={picture} />,
    box(
      { flexDirection: "column", gap: 8, minWidth: 0, flexShrink: 1 },
      box(
        { alignItems: "center", gap: 14, minWidth: 0 },
        <Title
          key="name"
          text={personName(person)}
          size={size}
          lines={1}
          style={{ flexShrink: 1, minWidth: 0 }}
        />,
        <Verified key="mark" person={person} size={mark} />,
      ),
      <Body
        key="handle"
        text={`@${person.username}`}
        lines={1}
        size={handle}
        style={{ color: OG_COLOR.muted }}
      />,
    ),
  );
}

/** One fact as a figure over its label. */
export type OgFigure = { value: string; label: string };

/**
 * Figures in a row, each over its label, divided by hairlines. A figure that
 * is zero is never passed in: "0 sessions" says nothing a card should.
 */
export function Figures({ items }: { items: OgFigure[] }) {
  return box(
    { alignItems: "stretch", minWidth: 0 },
    ...items.map((item, index) =>
      box(
        {
          flexDirection: "column",
          gap: 12,
          paddingLeft: index === 0 ? 0 : 28,
          paddingRight: 28,
          borderLeft: index === 0 ? "none" : `1px solid ${OG_COLOR.line}`,
          flexShrink: 0,
        },
        <span
          key="value"
          style={{
            fontSize: 46,
            fontWeight: 800,
            letterSpacing: -1.7,
            color: OG_COLOR.fg,
            lineHeight: 1,
          }}
        >
          {item.value}
        </span>,
        <Label key="label" text={item.label} />,
      ),
    ),
  );
}

/** Lucide's star, the one the site draws. */
const STAR =
  "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z";

function StarShape({ filled, size }: { filled: boolean; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ position: "absolute", top: 0, left: 0 }}
    >
      <path
        d={STAR}
        fill={filled ? OG_COLOR.gold : "none"}
        stroke={filled ? OG_COLOR.gold : OG_COLOR.muted}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Five stars as the site draws a rating (`StarRating`): gold where earned,
 * the muted outline where not, a half clipped.
 */
export function Stars({
  outOfFive,
  size = 34,
  halves = true,
}: {
  outOfFive: number;
  size?: number;
  /** Whole stars only, for a scale that has no halves (`level_5`). */
  halves?: boolean;
}) {
  const value = halves ? Math.round(outOfFive * 2) / 2 : Math.round(outOfFive);
  return box(
    { gap: Math.round(size * 0.16), flexShrink: 0 },
    ...[0, 1, 2, 3, 4].map((index) => {
      const fill = Math.max(0, Math.min(1, value - index));
      return box(
        { position: "relative", width: size, height: size },
        <StarShape key="base" filled={false} size={size} />,
        fill > 0
          ? box(
              {
                position: "absolute",
                top: 0,
                left: 0,
                width: fill >= 1 ? size : size / 2,
                height: size,
                overflow: "hidden",
              },
              <StarShape key="fill" filled size={size} />,
            )
          : null,
      );
    }),
  );
}

/** A check or a cross in a gold disc, for a review that recommends or not. */
export function RecommendMark({
  recommended,
  size = 36,
}: {
  recommended: boolean;
  size?: number;
}) {
  return box(
    {
      width: size,
      height: size,
      borderRadius: 999,
      background: OG_COLOR.gold,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    <svg
      key="mark"
      width={size * 0.6}
      height={size * 0.6}
      viewBox="0 0 24 24"
      fill="none"
      stroke={OG_COLOR.black}
      strokeWidth={3.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={recommended ? "M20 6 9 17l-5-5" : "M18 6 6 18M6 6l12 12"} />
    </svg>,
  );
}

// ---------------------------------------------------------------------------
// Pictures.

/**
 * A game's cover as an object: its own 3:4, never squared, a small radius.
 * Without one, the game's name is set in its place on a raised panel, which
 * is what a cover says.
 */
export function Cover({
  src,
  name,
  width,
  height,
  radius = 12,
}: {
  src: string | null;
  name: string;
  width: number;
  height: number;
  radius?: number;
}) {
  if (src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={width}
        height={height}
        style={{
          width,
          height,
          borderRadius: radius,
          objectFit: "cover",
          flexShrink: 0,
          boxShadow: `0 24px 56px ${OG_COLOR.shadow}`,
        }}
      />
    );
  // A tile too small to read a name in is the panel alone.
  return box(
    {
      width,
      height,
      borderRadius: radius,
      background: OG_COLOR.raised,
      border: `1px solid ${OG_COLOR.line}`,
      padding: Math.round(width * 0.1),
      alignItems: "flex-end",
      flexShrink: 0,
    },
    width >= 150 ? (
      <Title
        key="name"
        text={name}
        size={Math.round(width * 0.12)}
        lines={5}
        style={{ color: OG_COLOR.dim }}
      />
    ) : null,
  );
}

/**
 * A company's logo as the site shows one: contained on its plate, the white
 * one unless the logo is a light mark cut out of its ground.
 */
export function LogoPlate({
  src,
  size,
  background,
}: {
  src: string;
  size: number;
  background: string;
}) {
  const inner = Math.round(size * 0.8);
  return box(
    {
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.14),
      background,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key="logo"
      src={src}
      alt=""
      width={inner}
      height={inner}
      style={{ width: inner, height: inner, objectFit: "contain" }}
    />,
  );
}

/** The play mark over a clip's poster: the site's dark disc with a light ring. */
export function PlayMark({ size = 112 }: { size?: number }) {
  return box(
    {
      width: size,
      height: size,
      borderRadius: 999,
      background: "rgba(11,10,13,0.65)",
      border: "2px solid rgba(255,255,255,0.25)",
      alignItems: "center",
      justifyContent: "center",
    },
    <svg
      key="play"
      width={size * 0.4}
      height={size * 0.4}
      viewBox="0 0 24 24"
      style={{ marginLeft: size * 0.04 }}
    >
      <path d="M6 3.5v17l14-8.5z" fill="#ffffff" />
    </svg>,
  );
}

/**
 * The right-hand plate the art stands on: the subject's own backdrop (a
 * game's hero, a profile's banner) under a veil when it has one, the panel
 * when it has none, edge to edge, top to bottom.
 */
export function Plate({
  width,
  backdrop,
  children,
  style,
}: {
  width: number;
  backdrop?: string | null;
  children?: ReactNode;
  style?: CSSProperties;
}) {
  return box(
    {
      position: "relative",
      width,
      height: H,
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "center",
      background: OG_COLOR.panel,
      overflow: "hidden",
      ...style,
    },
    backdrop ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key="backdrop"
        src={backdrop}
        alt=""
        width={width}
        height={H}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width,
          height: H,
          objectFit: "cover",
        }}
      />
    ) : null,
    backdrop
      ? box({
          position: "absolute",
          top: 0,
          left: 0,
          width,
          height: H,
          background: OG_COLOR.veil,
        })
      : null,
    children,
  );
}

/** A picture that is the art itself, edge to edge (a shot, a clip's poster). */
export function Bleed({
  src,
  width,
  children,
}: {
  src: string;
  width: number;
  children?: ReactNode;
}) {
  return box(
    {
      position: "relative",
      width,
      height: H,
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "center",
      background: OG_COLOR.black,
    },
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key="picture"
      src={src}
      alt=""
      width={width}
      height={H}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width,
        height: H,
        objectFit: "cover",
      }}
    />,
    children,
  );
}

/** A grid made by `pictureGrid`, at the size it was made. */
export function Grid({
  grid,
  children,
}: {
  grid: { image: string; width: number; height: number };
  children?: ReactNode;
}) {
  return box(
    {
      position: "relative",
      width: grid.width,
      height: grid.height,
      flexShrink: 0,
    },
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key="grid"
      src={grid.image}
      alt=""
      width={grid.width}
      height={grid.height}
      style={{ width: grid.width, height: grid.height }}
    />,
    children,
  );
}

// ---------------------------------------------------------------------------
// The spread.

/**
 * Every card: the canvas; a text column on the left with the wordmark at its
 * head and the words set at its foot; under them a hairline and the kind's
 * facts (`foot`); the art on the right, `art.width` wide. Without art the
 * column takes the whole card.
 */
export function Spread({
  art,
  head,
  foot,
  brand = true,
}: {
  art?: { width: number; node: ReactNode } | null;
  head: ReactNode;
  foot?: ReactNode;
  /** The wordmark at the top left; the home card sets it large instead. */
  brand?: boolean;
}) {
  const artWidth = art?.width ?? 0;
  return box(
    {
      width: W,
      height: H,
      background: OG_COLOR.canvas,
      fontFamily: "Inter",
      color: OG_COLOR.fg,
      overflow: "hidden",
    },
    box(
      {
        flexDirection: "column",
        width: W - artWidth,
        height: H,
        padding: `${OG_MEASURE.padY}px ${art ? OG_MEASURE.gutter : OG_MEASURE.padX}px ${OG_MEASURE.padY}px ${OG_MEASURE.padX}px`,
        flexShrink: 0,
      },
      brand ? <Brand key="brand" /> : null,
      // The words stand at the column's foot, never closer than this to the
      // wordmark: each kind's clamps are sized so its longest case fits.
      box(
        {
          flexDirection: "column",
          flexGrow: 1,
          justifyContent: "flex-end",
          minHeight: 0,
          marginTop: brand ? 24 : 0,
          overflow: "hidden",
        },
        head,
      ),
      foot
        ? box({
            height: 1,
            width: "100%",
            background: OG_COLOR.line,
            marginTop: 34,
            marginBottom: 26,
            flexShrink: 0,
          })
        : null,
      foot
        ? box(
            { flexShrink: 0, minWidth: 0, width: "100%", overflow: "hidden" },
            foot,
          )
        : null,
    ),
    art?.node ?? null,
  );
}

/** A column of the head's parts, `gap` apart. */
export function Stack({
  children,
  gap = 18,
  style,
}: {
  children: ReactNode;
  gap?: number;
  style?: CSSProperties;
}) {
  return box({ flexDirection: "column", gap, minWidth: 0, ...style }, children);
}

// ---------------------------------------------------------------------------
// The plain frame: a page, or a subject that could not be read.

export type OgCardProps = {
  title: string;
  /** A sentence or two under the title. */
  body?: string | null;
};

/** The frame with words only: a site page, the docs, a plain card. */
export function ogCard({ title, body }: OgCardProps) {
  return (
    <Spread
      head={
        <Stack gap={22}>
          <Title text={title} size={84} lines={2} />
          {body ? (
            <Body text={body} lines={3} size={30} style={{ marginTop: 4 }} />
          ) : null}
        </Stack>
      }
    />
  );
}

/** A drawing of a card. */
export function ogImage(props: OgCardProps): ShareDrawing {
  return { element: ogCard(props) };
}

/** The frame for a subject that could not be read, kept a minute. */
export function plainOgImage(props: OgCardProps): ShareDrawing {
  return { element: ogCard(props), plain: true };
}

/**
 * What the site is, in one line: the plain card's title wherever a card
 * could not be drawn, the fallback of every route.
 */
export function siteLine(lang: UiLang) {
  return tri(
    lang,
    "Diário e comunidade de jogos",
    "A game journal and community",
    "Diario y comunidad de juegos",
  );
}

/**
 * The card drawn when a route's own card could not be: the wordmark and what
 * the site is, the same for every kind, since it is drawn exactly when the
 * subject could not be read.
 */
export function plainCard(lang: UiLang): OgCardProps {
  return { title: siteLine(lang) };
}

/**
 * Clamps text to something that fits, breaking on a word rather than mid-token
 * and adding an ellipsis only when something was actually removed. Cards set
 * their text by lines; this only keeps an excerpt from being a whole review
 * before the lines are counted.
 */
export function clamp(text: string | null | undefined, limit: number) {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  const characters = [...flat];
  if (characters.length <= limit) return flat || null;
  const cut = characters.slice(0, limit).join("");
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

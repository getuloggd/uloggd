"use client";

import { useId, type ReactNode } from "react";
import type { AvatarPerson } from "@/components/shared/avatar";
import {
  isFrame,
  type CONSUMABLE_ITEMS,
  type FrameSlug,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
import { FramePreview } from "@/features/shop/frames/frame-preview";
import type { FrameMotion } from "@/features/shop/frames/avatar-frame";
import { cn } from "@/shared/utils/utils";

/**
 * Each item's picture, drawn in code like the badges (`badge-art.tsx`): a
 * tile lit from the top left in the item's own colour, and its emblem with
 * a darker edge under it, a face in two tones and a gloss. The colours are
 * the item's own, as a mineral's are, so they read the same in every theme.
 * Gradient ids come from `useId`, so one item drawn twice on a page (the
 * card and its dialog) never borrows the other's.
 */

type Palette = {
  /** The tile's light and its depth. */
  glow: string;
  tile: string;
  /** The emblem's light face, its deep face and its edge. */
  light: string;
  deep: string;
  edge: string;
};

type ConsumableSlug = (typeof CONSUMABLE_ITEMS)[number];

const PALETTES: Record<ConsumableSlug, Palette> = {
  "streak-protection": {
    glow: "#7fdcff",
    tile: "#0d2a45",
    light: "#9be7ff",
    deep: "#2f7fe0",
    edge: "#173f7a",
  },
  "mission-reroll": {
    glow: "#c4a8ff",
    tile: "#24163f",
    light: "#d9c7ff",
    deep: "#8357e8",
    edge: "#3e2478",
  },
  "streak-repair": {
    glow: "#ffcf5c",
    tile: "#3a1d0c",
    light: "#ffe27a",
    deep: "#f07a1e",
    edge: "#7a2f0b",
  },
};

/** Each frame's light and depth, taken from its own metal or neon. */
const FRAME_TINTS: Record<FrameSlug, { glow: string; tile: string }> = {
  "frame-copper": { glow: "#e9935a", tile: "#2a1a10" },
  "frame-arcade-pad": { glow: "#7983f5", tile: "#1b1e40" },
  "frame-pixel-hero": { glow: "#3ccf7a", tile: "#0f2a1c" },
  "frame-neon": { glow: "#e879f9", tile: "#2a1440" },
  "frame-eternal-flame": { glow: "#f97316", tile: "#3a1a0c" },
  "frame-goty-2026": { glow: "#f2c14e", tile: "#352a10" },
  "frame-diamond": { glow: "#62d4f4", tile: "#0f2a38" },
  "frame-ruby-crown": { glow: "#ff5c7a", tile: "#3a121c" },
};

/** The item's own light and depth, for the backdrop its card draws it on. */
export function shopTint(item: ShopItemSlug) {
  if (isFrame(item)) return FRAME_TINTS[item];
  const { glow, tile } = PALETTES[item];
  return { glow, tile };
}

const SHIELD =
  "M50 13 L79 23.5 V47 C79 65.5 67 79 50 87 C33 79 21 65.5 21 47 V23.5 Z";
const FLAME =
  "M50 12 C55 26 72 35 72 56 C72 73 62 85 50 85 C38 85 28 73 28 58 C28 46 35 40 39 30 C41.5 38 45 42 48 43 C48 32 45.5 22 50 12 Z";
const FLAME_CORE =
  "M50 47 C54 55 62 59 62 67 C62 75 57 80 50 80 C43 80 38 75 38 68 C38 61 44 57 50 47 Z";

function Snowflake({ colour }: { colour: string }) {
  const arms = [0, 60, 120];
  return (
    <g
      stroke={colour}
      strokeWidth="3.4"
      strokeLinecap="round"
      fill="none"
      transform="translate(50 48)"
    >
      {arms.map((angle) => (
        <g key={angle} transform={`rotate(${angle})`}>
          <path d="M0 -17 V17" />
          <path d="M-5 -12 L0 -7 L5 -12" />
          <path d="M-5 12 L0 7 L5 12" />
        </g>
      ))}
      <circle r="3" fill={colour} stroke="none" />
    </g>
  );
}

function Protection({ id, p }: { id: string; p: Palette }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-face`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={p.light} />
          <stop offset="1" stopColor={p.deep} />
        </linearGradient>
        <linearGradient id={`${id}-inner`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.deep} />
          <stop offset="1" stopColor={p.edge} />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d={SHIELD} />
        </clipPath>
      </defs>
      <path d={SHIELD} fill={p.edge} transform="translate(0 3.2)" />
      <path
        d={SHIELD}
        fill={`url(#${id}-face)`}
        stroke={p.edge}
        strokeOpacity="0.5"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d={SHIELD}
        fill={`url(#${id}-inner)`}
        transform="translate(50 50) scale(0.78) translate(-50 -50)"
      />
      <Snowflake colour="#ffffff" />
      <g clipPath={`url(#${id}-clip)`}>
        <ellipse
          cx="38"
          cy="22"
          rx="26"
          ry="13"
          fill="#ffffff"
          opacity="0.32"
          transform="rotate(-24 38 22)"
        />
      </g>
    </>
  );
}

function Card({
  id,
  p,
  rotate,
  x,
  face,
}: {
  id: string;
  p: Palette;
  rotate: number;
  x: number;
  face: boolean;
}) {
  return (
    <g transform={`translate(${x} 0) rotate(${rotate} 50 52)`}>
      <rect
        x="31"
        y="27"
        width="38"
        height="50"
        rx="7"
        fill={p.edge}
        transform="translate(0 3)"
      />
      <rect
        x="31"
        y="27"
        width="38"
        height="50"
        rx="7"
        fill={face ? `url(#${id}-card)` : p.deep}
        stroke={p.edge}
        strokeOpacity="0.55"
        strokeWidth="1.4"
      />
      {face ? (
        <>
          <circle cx="42" cy="40" r="4.2" fill="#ffffff" opacity="0.95" />
          <rect
            x="50"
            y="37.5"
            width="13"
            height="5"
            rx="2.5"
            fill="#ffffff"
            opacity="0.8"
          />
          <rect
            x="38"
            y="51"
            width="25"
            height="4.4"
            rx="2.2"
            fill="#ffffff"
            opacity="0.55"
          />
          <rect
            x="38"
            y="60"
            width="18"
            height="4.4"
            rx="2.2"
            fill="#ffffff"
            opacity="0.4"
          />
          <ellipse
            cx="42"
            cy="31"
            rx="14"
            ry="5"
            fill="#ffffff"
            opacity="0.28"
          />
        </>
      ) : null}
    </g>
  );
}

function Reroll({ id, p }: { id: string; p: Palette }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-card`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.light} />
          <stop offset="1" stopColor={p.deep} />
        </linearGradient>
      </defs>
      <Card id={id} p={p} rotate={-14} x={-7} face={false} />
      <Card id={id} p={p} rotate={9} x={6} face />
      <g
        fill="none"
        stroke="#ffffff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 44 A31 31 0 0 1 64 20" />
        <path d="M58 14.5 L65 20.5 L57.5 26" />
        <path d="M80 58 A31 31 0 0 1 36 82" />
        <path d="M42 87.5 L35 81.5 L42.5 76" />
      </g>
    </>
  );
}

function Repair({ id, p }: { id: string; p: Palette }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-flame`} x1="0.3" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor={p.light} />
          <stop offset="0.55" stopColor="#ffa53a" />
          <stop offset="1" stopColor={p.deep} />
        </linearGradient>
        <radialGradient id={`${id}-core`} cx="0.5" cy="0.65" r="0.6">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="1" stopColor={p.light} />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <path d={FLAME} />
        </clipPath>
      </defs>
      <path d={FLAME} fill={p.edge} transform="translate(0 3.2)" />
      <path
        d={FLAME}
        fill={`url(#${id}-flame)`}
        stroke={p.edge}
        strokeOpacity="0.45"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d={FLAME_CORE} fill={`url(#${id}-core)`} />
      <g clipPath={`url(#${id}-clip)`}>
        {/* The break, sewn shut. */}
        <path
          d="M24 50 L38 56 L46 49 L56 58 L64 51 L78 57"
          fill="none"
          stroke={p.edge}
          strokeWidth="4.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <g stroke="#fff4c2" strokeWidth="2.4" strokeLinecap="round">
          <path d="M31 48 L33 59" />
          <path d="M42 47 L43 58" />
          <path d="M51 49 L52 60" />
          <path d="M60 49 L61 60" />
          <path d="M70 49 L71 60" />
        </g>
        <ellipse
          cx="40"
          cy="30"
          rx="10"
          ry="17"
          fill="#ffffff"
          opacity="0.28"
          transform="rotate(-18 40 30)"
        />
      </g>
    </>
  );
}

const EMBLEMS: Record<
  ConsumableSlug,
  (props: { id: string; p: Palette }) => ReactNode
> = {
  "streak-protection": Protection,
  "mission-reroll": Reroll,
  "streak-repair": Repair,
};

export function ShopArt({
  item,
  size,
  tile = true,
  label,
  wearer = null,
  motion,
  className,
}: {
  item: ShopItemSlug;
  /** CSS pixels, square. */
  size: number;
  /** The lit tile behind the emblem; off where the emblem sits on a card. */
  tile?: boolean;
  /** For assistive technology; without one the art is decorative. */
  label?: string;
  /** A frame is drawn on this avatar (the reader's), or on the site's letter. */
  wearer?: AvatarPerson | null;
  /** How a frame moves; still where it is small. */
  motion?: FrameMotion;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (isFrame(item))
    return (
      <span
        role={label ? "img" : undefined}
        aria-label={label}
        className={cn(
          "relative grid flex-none place-items-center",
          tile && "rounded-[20%]",
          className,
        )}
        style={{
          width: size,
          height: size,
          background: tile
            ? `radial-gradient(95% 95% at 30% 22%, ${FRAME_TINTS[item].glow}8c, ${FRAME_TINTS[item].tile}f2 55%, ${FRAME_TINTS[item].tile})`
            : undefined,
        }}
      >
        <FramePreview
          frame={item}
          size={Math.round(size * (tile ? 0.86 : 1))}
          wearer={wearer}
          motion={motion ?? (size >= 96 ? "ambient" : "still")}
        />
      </span>
    );
  const p = PALETTES[item];
  const Emblem = EMBLEMS[item];
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("block flex-none", className)}
    >
      {tile ? (
        <>
          <defs>
            <radialGradient id={`${id}-tile`} cx="0.3" cy="0.22" r="0.95">
              <stop offset="0" stopColor={p.glow} stopOpacity="0.55" />
              <stop offset="0.55" stopColor={p.tile} stopOpacity="0.95" />
              <stop offset="1" stopColor={p.tile} />
            </radialGradient>
          </defs>
          <rect width="100" height="100" rx="20" fill={`url(#${id}-tile)`} />
          <rect
            x="0.75"
            y="0.75"
            width="98.5"
            height="98.5"
            rx="19.5"
            fill="none"
            stroke={p.glow}
            strokeOpacity="0.28"
            strokeWidth="1.5"
          />
          <g fill="#ffffff">
            <path
              d="M83 15 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 z"
              opacity="0.8"
            />
            <circle cx="15" cy="82" r="1.6" opacity="0.5" />
            <circle cx="86" cy="76" r="1.1" opacity="0.45" />
          </g>
          <g transform="translate(50 52) scale(0.82) translate(-50 -50)">
            <Emblem id={id} p={p} />
          </g>
        </>
      ) : (
        <Emblem id={id} p={p} />
      )}
    </svg>
  );
}

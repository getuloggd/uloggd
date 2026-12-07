import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import type {
  BadgeDefinition,
  BadgeFrame,
  BadgePicture,
  BadgeTone,
} from "@/features/badges/badge-catalogue";
import { cn } from "@/shared/utils/utils";

/**
 * A badge's art, drawn here rather than shipped as pictures: a sticker in
 * the shape of its kind (a heart for likes, a pentagon for followers, a
 * flower for playing, a diamond for sessions, a shield for what one writes
 * and makes, a seal for what one publishes, a hexagon for the community and
 * for time, a star for ratings), three rings of one colour family each with
 * a darker lip under it, a small flat picture in the middle and a few
 * sparkles. A rung of a family's ladder (migration 0162) also wears its
 * number on a ribbon and, the higher it is, more gold around it: a star,
 * three stars, a laurel, rays (`BadgeTier`).
 *
 * The colours are the art's own and stay the same in every theme, as a
 * sticker would; a darker edge under the outer ring keeps the lightest ring
 * apart from a white page. Locked badges are drawn grey and faded, with a
 * lock in the corner. The drawing is one viewBox of 100 and scales cleanly
 * from 32px to 128px and beyond: no strokes thinner than 2 units, no detail
 * that disappears at the smallest size. No ids, so any number of them can
 * share a page.
 */

type Palette = { light: string; mid: string; main: string; deep: string };

const TONES: Record<BadgeTone, Palette> = {
  rose: { light: "#ffd6e0", mid: "#ff9bb5", main: "#f0577f", deep: "#b02f57" },
  sky: { light: "#d3ebff", mid: "#86c5ff", main: "#3f8ef5", deep: "#1f5bb8" },
  lime: { light: "#dcf6c9", mid: "#9be37f", main: "#4cb85c", deep: "#2b7a3c" },
  amber: { light: "#ffe9b8", mid: "#ffcb66", main: "#f39a2c", deep: "#a9621a" },
  violet: {
    light: "#e8deff",
    mid: "#bba5ff",
    main: "#8a6cf0",
    deep: "#5539b0",
  },
  teal: { light: "#cdf4ec", mid: "#74dcc8", main: "#21ae97", deep: "#117261" },
  coral: { light: "#ffdccb", mid: "#ffa682", main: "#ee6a40", deep: "#a9411f" },
  gold: { light: "#fff1bd", mid: "#ffd96a", main: "#eeb21d", deep: "#9a6c06" },
  magenta: {
    light: "#f9d7f4",
    mid: "#ee95e1",
    main: "#cc4fbf",
    deep: "#882a7e",
  },
};

/** The picture's own colours: an indigo ink, its softer step, paper. */
const INK = "#2f2675";
const INK_SOFT = "#5a4bc2";
const PAPER = "#ffffff";

/** The ornaments' gold, the same on every badge. */
const GOLD = { light: "#fff0b3", main: "#ffc933", deep: "#a86f00" };

const C = 50;

/** A regular polygon with rounded corners, centred, first vertex at `start` degrees. */
function roundedPolygon(
  points: readonly (readonly [number, number])[],
  round = 0.2,
) {
  const n = points.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const [x, y] = points[i];
    const [px, py] = points[(i - 1 + n) % n];
    const [nx, ny] = points[(i + 1) % n];
    const ax = x + (px - x) * round;
    const ay = y + (py - y) * round;
    const bx = x + (nx - x) * round;
    const by = y + (ny - y) * round;
    d += `${i === 0 ? "M" : "L"}${ax.toFixed(2)} ${ay.toFixed(2)}Q${x.toFixed(2)} ${y.toFixed(2)} ${bx.toFixed(2)} ${by.toFixed(2)}`;
  }
  return `${d}Z`;
}

function polygonPoints(
  count: number,
  radius: number,
  start: number,
  cy = C,
  squash = 1,
) {
  return Array.from({ length: count }, (_, i) => {
    const angle = ((start + (360 / count) * i) * Math.PI) / 180;
    return [
      C + Math.cos(angle) * radius * squash,
      cy + Math.sin(angle) * radius,
    ] as const;
  });
}

/** A circle with `count` rounded bumps around it. */
function scalloped(count: number, inner: number, bump: number) {
  let d = "";
  for (let i = 0; i <= count; i++) {
    const angle = ((-90 + (360 / count) * i) * Math.PI) / 180;
    const x = (C + Math.cos(angle) * inner).toFixed(2);
    const y = (C + Math.sin(angle) * inner).toFixed(2);
    d += i === 0 ? `M${x} ${y}` : `A${bump} ${bump} 0 0 1 ${x} ${y}`;
  }
  return `${d}Z`;
}

const FRAME_PATHS: Record<BadgeFrame, string> = {
  heart:
    "M50 92C44 87 6 66 5 37C4 19 16 8 30 8C39 8 46 13 50 20C54 13 61 8 70 8C84 8 96 19 95 37C94 66 56 87 50 92Z",
  pentagon: roundedPolygon(polygonPoints(5, 47, -90, 53), 0.18),
  flower: scalloped(8, 38, 16),
  diamond: roundedPolygon(
    [
      [50, 3],
      [94, 50],
      [50, 97],
      [6, 50],
    ],
    0.16,
  ),
  hexagon: roundedPolygon(polygonPoints(6, 47, -90), 0.14),
  shield:
    "M50 5C62 12 76 14 89 14C91 50 79 79 50 95C21 79 9 50 11 14C24 14 38 12 50 5Z",
  seal: scalloped(14, 42, 9),
  star: roundedPolygon(
    Array.from({ length: 10 }, (_, i) => {
      const angle = ((-90 + 36 * i) * Math.PI) / 180;
      const radius = i % 2 === 0 ? 50 : 30;
      return [
        C + Math.cos(angle) * radius,
        54 + Math.sin(angle) * radius,
      ] as const;
    }),
    0.24,
  ),
};

/** Where the middle of the face is, for frames whose weight is not centred. */
const FACE_CENTRE: Record<BadgeFrame, number> = {
  heart: 46,
  pentagon: 53,
  flower: 50,
  diamond: 50,
  hexagon: 50,
  shield: 47,
  seal: 50,
  star: 55,
};

/** The rings, outside in: scale, and which colour of the family. */
const RINGS = [
  { scale: 1, colour: "light" },
  { scale: 0.8, colour: "mid" },
  { scale: 0.61, colour: "main" },
] as const;

function ringTransform(scale: number, centre: number, drop = 0) {
  return `translate(${C} ${centre + drop}) scale(${scale}) translate(${-C} ${-centre})`;
}

/** A four-pointed sparkle. */
function Sparkle({ x, y, size }: { x: number; y: number; size: number }) {
  const s = size;
  const k = s * 0.22;
  return (
    <path
      d={`M${x} ${y - s}Q${x + k} ${y - k} ${x + s} ${y}Q${x + k} ${y + k} ${x} ${y + s}Q${x - k} ${y + k} ${x - s} ${y}Q${x - k} ${y - k} ${x} ${y - s}Z`}
      fill={PAPER}
    />
  );
}

/** A four-pointed sparkle's outline, for the pictures. */
function sparklePath(x: number, y: number, s: number) {
  const k = s * 0.22;
  return `M${x} ${y - s}Q${x + k} ${y - k} ${x + s} ${y}Q${x + k} ${y + k} ${x} ${y + s}Q${x - k} ${y + k} ${x - s} ${y}Q${x - k} ${y - k} ${x} ${y - s}Z`;
}

/** A five-pointed star centred on (x, y). */
function starPath(x: number, y: number, r: number) {
  return `${Array.from({ length: 10 }, (_, i) => {
    const angle = ((-90 + 36 * i) * Math.PI) / 180;
    const radius = i % 2 === 0 ? r : r * 0.46;
    return `${i === 0 ? "M" : "L"}${(x + Math.cos(angle) * radius).toFixed(2)} ${(y + Math.sin(angle) * radius).toFixed(2)}`;
  }).join("")}Z`;
}

const GEM = "M8.5 4h15l6 8L16 29 2.5 12z";

const INFINITY =
  "M16 16c-3-4-5.2-6.2-8.4-6.2a6.2 6.2 0 0 0 0 12.4c3.2 0 5.4-2.2 8.4-6.2s5.2-6.2 8.4-6.2a6.2 6.2 0 0 1 0 12.4c-3.2 0-5.4-2.2-8.4-6.2z";

const SUN_RAYS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i * Math.PI) / 4;
  const at = (r: number) =>
    `${(16 + Math.cos(angle) * r).toFixed(2)} ${(16 + Math.sin(angle) * r).toFixed(2)}`;
  return `M${at(10.4)}L${at(14.4)}`;
});

const POPCORN = [
  [8.6, 11.4, 3.6],
  [14, 8, 4],
  [19.6, 8.8, 3.8],
  [24.4, 12.2, 3.4],
  [16.4, 12.6, 3.2],
] as const;

/**
 * A laurel's left branch in the badge's box of 100, from the foot of the
 * sticker up its side: a curved stem and leaves on both sides of it,
 * mirrored for the right branch.
 */
const LAUREL_STEM = "M31 92Q3 74 12 24";
const LAUREL_LEAVES = Array.from({ length: 8 }, (_, i) => {
  const t = 0.08 + i * 0.125;
  const x = (1 - t) ** 2 * 31 + 2 * (1 - t) * t * 3 + t ** 2 * 12;
  const y = (1 - t) ** 2 * 92 + 2 * (1 - t) * t * 74 + t ** 2 * 24;
  const dx = 2 * (1 - t) * (3 - 31) + 2 * t * (12 - 3);
  const dy = 2 * (1 - t) * (74 - 92) + 2 * t * (24 - 74);
  const along = (Math.atan2(dy, dx) * 180) / Math.PI;
  const angle = along + (i % 2 === 0 ? -38 : 38);
  const rad = (angle * Math.PI) / 180;
  return {
    cx: +(x + Math.cos(rad) * 4.6).toFixed(2),
    cy: +(y + Math.sin(rad) * 4.6).toFixed(2),
    angle: +angle.toFixed(1),
  };
});

function Laurel({ fill, edge }: { fill: string; edge: string }) {
  const branch = (
    <>
      <path
        d={LAUREL_STEM}
        fill="none"
        stroke={edge}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {LAUREL_LEAVES.map((leaf) => (
        <ellipse
          key={`${leaf.cx}-${leaf.cy}`}
          cx={leaf.cx}
          cy={leaf.cy}
          rx="6.4"
          ry="2.9"
          transform={`rotate(${leaf.angle} ${leaf.cx} ${leaf.cy})`}
          fill={fill}
          stroke={edge}
          strokeWidth="1.1"
        />
      ))}
    </>
  );
  return (
    <>
      {branch}
      <g transform="translate(100 0) scale(-1 1)">{branch}</g>
    </>
  );
}

const HEART =
  "M16 28C14.5 26.8 3 19.5 3 11.2C3 6.6 6.4 3.5 10.4 3.5C12.9 3.5 14.9 4.9 16 7C17.1 4.9 19.1 3.5 21.6 3.5C25.6 3.5 29 6.6 29 11.2C29 19.5 17.5 26.8 16 28Z";

/**
 * The pictures, each in a box of 32 units. Bold shapes in the ink with
 * paper and one colour of the badge's family for accents.
 */
function picture(name: BadgePicture, tone: Palette, label?: string): ReactNode {
  const stroke = {
    fill: "none",
    stroke: INK,
    strokeWidth: 2.6,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  switch (name) {
    case "heart":
      return (
        <>
          <path d={HEART} fill={INK} />
          <ellipse
            cx="9.6"
            cy="10"
            rx="2.6"
            ry="1.8"
            fill={PAPER}
            opacity="0.85"
          />
        </>
      );
    case "hearts":
      return (
        <>
          <path
            d={HEART}
            fill={INK_SOFT}
            transform="translate(13 0) scale(0.55)"
          />
          <path
            d={HEART}
            fill={INK_SOFT}
            transform="translate(1 2) scale(0.5)"
          />
          <path d={HEART} fill={INK} transform="translate(5 8) scale(0.72)" />
          <ellipse
            cx="11.6"
            cy="14.4"
            rx="1.9"
            ry="1.3"
            fill={PAPER}
            opacity="0.85"
          />
        </>
      );
    case "starCard":
      return (
        <>
          <rect
            x="4"
            y="3"
            width="24"
            height="26"
            rx="4"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.6"
          />
          <path
            d="M16 8.5l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z"
            fill={tone.main}
            stroke={INK}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M10 25h12" {...stroke} strokeWidth="2.2" />
        </>
      );
    case "heartArrow":
      return (
        <>
          <path d={HEART} fill={INK} transform="translate(2 4) scale(0.82)" />
          <path d="M5 27L27 5" {...stroke} stroke={PAPER} strokeWidth="2.6" />
          <path
            d="M19 4.5h8.5V13"
            {...stroke}
            stroke={PAPER}
            strokeWidth="2.6"
          />
          <path
            d="M5 27L27 5M19 4.5h8.5V13"
            {...stroke}
            strokeWidth="1"
            stroke={INK}
            opacity="0.2"
          />
        </>
      );
    case "people":
      return (
        <>
          <circle cx="21.5" cy="9.5" r="4.6" fill={INK_SOFT} />
          <path
            d="M13 26c0-5.6 3.8-9.4 8.5-9.4S30 20.4 30 26z"
            fill={INK_SOFT}
          />
          <circle
            cx="11"
            cy="11"
            r="5.2"
            fill={INK}
            stroke={PAPER}
            strokeWidth="1.6"
          />
          <path
            d="M1.5 29c0-6.4 4.2-10.6 9.5-10.6S20.5 22.6 20.5 29z"
            fill={INK}
            stroke={PAPER}
            strokeWidth="1.6"
          />
        </>
      );
    case "megaphone":
      return (
        <>
          <path
            d="M4 12.5h5l14-7.5v22L9 19.5H4z"
            fill={INK}
            strokeLinejoin="round"
          />
          <path d="M8 19.5l2.5 8h4.2l-2-8" fill={INK_SOFT} />
          <path
            d="M26.5 11.5c1.6 1.2 2.5 2.7 2.5 4.5s-.9 3.3-2.5 4.5"
            {...stroke}
            stroke={PAPER}
            strokeWidth="2.4"
          />
          <rect
            x="5.5"
            y="13.8"
            width="3"
            height="4.4"
            rx="1"
            fill={tone.main}
          />
        </>
      );
    case "crown":
      return (
        <>
          <path
            d="M3.5 24.5L2.5 9l7.8 6.4L16 5l5.7 10.4L29.5 9l-1 15.5z"
            fill={INK}
            strokeLinejoin="round"
          />
          <rect
            x="3.5"
            y="24.5"
            width="25"
            height="4"
            rx="1.6"
            fill={INK_SOFT}
          />
          <circle cx="16" cy="18.5" r="2.4" fill={tone.main} />
          <circle cx="9" cy="20" r="1.5" fill={PAPER} />
          <circle cx="23" cy="20" r="1.5" fill={PAPER} />
        </>
      );
    case "rings":
      return (
        <>
          <circle cx="11.5" cy="16" r="8.2" {...stroke} strokeWidth="4" />
          <circle
            cx="20.5"
            cy="16"
            r="8.2"
            {...stroke}
            stroke={PAPER}
            strokeWidth="4"
          />
          <path
            d="M14.2 8.3a8.2 8.2 0 0 1 4.8 2.2"
            {...stroke}
            strokeWidth="4"
          />
        </>
      );
    case "controller":
      return (
        <>
          <path
            d="M9 8h14c4.4 0 7 3.6 7.6 9.6.5 5-1.3 8.4-4.2 8.4-2.4 0-3.7-2.4-5.3-4.6h-10.2C9.3 23.6 8 26 5.6 26 2.7 26 .9 22.6 1.4 17.6 2 11.6 4.6 8 9 8z"
            fill={INK}
          />
          <path
            d="M9.2 12.6v6.4M6 15.8h6.4"
            {...stroke}
            stroke={PAPER}
            strokeWidth="2.4"
          />
          <circle cx="22.4" cy="13.6" r="1.9" fill={tone.mid} />
          <circle cx="25.6" cy="17.4" r="1.9" fill={PAPER} />
        </>
      );
    case "joystick":
      return (
        <>
          <rect x="3" y="21" width="26" height="8" rx="3" fill={INK} />
          <path d="M16 21V11" {...stroke} strokeWidth="3.4" />
          <circle
            cx="16"
            cy="8.5"
            r="6"
            fill={tone.main}
            stroke={INK}
            strokeWidth="2.4"
          />
          <circle cx="14" cy="6.6" r="1.6" fill={PAPER} />
          <circle cx="24.5" cy="25" r="1.8" fill={PAPER} />
        </>
      );
    case "medal":
      return (
        <>
          <path d="M8 2h6l4 10h-6zM24 2h-6l-4 10h6z" fill={INK_SOFT} />
          <circle cx="16" cy="20.5" r="9.5" fill={INK} />
          <circle cx="16" cy="20.5" r="6.2" fill={tone.mid} />
          <path
            d="M16 16.5l1.3 2.6 2.8.4-2 2 .5 2.8-2.6-1.4-2.6 1.4.5-2.8-2-2 2.8-.4z"
            fill={PAPER}
          />
        </>
      );
    case "map":
      return (
        <>
          <path
            d="M2.5 7l8.5-3 10 3 8.5-3v21l-8.5 3-10-3-8.5 3z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M11 4v21M21 7v21"
            stroke={INK}
            strokeWidth="1.6"
            opacity="0.35"
          />
          <path
            d="M6 22c3-1 4-5 8-6s6 2 9-2"
            {...stroke}
            strokeWidth="2"
            strokeDasharray="2.4 2.6"
          />
          <path
            d="M23 6.5c-2.5 0-4.2 1.9-4.2 4.1 0 3 4.2 6.6 4.2 6.6s4.2-3.6 4.2-6.6c0-2.2-1.7-4.1-4.2-4.1z"
            fill={tone.main}
            stroke={INK}
            strokeWidth="1.8"
          />
          <circle cx="23" cy="10.6" r="1.4" fill={PAPER} />
        </>
      );
    case "calendar":
      return (
        <>
          <rect
            x="3"
            y="5"
            width="26"
            height="24"
            rx="4"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.6"
          />
          <path d="M3 9a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v3H3z" fill={INK} />
          <path d="M10 2.5v5M22 2.5v5" {...stroke} strokeWidth="2.8" />
          <path
            d="M10 20l4 4 8-9"
            {...stroke}
            stroke={tone.deep}
            strokeWidth="3.2"
          />
        </>
      );
    case "hourglass":
      return (
        <>
          <path d="M6 3h20M6 29h20" {...stroke} strokeWidth="3" />
          <path
            d="M8.5 3.5h15c0 6.5-4.5 9-7.5 12.5 3 3.5 7.5 6 7.5 12.5h-15c0-6.5 4.5-9 7.5-12.5C13 12.5 8.5 10 8.5 3.5z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M11.5 8h9c-1 2.2-2.8 3.4-4.5 5.2C14.3 11.4 12.5 10.2 11.5 8zM10.8 27c.6-3 2.9-4.6 5.2-6.4 2.3 1.8 4.6 3.4 5.2 6.4z"
            fill={tone.main}
          />
        </>
      );
    case "pen":
      return (
        <>
          <path
            d="M22.5 2.5l7 7L13 26l-9 2.5L6.5 19.5z"
            fill={INK}
            strokeLinejoin="round"
          />
          <path d="M19.5 5.5l7 7" stroke={PAPER} strokeWidth="2.2" />
          <path d="M6.5 19.5L13 26l-9 2.5z" fill={tone.mid} />
          <circle cx="9.4" cy="22.6" r="1.4" fill={INK} />
        </>
      );
    case "scroll":
      return (
        <>
          <path
            d="M8 4h17a4 4 0 0 1 0 8h-1v14a4 4 0 0 1-4 4H6a4 4 0 0 1 0-8h1V8a4 4 0 0 1 1-4z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M7 22h12a4 4 0 0 1-4 4" {...stroke} strokeWidth="2.2" />
          <path
            d="M11.5 10.5h9M11.5 15h9M11.5 19.5h5"
            {...stroke}
            stroke={INK_SOFT}
            strokeWidth="2.2"
          />
          <circle cx="25" cy="8" r="2" fill={tone.main} />
        </>
      );
    case "tiers":
      return (
        <>
          <rect x="2" y="3" width="28" height="7.4" rx="2.4" fill={INK} />
          <rect
            x="2"
            y="12.3"
            width="21"
            height="7.4"
            rx="2.4"
            fill={INK_SOFT}
          />
          <rect
            x="2"
            y="21.6"
            width="14"
            height="7.4"
            rx="2.4"
            fill={INK}
            opacity="0.75"
          />
          <rect x="4" y="4.8" width="4" height="3.8" rx="1" fill={tone.mid} />
          <rect x="4" y="14.1" width="4" height="3.8" rx="1" fill={PAPER} />
          <rect
            x="4"
            y="23.4"
            width="4"
            height="3.8"
            rx="1"
            fill={PAPER}
            opacity="0.8"
          />
        </>
      );
    case "bingo":
      return (
        <>
          <rect x="3" y="3" width="26" height="26" rx="4.5" fill={INK} />
          {[0, 1, 2].flatMap((row) =>
            [0, 1, 2].map((column) => (
              <rect
                key={`${row}${column}`}
                x={6 + column * 7.2}
                y={6 + row * 7.2}
                width="5.6"
                height="5.6"
                rx="1.4"
                fill={(row + column) % 2 === 0 ? tone.mid : PAPER}
              />
            )),
          )}
        </>
      );
    case "trophy":
      return (
        <>
          <path d="M8 3h16v8a8 8 0 0 1-16 0z" fill={INK} />
          <path
            d="M8 6H4.5c0 4.5 1.8 7 5 7.5M24 6h3.5c0 4.5-1.8 7-5 7.5"
            {...stroke}
            strokeWidth="2.4"
          />
          <path d="M14 18.5h4v5h-4z" fill={INK_SOFT} />
          <rect x="9" y="23" width="14" height="6" rx="1.8" fill={INK} />
          <path
            d="M16 6l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"
            fill={tone.mid}
          />
        </>
      );
    case "camera":
      return (
        <>
          <path
            d="M10.5 6.5l2-3h7l2 3H27a3 3 0 0 1 3 3V25a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9.5a3 3 0 0 1 3-3z"
            fill={INK}
          />
          <circle cx="16" cy="17" r="7" fill={PAPER} />
          <circle cx="16" cy="17" r="4.4" fill={tone.main} />
          <circle cx="14.6" cy="15.6" r="1.4" fill={PAPER} />
          <rect
            x="23.5"
            y="9.5"
            width="3"
            height="2.4"
            rx="1"
            fill={tone.mid}
          />
        </>
      );
    case "clapper":
      return (
        <>
          <rect x="3" y="12" width="26" height="17" rx="2.6" fill={INK} />
          <path
            d="M3 12l24-7.5 1.4 4.6L4.4 16.6z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 9.8l3.6 4M15 7.8l3.6 4M21.5 5.8l3.6 4"
            stroke={INK}
            strokeWidth="2.4"
          />
          <path d="M13 17.5v7.5l6.5-3.75z" fill={tone.mid} />
        </>
      );
    case "bubble":
      return (
        <>
          <path
            d="M6 4h20a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H14l-6.5 5.5V24H6a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z"
            fill={INK}
            strokeLinejoin="round"
          />
          <circle cx="10" cy="14" r="2.2" fill={PAPER} />
          <circle cx="16" cy="14" r="2.2" fill={tone.mid} />
          <circle cx="22" cy="14" r="2.2" fill={PAPER} />
        </>
      );
    case "gem":
      return (
        <>
          <path
            d="M8.5 4h15l6 8L16 29 2.5 12z"
            fill={INK}
            strokeLinejoin="round"
          />
          <path
            d="M2.5 12h27M11 12l5 17 5-17M8.5 4L11 12l5-8 5 8 2.5-8"
            fill="none"
            stroke={PAPER}
            strokeWidth="1.6"
            strokeLinejoin="round"
            opacity="0.9"
          />
          <path d="M11 12h10l-5 17z" fill={tone.mid} opacity="0.9" />
        </>
      );
    case "brush":
      return (
        <>
          <path
            d="M28.5 3.5c-3 1.2-10.5 8.3-13.6 12.2l2.9 2.9c3.9-3.1 11-10.6 12.2-13.6z"
            fill={INK}
          />
          <path
            d="M13.8 16.8c-3.6-.4-6.7 1.6-7.4 5.4-.4 2-1.4 3.8-3.4 4.8 4.8 1.8 11.4 1.3 13.4-3.4.9-2.2.3-4.7-2.6-6.8z"
            fill={tone.main}
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="25" r="3" fill={INK_SOFT} />
          <circle cx="7.5" cy="8.5" r="2.4" fill={PAPER} />
        </>
      );
    case "number":
      return (
        <>
          <circle cx="16" cy="16" r="14" fill={INK} />
          <circle
            cx="16"
            cy="16"
            r="11"
            fill="none"
            stroke={tone.mid}
            strokeWidth="1.8"
            strokeDasharray="2 2.6"
          />
          <text
            x="16"
            y="16"
            dy="0.36em"
            textAnchor="middle"
            fill={PAPER}
            fontSize="17"
            fontWeight="800"
            fontFamily="inherit"
          >
            {label}
          </text>
        </>
      );
    case "rocket":
      return (
        <>
          <path
            d="M16 2c5 3.5 7.5 9 7 16l-3.5 4h-7L9 18C8.5 11 11 5.5 16 2z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="11.5" r="3" fill={INK_SOFT} />
          <path
            d="M9 15.5l-4.5 4.5v4.5L10 21M23 15.5l4.5 4.5v4.5L22 21"
            fill={INK}
            strokeLinejoin="round"
          />
          <path
            d="M13 23.5c0 2.6 1.3 5 3 6.5 1.7-1.5 3-3.9 3-6.5z"
            fill={tone.main}
          />
        </>
      );
    case "heartSpark":
      return (
        <>
          <path d={HEART} fill={INK} transform="translate(0 4) scale(0.84)" />
          <ellipse
            cx="8.2"
            cy="13"
            rx="2.2"
            ry="1.5"
            fill={PAPER}
            opacity="0.85"
          />
          <path
            d={sparklePath(25.5, 7, 6)}
            fill={tone.mid}
            stroke={INK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </>
      );
    case "star":
      return (
        <>
          <path
            d={starPath(16, 17, 15)}
            fill={INK}
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d={starPath(16, 17.4, 8.4)} fill={tone.mid} />
          <circle cx="12.6" cy="13.2" r="1.5" fill={PAPER} />
        </>
      );
    case "bolt":
      return (
        <>
          <path
            d="M19 1.5L5 18h9.5l-3 12.5L27 13h-9.5l3-11.5z"
            fill={INK}
            stroke={INK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M17.6 6.5L10.4 15.5h5.4"
            {...stroke}
            stroke={tone.mid}
            strokeWidth="2"
          />
        </>
      );
    case "flame":
      return (
        <>
          <path
            d="M16 1.5c1.2 6.5 10 9.5 10 18a10 10 0 0 1-20 0c0-4.4 2.2-7.6 4.6-9.6 0 3 1 5.2 3 6.4-1-6.2.8-10.6 2.4-14.8z"
            fill={INK}
          />
          <path
            d="M16.4 14.5c3.2 3 5.4 5.4 5.4 8.6a5.8 5.8 0 0 1-11.6 0c0-2.2 1-3.6 2.2-4.6 0 2 1 3.2 2.4 3.6-.4-3 .4-5.4 1.6-7.6z"
            fill={tone.mid}
          />
        </>
      );
    case "thumb":
      return (
        <>
          <rect
            x="2.5"
            y="13.5"
            width="6"
            height="15"
            rx="1.6"
            fill={INK_SOFT}
          />
          <path
            d="M11 14l5.2-10.5c2.4 0 4 1.8 3.4 4.4L18.6 13h7.2a3.2 3.2 0 0 1 3.1 3.9l-2 9.2a3.2 3.2 0 0 1-3.1 2.4H11z"
            fill={INK}
            strokeLinejoin="round"
          />
          <circle cx="5.5" cy="24.6" r="1.4" fill={PAPER} />
          <path
            d="M20 18.5h6M19.5 23h5"
            {...stroke}
            stroke={tone.mid}
            strokeWidth="1.8"
          />
        </>
      );
    case "gift":
      return (
        <>
          <rect x="4" y="14" width="24" height="15" rx="2.4" fill={INK} />
          <rect x="2" y="9.5" width="28" height="6" rx="2" fill={INK_SOFT} />
          <rect x="14" y="9.5" width="4" height="19.5" fill={tone.mid} />
          <path
            d="M16 9.5c-2.8-5.6-9-6.4-9-3.2 0 2.6 4.8 3.2 9 3.2zM16 9.5c2.8-5.6 9-6.4 9-3.2 0 2.6-4.8 3.2-9 3.2z"
            fill={tone.main}
            stroke={INK}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </>
      );
    case "group":
      return (
        <>
          <circle cx="6.5" cy="11" r="3.8" fill={INK_SOFT} />
          <path d="M0.5 25c0-4.8 2.6-8 6-8s6 3.2 6 8z" fill={INK_SOFT} />
          <circle cx="25.5" cy="11" r="3.8" fill={INK_SOFT} />
          <path d="M19.5 25c0-4.8 2.6-8 6-8s6 3.2 6 8z" fill={INK_SOFT} />
          <circle
            cx="16"
            cy="10.5"
            r="5"
            fill={INK}
            stroke={PAPER}
            strokeWidth="1.6"
          />
          <path
            d="M6.5 29.5c0-6.2 4.2-10 9.5-10s9.5 3.8 9.5 10z"
            fill={INK}
            stroke={PAPER}
            strokeWidth="1.6"
          />
        </>
      );
    case "ticket":
      return (
        <g transform="rotate(-14 16 16)">
          <path
            d="M2 9h28v5a2.6 2.6 0 0 0 0 5.2V24H2v-4.8A2.6 2.6 0 0 0 2 14z"
            fill={INK}
          />
          <path
            d="M21.5 10.5v12"
            stroke={PAPER}
            strokeWidth="1.6"
            strokeDasharray="1.8 1.8"
          />
          <path d={starPath(11.5, 16.6, 4.6)} fill={tone.mid} />
          <circle cx="26" cy="16.5" r="1.4" fill={PAPER} />
        </g>
      );
    case "planet":
      return (
        <>
          <g transform="rotate(-18 16 16)">
            <ellipse
              cx="16"
              cy="16"
              rx="15"
              ry="5"
              fill="none"
              stroke={tone.deep}
              strokeWidth="2.4"
            />
          </g>
          <circle cx="16" cy="16" r="9.5" fill={INK} />
          <path
            d="M8.5 13.5c3 1.4 9 1.6 15-1"
            {...stroke}
            stroke={INK_SOFT}
            strokeWidth="2.2"
          />
          <g transform="rotate(-18 16 16)">
            <path
              d="M1 16a15 5 0 0 0 30 0"
              fill="none"
              stroke={tone.mid}
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </g>
          <circle cx="12.4" cy="11.6" r="1.7" fill={PAPER} />
        </>
      );
    case "chat":
      return (
        <>
          <path
            d="M12 2.5h15a3 3 0 0 1 3 3V14a3 3 0 0 1-3 3h-.5v4.2L22.3 17H12a3 3 0 0 1-3-3V5.5a3 3 0 0 1 3-3z"
            fill={INK_SOFT}
          />
          <path
            d="M5 10.5h14a3 3 0 0 1 3 3V22a3 3 0 0 1-3 3h-8l-5 4.2V25H5a3 3 0 0 1-3-3v-8.5a3 3 0 0 1 3-3z"
            fill={INK}
            stroke={PAPER}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="7.6" cy="17.8" r="1.6" fill={PAPER} />
          <circle cx="12" cy="17.8" r="1.6" fill={tone.mid} />
          <circle cx="16.4" cy="17.8" r="1.6" fill={PAPER} />
        </>
      );
    case "home":
      return (
        <>
          <path d="M6 14V28.5h20V14L16 5.5z" fill={INK} />
          <path d="M2.5 15.5L16 4l13.5 11.5" {...stroke} strokeWidth="3" />
          <rect
            x="12.8"
            y="19.5"
            width="6.4"
            height="9"
            rx="1.6"
            fill={tone.mid}
          />
          <path
            d={HEART}
            fill={PAPER}
            transform="translate(12.2 10.6) scale(0.24)"
          />
        </>
      );
    case "puzzle":
      return (
        <>
          <path
            d="M5 9h6A3.4 3.4 0 1 1 17 9h6v6a3.4 3.4 0 1 1 0 6v6h-6A3.4 3.4 0 1 0 11 27H5v-6a3.4 3.4 0 1 0 0-6z"
            fill={INK}
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M9 13h5v5H9z"
            fill={tone.mid}
            transform="rotate(45 11.5 15.5)"
          />
          <circle cx="18.5" cy="21.5" r="1.6" fill={PAPER} />
        </>
      );
    case "link":
      return (
        <g transform="rotate(-38 16 16)">
          <rect
            x="1"
            y="11"
            width="17"
            height="10"
            rx="5"
            fill="none"
            stroke={INK}
            strokeWidth="3.6"
          />
          <rect
            x="14"
            y="11"
            width="17"
            height="10"
            rx="5"
            fill="none"
            stroke={PAPER}
            strokeWidth="3.6"
          />
          <path
            d="M14 16a5 5 0 0 1 3.4-4.7"
            fill="none"
            stroke={INK}
            strokeWidth="3.6"
          />
        </g>
      );
    case "globe":
      return (
        <>
          <circle cx="16" cy="16" r="13.5" fill={INK} />
          <path
            d="M8.5 7.6c3.4 0 4.6 2.2 6.8 2.2s2.4 3.2 0 4.4-4.4 0-5.6 2.2-3.4 1.2-3.6-1c-.2-3 .4-5.8 2.4-7.8zM20.5 18c2.6-.6 5.6.6 5.8 2.8-.8 2.6-3 4.6-5.4 5.4-1.6-1.6-2.6-5.6-.4-8.2z"
            fill={tone.mid}
          />
          <ellipse
            cx="16"
            cy="16"
            rx="6"
            ry="13.5"
            fill="none"
            stroke={PAPER}
            strokeWidth="1.5"
            opacity="0.8"
          />
          <path d="M2.5 16h27" stroke={PAPER} strokeWidth="1.5" opacity="0.8" />
        </>
      );
    case "flag":
      return (
        <>
          <path d="M6 3v27" {...stroke} strokeWidth="3" />
          <rect
            x="7"
            y="4"
            width="21"
            height="14"
            rx="1.6"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2"
          />
          {[0, 1, 2].flatMap((row) =>
            [0, 1, 2, 3, 4].map((column) =>
              (row + column) % 2 === 0 ? (
                <rect
                  key={`${row}${column}`}
                  x={8 + column * 3.8}
                  y={5 + row * 4}
                  width="3.8"
                  height="4"
                  fill={INK}
                />
              ) : null,
            ),
          )}
          <circle cx="6" cy="3" r="2" fill={tone.main} />
        </>
      );
    case "cartridge":
      return (
        <>
          <path
            d="M6 2.5h16l4 4V27a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 6 27z"
            fill={INK}
          />
          <rect x="9" y="7" width="14" height="11" rx="1.8" fill={tone.mid} />
          <path d="M12.5 12.5l2.5-2.5 2.5 2.5-2.5 2.5z" fill={PAPER} />
          <path
            d="M10.5 23v4M13.5 23v4M16.5 23v4M19.5 23v4M22.5 23v4"
            stroke={PAPER}
            strokeWidth="1.4"
            opacity="0.8"
          />
        </>
      );
    case "arcade":
      return (
        <>
          <path d="M8 2.5h16l2 6V30H6V8.5z" fill={INK} />
          <rect x="9.5" y="7" width="13" height="10" rx="1.6" fill={tone.mid} />
          <rect x="13" y="10" width="2.4" height="2.4" fill={INK} />
          <rect x="17" y="12.6" width="2.4" height="2.4" fill={PAPER} />
          <path d="M6 20h20" stroke={INK_SOFT} strokeWidth="2" />
          <circle cx="11.5" cy="24" r="2" fill={PAPER} />
          <circle cx="18.5" cy="24" r="1.5" fill={tone.main} />
          <circle cx="22.5" cy="24" r="1.5" fill={PAPER} />
        </>
      );
    case "gauge":
      return (
        <>
          <path d="M3 22a13 13 0 0 1 26 0" {...stroke} strokeWidth="4.4" />
          <path
            d="M20.6 9.8A13 13 0 0 1 29 22"
            {...stroke}
            stroke={tone.main}
            strokeWidth="4.4"
          />
          <path d="M16 22L23.5 12.5" {...stroke} strokeWidth="2.8" />
          <circle cx="16" cy="22" r="3.2" fill={INK} />
          <rect
            x="5"
            y="25.5"
            width="22"
            height="3.6"
            rx="1.6"
            fill={INK_SOFT}
          />
        </>
      );
    case "gavel":
      return (
        <>
          <rect
            x="3"
            y="25"
            width="16"
            height="4.4"
            rx="1.6"
            fill={tone.main}
          />
          <path d="M15.5 13.5L27.5 25.5" {...stroke} strokeWidth="3.6" />
          <g transform="rotate(-45 13.5 11.5)">
            <rect x="5.5" y="6.5" width="16" height="10" rx="2.4" fill={INK} />
            <rect x="8.4" y="6.5" width="2.2" height="10" fill={PAPER} />
            <rect x="16.4" y="6.5" width="2.2" height="10" fill={PAPER} />
          </g>
        </>
      );
    case "compass":
      return (
        <>
          <circle cx="16" cy="16" r="13.5" fill={INK} />
          <circle cx="16" cy="16" r="10" fill={PAPER} />
          <path d="M16 6.5l3.6 9.5h-7.2z" fill={tone.main} />
          <path d="M16 25.5l-3.6-9.5h7.2z" fill={INK_SOFT} />
          <circle cx="16" cy="16" r="1.8" fill={INK} />
          <path
            d="M16 2v2.4M30 16h-2.4M16 30v-2.4M2 16h2.4"
            stroke={PAPER}
            strokeWidth="1.8"
          />
        </>
      );
    case "backpack":
      return (
        <>
          <path d="M12 6a4 4 0 0 1 8 0" {...stroke} strokeWidth="2.6" />
          <path
            d="M6.5 13a9.5 9.5 0 0 1 19 0v14a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3z"
            fill={INK}
          />
          <path d="M6.5 14.5h19" stroke={INK_SOFT} strokeWidth="2" />
          <rect
            x="10"
            y="18.5"
            width="12"
            height="8.5"
            rx="2"
            fill={tone.mid}
          />
          <path d="M13 22h6" {...stroke} strokeWidth="2" />
        </>
      );
    case "mountain":
      return (
        <>
          <path d="M1 29L11 11.5l5 7.2 4.4-6.6L31 29z" fill={INK} />
          <path d="M8.4 16L11 11.5l2.8 4-2.8-1.2z" fill={PAPER} />
          <path d="M20.4 12.1V2.5" {...stroke} strokeWidth="2.2" />
          <path d="M20.4 2.5h7.4l-2 2.6 2 2.6h-7.4z" fill={tone.main} />
        </>
      );
    case "infinity":
      return (
        <>
          <path d={INFINITY} {...stroke} strokeWidth="4.6" />
          <path d={INFINITY} {...stroke} stroke={tone.mid} strokeWidth="1.6" />
        </>
      );
    case "clock":
      return (
        <>
          <circle cx="16" cy="16" r="13.8" fill={INK} />
          <circle cx="16" cy="16" r="10.6" fill={PAPER} />
          <path
            d="M16 7.4v1.8M24.6 16h-1.8M16 24.6v-1.8M7.4 16h1.8"
            stroke={tone.deep}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path d="M16 10v6l4.6 2.8" {...stroke} strokeWidth="2.6" />
          <circle cx="16" cy="16" r="1.8" fill={tone.main} />
        </>
      );
    case "moon":
      return (
        <>
          <path
            d="M20 3a12.5 12.5 0 1 0 9 21.5A10.5 10.5 0 0 1 20 3z"
            fill={INK}
          />
          <circle cx="11" cy="20" r="1.8" fill={INK_SOFT} />
          <circle cx="15" cy="12" r="1.2" fill={INK_SOFT} />
          <path d={sparklePath(25.5, 9, 3.6)} fill={tone.mid} />
          <path d={sparklePath(28, 17, 2.4)} fill={PAPER} />
        </>
      );
    case "sun":
      return (
        <>
          {SUN_RAYS.map((d) => (
            <path key={d} d={d} {...stroke} strokeWidth="2.8" />
          ))}
          <circle
            cx="16"
            cy="16"
            r="7.4"
            fill={tone.mid}
            stroke={INK}
            strokeWidth="2.6"
          />
          <circle cx="13.6" cy="13.6" r="1.6" fill={PAPER} />
        </>
      );
    case "sunpath":
      return (
        <>
          <g transform="rotate(-24 16 16)">
            <ellipse
              cx="16"
              cy="16"
              rx="14"
              ry="7.5"
              fill="none"
              stroke={INK}
              strokeWidth="2.2"
              strokeDasharray="3 2.4"
            />
          </g>
          <circle
            cx="16"
            cy="16"
            r="5.8"
            fill={tone.main}
            stroke={INK}
            strokeWidth="2.2"
          />
          <circle cx="27.4" cy="9.4" r="3.4" fill={INK} />
          <circle cx="26.6" cy="8.6" r="1" fill={PAPER} />
        </>
      );
    case "paper":
      return (
        <>
          <path
            d="M7 2.5h12l7.5 7.5V28a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4.5a2 2 0 0 1 2-2z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M19 2.5V10h7.5z"
            fill={tone.mid}
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M9.5 15.5h12M9.5 20h12M9.5 24.5h7"
            {...stroke}
            stroke={INK_SOFT}
            strokeWidth="2.2"
          />
        </>
      );
    case "inkwell":
      return (
        <>
          <path
            d="M8 15h14l2.5 4v8.5a2.5 2.5 0 0 1-2.5 2.5H8a2.5 2.5 0 0 1-2.5-2.5V19z"
            fill={INK}
          />
          <rect x="10" y="11" width="10" height="4.4" rx="1" fill={INK_SOFT} />
          <rect
            x="8.5"
            y="20.5"
            width="13"
            height="5"
            rx="1.2"
            fill={tone.mid}
          />
          <path
            d="M17 13.5C19 7 24 3 30.5 1.5c-1 6-4.6 10.4-11 12.8z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M19.5 14.3L23.8 8" stroke={INK} strokeWidth="1.4" />
        </>
      );
    case "book":
      return (
        <>
          <path
            d="M2 26c5-1.2 10-1 14 2 4-3 9-3.2 14-2v3c-5-1-10-.8-14 2-4-2.8-9-3-14-2z"
            fill={INK}
          />
          <path
            d="M16 7.5C12 4.5 7 4.2 2 5.2v20.6c5-1 10-.8 14 2.2z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M16 7.5c4-3 9-3.3 14-2.3v20.6c-5-1-10-.8-14 2.2z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M5.5 11c2.6-.4 5-.2 7 .6M5.5 15.5c2.6-.4 5-.2 7 .6M19.5 11.6c2-.8 4.4-1 7-.6M19.5 16.1c2-.8 4.4-1 7-.6"
            {...stroke}
            stroke={tone.deep}
            strokeWidth="1.8"
          />
        </>
      );
    case "laurel":
      return (
        <>
          <g transform="translate(1 -3.5) scale(0.3)">
            <Laurel fill={INK} edge={INK} />
          </g>
          <path
            d={starPath(16, 15, 6.6)}
            fill={tone.mid}
            stroke={INK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </>
      );
    case "bookmark":
      return (
        <>
          <path
            d="M8.5 2.5h15v27l-7.5-6.5-7.5 6.5z"
            fill={INK}
            strokeLinejoin="round"
          />
          <path d="M8.5 2.5h15v3.4h-15z" fill={INK_SOFT} />
          <path d={starPath(16, 13.4, 5)} fill={tone.mid} />
        </>
      );
    case "cards":
      return (
        <>
          <rect
            x="10"
            y="2.5"
            width="19"
            height="14"
            rx="2.6"
            fill={INK_SOFT}
            transform="rotate(10 19.5 9.5)"
          />
          <rect
            x="6.5"
            y="8"
            width="19"
            height="14"
            rx="2.6"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2"
          />
          <rect x="3" y="14.5" width="19" height="14" rx="2.6" fill={INK} />
          <path
            d="M7 20h11M7 24h7"
            {...stroke}
            stroke={tone.mid}
            strokeWidth="2"
          />
        </>
      );
    case "podium":
      return (
        <>
          <rect
            x="2"
            y="17"
            width="9.5"
            height="12.5"
            rx="1.4"
            fill={INK_SOFT}
          />
          <rect
            x="20.5"
            y="20.5"
            width="9.5"
            height="9"
            rx="1.4"
            fill={INK_SOFT}
          />
          <rect x="11" y="11.5" width="10" height="18" rx="1.4" fill={INK} />
          <path
            d={starPath(16, 6.4, 5)}
            fill={tone.mid}
            stroke={INK}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M14.4 17.2l1.8-1.4V23"
            {...stroke}
            stroke={PAPER}
            strokeWidth="1.8"
          />
        </>
      );
    case "sTile":
      return (
        <>
          <rect
            x="3"
            y="3"
            width="26"
            height="26"
            rx="6.5"
            fill={tone.main}
            stroke={INK}
            strokeWidth="2.6"
          />
          <text
            x="16"
            y="16.5"
            dy="0.36em"
            textAnchor="middle"
            fill={INK}
            fontSize="19"
            fontWeight="900"
            fontFamily="inherit"
          >
            S
          </text>
        </>
      );
    case "bingoBall":
      return (
        <>
          <circle cx="16" cy="16" r="13.5" fill={INK} />
          <circle
            cx="16"
            cy="16"
            r="10.6"
            fill="none"
            stroke={tone.mid}
            strokeWidth="1.6"
          />
          <circle cx="16" cy="16" r="8" fill={PAPER} />
          <text
            x="16"
            y="16"
            dy="0.36em"
            textAnchor="middle"
            fill={INK}
            fontSize="9.5"
            fontWeight="800"
            fontFamily="inherit"
          >
            75
          </text>
          <path
            d="M6.6 10a11 11 0 0 1 5-4.6"
            {...stroke}
            stroke={PAPER}
            strokeWidth="1.8"
            opacity="0.6"
          />
        </>
      );
    case "envelope":
      return (
        <>
          <rect
            x="2"
            y="7.5"
            width="28"
            height="19"
            rx="2.6"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
          />
          <path d="M3 9l13 10 13-10" {...stroke} strokeWidth="2.4" />
          <circle
            cx="16"
            cy="19"
            r="4.2"
            fill={tone.main}
            stroke={INK}
            strokeWidth="1.8"
          />
          <path d={starPath(16, 19.3, 2.4)} fill={PAPER} />
        </>
      );
    case "photo":
      return (
        <g transform="rotate(-8 16 16)">
          <rect
            x="5"
            y="2.5"
            width="22"
            height="27"
            rx="2"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
          />
          <rect x="8" y="5.5" width="16" height="15" rx="1" fill={INK} />
          <circle cx="19.5" cy="9.8" r="2.2" fill={tone.mid} />
          <path d="M8 20.5l5-6 4 4 3-3 4 5z" fill={PAPER} opacity="0.9" />
        </g>
      );
    case "photos":
      return (
        <>
          <rect
            x="9"
            y="2"
            width="20"
            height="21"
            rx="2"
            fill={INK_SOFT}
            transform="rotate(10 19 12.5)"
          />
          <rect
            x="3"
            y="8"
            width="20"
            height="21.5"
            rx="2"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.2"
          />
          <rect x="6" y="11" width="14" height="12" rx="1" fill={INK} />
          <circle cx="16.4" cy="14.4" r="1.9" fill={tone.mid} />
          <path
            d="M6 23l4.4-5 3.4 3.2 2.6-2.4 3.6 4.2z"
            fill={PAPER}
            opacity="0.9"
          />
        </>
      );
    case "easel":
      return (
        <>
          <path
            d="M9 30.5L13.5 19M23 30.5L18.5 19M16 24v6.5"
            {...stroke}
            strokeWidth="2.6"
          />
          <rect
            x="3.5"
            y="3.5"
            width="25"
            height="17"
            rx="1.6"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
          />
          <circle cx="10.5" cy="9.5" r="2.8" fill={tone.main} />
          <path d="M5.5 18.5l6-4.6 4 2.8 4.4-4.2 6.6 6z" fill={tone.mid} />
          <rect x="14" y="1.5" width="4" height="3" rx="1" fill={INK} />
        </>
      );
    case "play":
      return (
        <>
          <circle cx="16" cy="16" r="14" fill={INK} />
          <circle
            cx="16"
            cy="16"
            r="10.8"
            fill="none"
            stroke={tone.mid}
            strokeWidth="1.8"
          />
          <path
            d="M12.8 9.6v12.8l10-6.4z"
            fill={PAPER}
            strokeLinejoin="round"
          />
        </>
      );
    case "film":
      return (
        <g transform="rotate(-10 16 16)">
          <rect x="1.5" y="6" width="29" height="20" rx="2.2" fill={INK} />
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <rect
                x={3.6 + i * 5.4}
                y="7.8"
                width="3"
                height="2.4"
                rx="0.6"
                fill={PAPER}
              />
              <rect
                x={3.6 + i * 5.4}
                y="21.8"
                width="3"
                height="2.4"
                rx="0.6"
                fill={PAPER}
              />
            </g>
          ))}
          <rect
            x="4.5"
            y="11.8"
            width="10.4"
            height="8.4"
            rx="1"
            fill={tone.mid}
          />
          <rect
            x="17.1"
            y="11.8"
            width="10.4"
            height="8.4"
            rx="1"
            fill={PAPER}
          />
        </g>
      );
    case "popcorn":
      return (
        <>
          {POPCORN.map(([x, y, r]) => (
            <circle
              key={`${x}-${y}`}
              cx={x}
              cy={y}
              r={r}
              fill={PAPER}
              stroke={INK}
              strokeWidth="1.6"
            />
          ))}
          <path
            d="M5.5 13.5h21l-2.6 16H8.1z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M11.2 14l1.1 15M16 14v15M20.8 14l-1.1 15"
            stroke={tone.main}
            strokeWidth="2.6"
          />
        </>
      );
    case "quote":
      return (
        <>
          <circle cx="9" cy="13" r="5.6" fill={INK} />
          <path
            d="M14.4 13.5c0 7-4 11.5-9.6 13"
            {...stroke}
            strokeWidth="3.4"
          />
          <circle cx="23" cy="13" r="5.6" fill={tone.deep} />
          <path
            d="M28.4 13.5c0 7-4 11.5-9.6 13"
            {...stroke}
            stroke={tone.deep}
            strokeWidth="3.4"
          />
          <circle cx="7.4" cy="11.4" r="1.5" fill={PAPER} />
        </>
      );
    case "mic":
      return (
        <>
          <path d="M6 14a10 10 0 0 0 20 0" {...stroke} strokeWidth="2.6" />
          <path d="M16 24v5M10.5 29.5h11" {...stroke} strokeWidth="2.8" />
          <rect x="10" y="2" width="12" height="18" rx="6" fill={INK} />
          <path
            d="M12.5 8h7M12.5 12h7"
            stroke={PAPER}
            strokeWidth="1.4"
            opacity="0.7"
          />
          <rect x="12" y="15" width="8" height="2.6" rx="1.2" fill={tone.mid} />
        </>
      );
    case "gems":
      return (
        <>
          <path
            d={GEM}
            fill={INK_SOFT}
            transform="translate(-1 12) scale(0.56)"
          />
          <path
            d={GEM}
            fill={INK_SOFT}
            transform="translate(15 12) scale(0.56)"
          />
          <path d={GEM} fill={INK} transform="translate(4.8 1) scale(0.7)" />
          <path d="M12.5 9.4h7l-3.5 11.9z" fill={tone.mid} opacity="0.95" />
          <path d={sparklePath(27, 5, 3)} fill={PAPER} />
        </>
      );
    case "chest":
      return (
        <>
          <path
            d="M3 14v-3a7 7 0 0 1 7-7h12a7 7 0 0 1 7 7v3z"
            fill={INK_SOFT}
          />
          <rect x="3" y="14" width="26" height="15" rx="2.2" fill={INK} />
          <rect x="8.5" y="4.4" width="2.6" height="24.6" fill={tone.main} />
          <rect x="20.9" y="4.4" width="2.6" height="24.6" fill={tone.main} />
          <rect
            x="13.4"
            y="11.6"
            width="5.2"
            height="6.6"
            rx="1.2"
            fill={PAPER}
          />
          <circle cx="16" cy="14.6" r="1" fill={INK} />
        </>
      );
    case "target":
      return (
        <>
          <circle cx="15" cy="17" r="13" fill={INK} />
          <circle cx="15" cy="17" r="9.4" fill={PAPER} />
          <circle cx="15" cy="17" r="6" fill={tone.main} />
          <circle cx="15" cy="17" r="2.6" fill={INK} />
          <path d="M15 17L28 4" {...stroke} strokeWidth="2.6" />
          <path d="M23.5 3h5.5v5.5" {...stroke} strokeWidth="2.4" />
        </>
      );
    case "checklist":
      return (
        <>
          <rect
            x="4.5"
            y="4"
            width="23"
            height="26"
            rx="3"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
          />
          <rect x="10.5" y="1.5" width="11" height="5.4" rx="2" fill={INK} />
          {[12, 18, 24].map((y) => (
            <g key={y}>
              <path
                d={`M8.5 ${y}l2.2 2.2 3.6-3.8`}
                {...stroke}
                stroke={tone.deep}
                strokeWidth="2.4"
              />
              <path
                d={`M17 ${y + 0.6}h6.5`}
                {...stroke}
                stroke={INK_SOFT}
                strokeWidth="2"
              />
            </g>
          ))}
        </>
      );
    case "bag":
      return (
        <>
          <path d="M11 10V8a5 5 0 0 1 10 0v2" {...stroke} strokeWidth="2.6" />
          <path
            d="M5.5 10h21l-1.6 17.2a2.5 2.5 0 0 1-2.5 2.3H9.6a2.5 2.5 0 0 1-2.5-2.3z"
            fill={INK}
          />
          <path d="M9 13.5h14" stroke={tone.mid} strokeWidth="2.4" />
          <circle cx="11" cy="13.5" r="1.8" fill={PAPER} />
          <circle cx="21" cy="13.5" r="1.8" fill={PAPER} />
          <path d={sparklePath(16, 21.5, 4.2)} fill={PAPER} />
        </>
      );
    case "frameRing":
      return (
        <>
          <circle cx="16" cy="16.5" r="12.5" fill={tone.mid} />
          <circle cx="16" cy="16.5" r="8.6" fill={INK} />
          <circle cx="16" cy="13.8" r="3.1" fill={PAPER} />
          <path d="M10.4 22.2a6 6 0 0 1 11.2 0" fill={PAPER} />
          <circle
            cx="16"
            cy="4"
            r="2.3"
            fill={PAPER}
            stroke={INK}
            strokeWidth="1.6"
          />
          <circle
            cx="27"
            cy="21"
            r="1.9"
            fill={PAPER}
            stroke={INK}
            strokeWidth="1.6"
          />
          <circle
            cx="5"
            cy="21"
            r="1.9"
            fill={PAPER}
            stroke={INK}
            strokeWidth="1.6"
          />
        </>
      );
    case "plug":
      return (
        <>
          <path d="M11.5 2.5v6M20.5 2.5v6" {...stroke} strokeWidth="3" />
          <path d="M7 8.5h18v5.5a9 9 0 0 1-18 0z" fill={INK} />
          <path d="M16 23v6.5" {...stroke} strokeWidth="3" />
          <path
            d="M14.6 11.5l-3 5h4.4l-1.6 4.8 5-6.3h-4.2l1.6-3.5z"
            fill={tone.mid}
          />
        </>
      );
    case "box":
      return (
        <>
          <path d="M16 3l13 6.5v13L16 29 3 22.5v-13z" fill={INK} />
          <path
            d="M3 9.5L16 16l13-6.5"
            {...stroke}
            stroke={INK_SOFT}
            strokeWidth="2"
          />
          <path d="M16 16v13" stroke={INK_SOFT} strokeWidth="2" />
          <path
            d="M9.5 6.2l13 6.5v4.6"
            {...stroke}
            stroke={tone.mid}
            strokeWidth="2.6"
          />
          <path
            d="M8 19.5l3 1.5"
            {...stroke}
            stroke={PAPER}
            strokeWidth="2.2"
          />
        </>
      );
    case "code":
      return (
        <>
          <rect x="2.5" y="4.5" width="27" height="23" rx="3.5" fill={INK} />
          <path d="M2.5 10h27" stroke={INK_SOFT} strokeWidth="2" />
          <circle cx="6.5" cy="7.3" r="1.1" fill={tone.mid} />
          <circle cx="10" cy="7.3" r="1.1" fill={PAPER} />
          <path
            d="M11 15l-4 3.6 4 3.6"
            {...stroke}
            stroke={PAPER}
            strokeWidth="2.4"
          />
          <path
            d="M21 15l4 3.6-4 3.6"
            {...stroke}
            stroke={PAPER}
            strokeWidth="2.4"
          />
          <path
            d="M17.6 13.6l-3.2 10"
            {...stroke}
            stroke={tone.mid}
            strokeWidth="2.4"
          />
        </>
      );
    case "key":
      return (
        <>
          <circle cx="11" cy="11" r="8.5" fill={INK} />
          <circle cx="9.2" cy="9.2" r="2.8" fill={PAPER} />
          <path d="M17 17l11.5 11.5" {...stroke} strokeWidth="3.6" />
          <path
            d="M23.5 23.5l3-3M20.5 20.5l2.5-2.5"
            {...stroke}
            strokeWidth="3"
          />
          <path
            d="M16.6 16.6l11.6 11.6"
            stroke={tone.mid}
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </>
      );
    case "idCard":
      return (
        <>
          <rect
            x="2"
            y="6"
            width="28"
            height="20"
            rx="3.5"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
          />
          <circle cx="10.5" cy="14" r="3.3" fill={INK} />
          <path d="M5.5 22.5a5 5 0 0 1 10 0z" fill={INK} />
          <path
            d="M19 12.5h7M19 17h7M19 21.5h4.5"
            {...stroke}
            stroke={INK_SOFT}
            strokeWidth="2.2"
          />
          <circle
            cx="26.5"
            cy="6"
            r="3.6"
            fill={tone.mid}
            stroke={INK}
            strokeWidth="1.8"
          />
          <path
            d="M24.9 6l1.1 1.1 2-2.2"
            {...stroke}
            stroke={PAPER}
            strokeWidth="1.4"
          />
        </>
      );
    case "folder":
      return (
        <>
          <path
            d="M3 8a3 3 0 0 1 3-3h6.5l3 3.5H26a3 3 0 0 1 3 3V12H3z"
            fill={INK_SOFT}
          />
          <rect x="3" y="11" width="26" height="17" rx="3" fill={INK} />
          <rect
            x="7.5"
            y="15"
            width="8"
            height="2.6"
            rx="1.3"
            fill={tone.mid}
          />
          <rect
            x="7.5"
            y="20.2"
            width="13"
            height="2.6"
            rx="1.3"
            fill={PAPER}
            opacity="0.85"
          />
        </>
      );
    case "owl":
      return (
        <>
          <path d="M5 6l4.5 3.2h13L27 6l-1 12a10 10 0 0 1-20 0z" fill={INK} />
          <circle cx="11.2" cy="15.5" r="4.4" fill={PAPER} />
          <circle cx="20.8" cy="15.5" r="4.4" fill={PAPER} />
          <circle cx="11.6" cy="15.8" r="2" fill={INK} />
          <circle cx="20.4" cy="15.8" r="2" fill={INK} />
          <path d="M16 18.5l-1.8 2.6h3.6z" fill={tone.mid} />
          <path d="M11 25.5h10" {...stroke} stroke={INK_SOFT} strokeWidth="2" />
          <path
            d="M26.5 2.5a4 4 0 1 0 3 6 3.2 3.2 0 0 1-3-6z"
            fill={tone.mid}
          />
        </>
      );
    case "mystery":
      return (
        <>
          <circle cx="16" cy="16" r="13.5" fill={INK} />
          <path
            d="M11.6 12.2a4.6 4.6 0 0 1 8.9 1.4c0 3-3.9 3.6-4.4 6.4"
            {...stroke}
            stroke={PAPER}
            strokeWidth="3"
          />
          <circle cx="16" cy="24.4" r="1.9" fill={PAPER} />
          <path d={sparklePath(25.5, 6.5, 3.6)} fill={tone.mid} />
        </>
      );
  }
}

/** Where the sparkles sit, per frame: on the outer ring's shoulders. */
const SPARKLES: Record<BadgeFrame, readonly [number, number, number][]> = {
  heart: [
    [80, 22, 7],
    [18, 30, 4.8],
    [70, 66, 4],
  ],
  pentagon: [
    [76, 30, 7],
    [22, 44, 4.8],
    [66, 80, 4],
  ],
  flower: [
    [78, 24, 7],
    [20, 40, 4.8],
    [70, 78, 4],
  ],
  diamond: [
    [70, 26, 7],
    [26, 44, 4.8],
    [62, 76, 4],
  ],
  hexagon: [
    [76, 26, 7],
    [20, 42, 4.8],
    [70, 76, 4],
  ],
  shield: [
    [76, 22, 7],
    [20, 30, 4.8],
    [68, 74, 4],
  ],
  seal: [
    [78, 24, 7],
    [20, 40, 4.8],
    [70, 78, 4],
  ],
  star: [
    [76, 34, 6],
    [24, 34, 4.4],
    [70, 84, 3.6],
  ],
};

/** The picture's size inside the face, in viewBox units. */
const PICTURE_SIZE: Record<BadgeFrame, number> = {
  heart: 34,
  pentagon: 38,
  flower: 40,
  diamond: 34,
  hexagon: 40,
  shield: 36,
  seal: 40,
  star: 30,
};

/** Gold rays behind the top of a ladder, from the sticker's middle. */
const RAYS = Array.from({ length: 16 }, (_, i) => {
  const at = (degrees: number, r: number) => {
    const angle = (degrees * Math.PI) / 180;
    return `${(C + Math.cos(angle) * r).toFixed(2)} ${(47 + Math.sin(angle) * r).toFixed(2)}`;
  };
  const middle = -90 + (360 / 16) * i;
  return `M${at(middle - 6, 28)}L${at(middle - 1.4, 49)}L${at(middle + 1.4, 49)}L${at(middle + 6, 28)}Z`;
});

/** The stars over a rung: one from the second tier, three from the third. */
function tierStars(
  tier: number,
): readonly (readonly [number, number, number])[] {
  if (tier < 2) return [];
  if (tier === 2) return [[C, 7, 7.4]];
  return [
    [C - 14, 10.5, 5.2],
    [C + 14, 10.5, 5.2],
    [C, 6.6, 7.6],
  ];
}

/** The ribbon with a rung's number, over the foot of the sticker. */
function Ribbon({ text, tone }: { text: string; tone: Palette }) {
  const width = Math.max(26, text.length * 6.2 + 13);
  const left = C - width / 2;
  const right = C + width / 2;
  return (
    <g>
      <path
        d={`M${left + 2} 83.5H${left - 7.5}l3 5.6-3 5.6H${left + 2}z`}
        fill={tone.deep}
      />
      <path
        d={`M${right - 2} 83.5H${right + 7.5}l-3 5.6 3 5.6H${right - 2}z`}
        fill={tone.deep}
      />
      <rect
        x={left}
        y="79"
        width={width}
        height="12.6"
        rx="3"
        fill={INK}
        stroke={tone.mid}
        strokeWidth="1.4"
      />
      <text
        x={C}
        y="85.3"
        dy="0.35em"
        textAnchor="middle"
        fill={PAPER}
        fontSize="9.6"
        fontWeight="800"
        fontFamily="inherit"
        letterSpacing="0.2"
      >
        {text}
      </text>
    </g>
  );
}

export function BadgeArt({
  badge,
  size,
  locked = false,
  label,
  className,
}: {
  badge: Pick<
    BadgeDefinition,
    "frame" | "tone" | "picture" | "label" | "tier" | "banner"
  >;
  /** CSS pixels, square. */
  size: number;
  /** Not earned yet: grey, faded, with a lock. */
  locked?: boolean;
  /** For assistive technology; without one the art is decorative. */
  label?: string;
  className?: string;
}) {
  const tone = TONES[badge.tone];
  const frame = FRAME_PATHS[badge.frame];
  const centre = FACE_CENTRE[badge.frame];
  const box = PICTURE_SIZE[badge.frame];
  const lip = 3.2;
  const tier = badge.tier ?? 0;
  // A rung leaves room around the sticker for its ribbon and its gold.
  const ladder = tier > 0 || badge.banner !== undefined;
  return (
    <span
      className={cn("relative inline-block flex-none", className)}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        className={cn(
          "block overflow-visible",
          locked && "opacity-55 grayscale",
        )}
      >
        {tier >= 5 ? (
          <g fill={GOLD.main}>
            {RAYS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        ) : null}
        {tier >= 4 ? <Laurel fill={GOLD.main} edge={GOLD.deep} /> : null}
        <g
          transform={
            ladder
              ? "translate(50 47) scale(0.78) translate(-50 -50)"
              : "translate(50 49) scale(0.94) translate(-50 -50)"
          }
        >
          {/* The sticker's edge: a darker copy under the outer ring. */}
          <path
            d={frame}
            fill={tone.deep}
            stroke={tone.deep}
            strokeWidth="3"
            strokeLinejoin="round"
            transform={ringTransform(1, centre, lip)}
          />
          {RINGS.map((ring, index) => (
            <g key={ring.colour}>
              {index > 0 ? (
                <path
                  d={frame}
                  fill={tone.deep}
                  opacity={index === 1 ? 0.45 : 0.7}
                  transform={ringTransform(
                    ring.scale,
                    centre,
                    lip * ring.scale,
                  )}
                />
              ) : null}
              <path
                d={frame}
                fill={tone[ring.colour]}
                stroke={index === 0 ? tone.deep : "none"}
                strokeOpacity={index === 0 ? 0.35 : undefined}
                strokeWidth={index === 0 ? 1.5 : undefined}
                strokeLinejoin="round"
                transform={ringTransform(ring.scale, centre)}
              />
            </g>
          ))}
          {/* Light from the top left on the face. */}
          <ellipse
            cx={C - 10}
            cy={centre - 16}
            rx="9"
            ry="4.5"
            fill={PAPER}
            opacity="0.28"
            transform={`rotate(-28 ${C - 10} ${centre - 16})`}
          />
          <g
            transform={`translate(${C - box / 2} ${centre - box / 2}) scale(${box / 32})`}
          >
            {picture(badge.picture, tone, badge.label)}
          </g>
          {SPARKLES[badge.frame].map(([x, y, s]) => (
            <Sparkle key={`${x}-${y}`} x={x} y={y} size={s} />
          ))}
        </g>
        {tierStars(tier).map(([x, y, r]) => (
          <path
            key={`${x}-${y}`}
            d={starPath(x, y, r)}
            fill={GOLD.main}
            stroke={GOLD.deep}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        ))}
        {badge.banner ? <Ribbon text={badge.banner} tone={tone} /> : null}
      </svg>
      {locked ? (
        <span
          className="absolute right-0 bottom-0 grid place-items-center rounded-full border border-line bg-raised text-muted"
          style={{
            width: Math.max(14, size * 0.32),
            height: Math.max(14, size * 0.32),
          }}
        >
          <Lock size={Math.max(8, size * 0.17)} strokeWidth={2.4} aria-hidden />
        </span>
      ) : null}
    </span>
  );
}

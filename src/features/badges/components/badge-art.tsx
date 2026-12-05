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
 * for time), three rings of one colour family each with a darker lip under
 * it, a small flat picture in the middle and a few sparkles.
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
};

export function BadgeArt({
  badge,
  size,
  locked = false,
  label,
  className,
}: {
  badge: Pick<BadgeDefinition, "frame" | "tone" | "picture" | "label">;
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
        <g transform="translate(50 49) scale(0.94) translate(-50 -50)">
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

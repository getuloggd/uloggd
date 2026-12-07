import { useId, type ReactNode } from "react";
import { cn } from "@/shared/utils/utils";
import type { FrameSlug } from "@/features/shop/shop-types";

/**
 * The avatar frames' art (shop phase 2, docs/architecture/shop.md). Each is
 * drawn on a 200 by 200 board whose middle 144 is the avatar, so the frame
 * box is the avatar's box grown by 19.44% on every side (`FRAME_INSET`):
 * it spills over the avatar and never changes a layout.
 *
 * A frame is a still drawing, its base, plus the parts that move, each its
 * own element moved whole by `transform` or `opacity` (the `frame-*`
 * keyframes in styles/motion.css), so the compositor runs them without
 * painting again. Every part is drawn in its place in the first frame and
 * no step takes it under 40% of its opacity: a still frame (`motion`
 * "still", or reduced motion) is the composition itself. A frame is the same
 * drawing at every size: a simpler one under 32px read as a different, poorer
 * frame in the lists, and the owner wanted the whole frame everywhere.
 */

export type FrameMotion = "ambient" | "hover" | "still";

/** How far the frame box reaches past the avatar's on each side. */
export const FRAME_INSET = "-inset-[19.44%]";

type Part = {
  /** Centre and size on the 200 board. */
  x: number;
  y: number;
  size: number;
  body: (u: string) => ReactNode;
  /** The animation, written out so Tailwind finds it. */
  motion: string;
};

type Layer = {
  body: (u: string) => ReactNode;
  motion: string;
  /** Drawn under the base (a halo, flames behind the ring). */
  under?: boolean;
};

type FrameArt = {
  defs?: (u: string) => ReactNode;
  base: (u: string) => ReactNode;
  layers?: Layer[];
  parts?: Part[];
};

const point = (r: number, degrees: number) => {
  const t = (degrees * Math.PI) / 180;
  return [100 + r * Math.sin(t), 100 - r * Math.cos(t)] as const;
};

const round = (n: number) => Math.round(n * 100) / 100;

const SPARKLE =
  "M0 -6 C.9 -1.2 1.2 -.9 6 0 C1.2 .9 .9 1.2 0 6 C-.9 1.2 -1.2 .9 -6 0 C-1.2 -.9 -.9 -1.2 0 -6Z";

function sparkle(
  x: number,
  y: number,
  scale: number,
  colour: string,
  motion: string,
): Part {
  return {
    x,
    y,
    size: 12 * scale,
    motion,
    body: () => (
      <path d={SPARKLE} fill={colour} transform={`scale(${scale})`} />
    ),
  };
}

/** A short arc at the top of a ring, bright in its middle: the glint. */
function glint(u: string, r: number, width: number) {
  const [x1, y1] = point(r, -14);
  const [x2, y2] = point(r, 14);
  return (
    <>
      <defs>
        <linearGradient
          id={`${u}-glint`}
          gradientUnits="userSpaceOnUse"
          x1={round(x1)}
          y1={round(y1)}
          x2={round(x2)}
          y2={round(y2)}
        >
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".95" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={`M${round(x1)} ${round(y1)} A${r} ${r} 0 0 1 ${round(x2)} ${round(y2)}`}
        fill="none"
        stroke={`url(#${u}-glint)`}
        strokeWidth={width}
        strokeLinecap="round"
      />
    </>
  );
}

function Gold({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#fff4c7" />
      <stop offset=".28" stopColor="#f2c14e" />
      <stop offset=".55" stopColor="#b07d1c" />
      <stop offset=".8" stopColor="#f7d675" />
      <stop offset="1" stopColor="#8a5c12" />
    </linearGradient>
  );
}

function Halo({
  id,
  colour,
  at = 0.66,
}: {
  id: string;
  colour: string;
  at?: number;
}) {
  return (
    <radialGradient id={id}>
      <stop offset={at} stopColor={colour} stopOpacity="0" />
      <stop offset={at + 0.15} stopColor={colour} stopOpacity=".42" />
      <stop offset="1" stopColor={colour} stopOpacity="0" />
    </radialGradient>
  );
}

const ring = (r: number, stroke: string, width: number, opacity?: number) => (
  <circle
    cx="100"
    cy="100"
    r={r}
    fill="none"
    stroke={stroke}
    strokeWidth={width}
    opacity={opacity}
  />
);

/* ---------------------------------------------------------------- Ruby */

function Crown({
  u,
  x,
  y,
  rotate,
  scale,
}: {
  u: string;
  x: number;
  y: number;
  rotate: number;
  scale: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`}>
      <path
        d="M-27 7 L-31 -17 L-15 -5 L0 -27 L15 -5 L31 -17 L27 7Z"
        fill={`url(#${u}-gold)`}
        stroke="#6b470f"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M-24 3 L-27 -11 L-14 -1 L0 -20 L-2 -4 L-14 3Z"
        fill="#fff6d2"
        opacity=".35"
      />
      <rect
        x="-28.5"
        y="5"
        width="57"
        height="9"
        rx="2.5"
        fill={`url(#${u}-gold)`}
        stroke="#6b470f"
        strokeWidth="1.3"
      />
      {[-17, 0, 17].map((cx) => (
        <circle
          key={cx}
          cx={cx}
          cy="9.5"
          r="2.4"
          fill={cx ? "#ff5c7a" : "#ffd166"}
          stroke="#6b470f"
          strokeWidth=".7"
        />
      ))}
      <circle cx="0" cy="-27" r="3.6" fill="#ff5c7a" stroke="#6b470f" />
      <circle cx="-31" cy="-17" r="3" fill="#ff5c7a" stroke="#6b470f" />
      <circle cx="31" cy="-17" r="3" fill="#ff5c7a" stroke="#6b470f" />
      <path
        d="M0 -12 L6 -4 L0 4 L-6 -4Z"
        fill={`url(#${u}-ruby)`}
        stroke="#fff3c4"
        strokeWidth=".9"
      />
      <path d="M0 -12 L2.5 -4 L0 4Z" fill="#fff" opacity=".35" />
    </g>
  );
}

const ruby: FrameArt = {
  defs: (u) => (
    <defs>
      <Gold id={`${u}-gold`} />
      <linearGradient id={`${u}-ruby`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffa3b5" />
        <stop offset=".45" stopColor="#e0304f" />
        <stop offset="1" stopColor="#5e0919" />
      </linearGradient>
      <Halo id={`${u}-halo`} colour="#ff3d64" />
    </defs>
  ),
  base: (u) => (
    <>
      {ring(84, "#3a0812", 1.2, 0.7)}
      {ring(81, `url(#${u}-gold)`, 5)}
      {ring(76.5, `url(#${u}-ruby)`, 4.5)}
      {ring(73.6, `url(#${u}-gold)`, 1.6)}
      {[75, 118, 161, 204, 247, 290, 333].map((a) => {
        const [x, y] = point(80, a);
        return (
          <g
            key={a}
            transform={`translate(${round(x)} ${round(y)}) rotate(${a})`}
          >
            <circle
              r="6.6"
              fill={`url(#${u}-gold)`}
              stroke="#6b470f"
              strokeWidth=".8"
            />
            <path d="M0 -4.6 L4 0 L0 4.6 L-4 0Z" fill={`url(#${u}-ruby)`} />
            <path d="M0 -4.6 L1.6 0 L0 4.6Z" fill="#fff" opacity=".3" />
            <circle cx="-1.4" cy="-1.6" r=".9" fill="#fff" opacity=".9" />
          </g>
        );
      })}
      <Crown u={u} x={127} y={19} rotate={19} scale={1} />
    </>
  ),
  layers: [
    {
      under: true,
      motion: "animate-[frame-breathe_3.2s_ease-in-out_-1.2s_infinite]",
      body: (u) => <circle cx="100" cy="100" r="99" fill={`url(#${u}-halo)`} />,
    },
    {
      motion: "animate-[frame-spin_4.5s_linear_-1.5s_infinite]",
      body: (u) => glint(`${u}-l`, 81, 3.4),
    },
  ],
  parts: [
    sparkle(
      158,
      40,
      1.2,
      "#fff",
      "animate-[frame-twinkle_2.6s_ease-in-out_-0.4s_infinite]",
    ),
    sparkle(
      30,
      150,
      0.9,
      "#ffd1da",
      "animate-[frame-twinkle_2.6s_ease-in-out_-1.5s_infinite]",
    ),
    sparkle(
      168,
      150,
      0.7,
      "#fff",
      "animate-[frame-twinkle_2.6s_ease-in-out_-2.2s_infinite]",
    ),
    sparkle(
      98,
      6,
      0.6,
      "#ffe39a",
      "animate-[frame-twinkle_2.6s_ease-in-out_-1s_infinite]",
    ),
  ],
};

/* ---------------------------------------------------------------- GOTY */

function Star({
  u,
  x,
  y,
  scale,
}: {
  u: string;
  x: number;
  y: number;
  scale: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path
        d="M0 -10 L2.9 -3.6 L9.6 -3.1 L4.5 1.4 L6 8.1 L0 4.6 L-6 8.1 L-4.5 1.4 L-9.6 -3.1 L-2.9 -3.6Z"
        fill={`url(#${u}-gold)`}
        stroke="#6b470f"
        strokeWidth="1"
      />
    </g>
  );
}

function Branch({ u }: { u: string }) {
  const leaves: ReactNode[] = [];
  for (let i = 0, a = 192; a <= 326; a += 11, i++) {
    const outer = i % 2 === 0;
    const [x, y] = point(outer ? 90 : 82.5, a);
    const turn = `rotate(${round(a + 90 + (outer ? -38 : 38))} ${round(x)} ${round(y)})`;
    leaves.push(
      <g key={a} transform={turn}>
        <ellipse
          cx={round(x)}
          cy={round(y)}
          rx="4.4"
          ry="10.5"
          fill={`url(#${u}-leaf)`}
          stroke="#6b470f"
          strokeWidth=".8"
        />
        <line
          x1={round(x)}
          y1={round(y - 8)}
          x2={round(x)}
          y2={round(y + 8)}
          stroke="#fff3c4"
          strokeWidth=".6"
          opacity=".55"
        />
      </g>,
    );
  }
  const [sx, sy] = point(86, 186);
  const [ex, ey] = point(86, 330);
  return (
    <>
      <path
        d={`M${round(sx)} ${round(sy)} A86 86 0 0 1 ${round(ex)} ${round(ey)}`}
        fill="none"
        stroke="#8a5c12"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {leaves}
    </>
  );
}

const goty: FrameArt = {
  defs: (u) => (
    <defs>
      <Gold id={`${u}-gold`} />
      <linearGradient id={`${u}-leaf`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffe9a6" />
        <stop offset=".5" stopColor="#e2ad3a" />
        <stop offset="1" stopColor="#8a5c12" />
      </linearGradient>
      <radialGradient id={`${u}-glow`}>
        <stop offset="0" stopColor="#fff2b8" stopOpacity=".9" />
        <stop offset="1" stopColor="#f2c14e" stopOpacity="0" />
      </radialGradient>
    </defs>
  ),
  base: (u) => (
    <>
      {ring(79, `url(#${u}-gold)`, 3.4)}
      {ring(75, "#2b1d05", 1.4, 0.8)}
      <Branch u={u} />
      <g transform="translate(200 0) scale(-1 1)">
        <Branch u={u} />
      </g>
      <g transform="translate(100 182)">
        <path d="M-42 -7 L-51 0 L-42 7 L-34 7 L-34 -7Z" fill="#8a5c12" />
        <path d="M42 -7 L51 0 L42 7 L34 7 L34 -7Z" fill="#8a5c12" />
        <rect
          x="-38"
          y="-9"
          width="76"
          height="18"
          rx="3"
          fill="#17110a"
          stroke={`url(#${u}-gold)`}
          strokeWidth="1.6"
        />
        <text
          y="3.4"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="800"
          letterSpacing="1"
          fill={`url(#${u}-gold)`}
          fontFamily="var(--interface-font-family), sans-serif"
        >
          GOTY 2026
        </text>
      </g>
      <Star u={u} x={100} y={15} scale={1.15} />
    </>
  ),
  layers: [
    {
      under: true,
      motion: "animate-[frame-breathe_3.2s_ease-in-out_-0.6s_infinite]",
      body: (u) => <circle cx="100" cy="15" r="18" fill={`url(#${u}-glow)`} />,
    },
    {
      motion: "animate-[frame-spin_5s_linear_-2s_infinite]",
      body: (u) => glint(`${u}-l`, 79, 2.6),
    },
  ],
  parts: [
    sparkle(
      36,
      44,
      0.9,
      "#fff3c4",
      "animate-[frame-twinkle_2.6s_ease-in-out_-0.4s_infinite]",
    ),
    sparkle(
      166,
      52,
      1,
      "#fff",
      "animate-[frame-twinkle_2.6s_ease-in-out_-1.4s_infinite]",
    ),
    sparkle(
      150,
      150,
      0.7,
      "#fff3c4",
      "animate-[frame-twinkle_2.6s_ease-in-out_-2.1s_infinite]",
    ),
  ],
};

/* ---------------------------------------------------------------- Neon */

const neon: FrameArt = {
  defs: (u) => (
    <defs>
      <filter id={`${u}-glow`} x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="3" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <linearGradient id={`${u}-ring`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#22d3ee" />
        <stop offset=".5" stopColor="#a855f7" />
        <stop offset="1" stopColor="#f472b6" />
      </linearGradient>
      <linearGradient id={`${u}-sun`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe066" />
        <stop offset=".55" stopColor="#ff7ab6" />
        <stop offset="1" stopColor="#c026d3" />
      </linearGradient>
      <mask id={`${u}-stripes`}>
        <rect x="0" y="0" width="200" height="200" fill="#fff" />
        {[172, 176.5, 180.5, 184].map((y, i) => (
          <rect
            key={y}
            x="80"
            y={y}
            width="40"
            height={1.2 + i * 0.5}
            fill="#000"
          />
        ))}
      </mask>
    </defs>
  ),
  base: (u) => (
    <g transform="translate(0 2)">
      <circle
        cx="100"
        cy="182"
        r="15"
        fill={`url(#${u}-sun)`}
        mask={`url(#${u}-stripes)`}
        filter={`url(#${u}-glow)`}
      />
      <path
        d="M62 190 L138 190 M72 194 L128 194 M84 198 L116 198"
        stroke="#22d3ee"
        strokeWidth="1.2"
        opacity=".85"
        filter={`url(#${u}-glow)`}
      />
    </g>
  ),
  layers: [
    {
      // Turning the ring turns its colours round it.
      motion: "animate-[frame-spin_5s_linear_-1s_infinite]",
      body: (u) => (
        <g filter={`url(#${u}-glow)`}>{ring(78, `url(#${u}-ring)`, 4.5)}</g>
      ),
    },
    {
      motion: "animate-[frame-spin_16s_linear_-5s_infinite_reverse]",
      body: (u) => (
        <g filter={`url(#${u}-glow)`}>
          <circle
            cx="100"
            cy="100"
            r="88"
            fill="none"
            stroke="#f472b6"
            strokeWidth="1.6"
            strokeDasharray="26 9 3 9"
            strokeLinecap="round"
          />
        </g>
      ),
    },
    {
      motion: "animate-[frame-spin_7s_linear_-3s_infinite]",
      body: (u) => (
        <circle
          cx="100"
          cy="12"
          r="3.4"
          fill="#22d3ee"
          filter={`url(#${u}-glow)`}
        />
      ),
    },
  ],
  parts: [
    sparkle(
      30,
      46,
      1,
      "#a5f3fc",
      "animate-[frame-twinkle_2s_ease-in-out_-0.3s_infinite]",
    ),
    sparkle(
      172,
      40,
      1.2,
      "#f9a8d4",
      "animate-[frame-twinkle_2.2s_ease-in-out_-1s_infinite]",
    ),
    sparkle(
      178,
      128,
      0.8,
      "#e9d5ff",
      "animate-[frame-twinkle_1.8s_ease-in-out_-1.4s_infinite]",
    ),
    sparkle(
      22,
      128,
      0.7,
      "#a5f3fc",
      "animate-[frame-twinkle_2.4s_ease-in-out_-1.9s_infinite]",
    ),
  ],
};

/* --------------------------------------------------------------- Flame */

const FLAME_PATH =
  "M0 0 C-8 0 -10 -8 -6 -14 C-5 -9 -2 -8 -2 -8 C-3 -16 1 -23 6 -28 C5 -20 11 -15 10 -7 C9 -2 5 0 0 0Z";

function flame(u: string, angle: number, height: number, inner: boolean) {
  const [x, y] = point(inner ? 77 : 80, angle);
  const tilt = Math.sin((angle * Math.PI) / 180) * 26;
  return (
    <g
      key={`${angle}-${inner}`}
      transform={`translate(${round(x)} ${round(y)}) rotate(${round(tilt)}) scale(${round(height)})`}
    >
      <path d={FLAME_PATH} fill={`url(#${u}-${inner ? "core" : "fire"})`} />
    </g>
  );
}

/** A spark gone up from the fire: a hot core in its own glow. */
function ember(x: number, y: number, scale: number, motion: string): Part {
  return {
    x,
    y,
    size: 14 * scale,
    motion,
    body: () => (
      <g transform={`scale(${round(scale * 1.5)})`}>
        <circle r="3.6" fill="#f97316" opacity=".35" />
        <circle r="2" fill="#fb923c" />
        <circle r="1.1" fill="#fff4c2" />
      </g>
    ),
  };
}

const FLAMES = [96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 256, 272];
const flameHeight = (angle: number, index: number) =>
  1.25 - Math.abs(180 - angle) / 220 + (index % 2) * 0.12;

const eternalFlame: FrameArt = {
  defs: (u) => (
    <defs>
      <linearGradient id={`${u}-fire`} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor="#b91c1c" />
        <stop offset=".45" stopColor="#f97316" />
        <stop offset="1" stopColor="#fbbf24" />
      </linearGradient>
      <linearGradient id={`${u}-core`} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor="#fb923c" />
        <stop offset=".6" stopColor="#fde047" />
        <stop offset="1" stopColor="#fffbeb" />
      </linearGradient>
      <linearGradient id={`${u}-ring`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fbbf24" />
        <stop offset="1" stopColor="#dc2626" />
      </linearGradient>
      <Halo id={`${u}-halo`} colour="#f97316" at={0.68} />
    </defs>
  ),
  base: (u) => (
    <>
      {ring(81, "#3b0a03", 1, 0.6)}
      {ring(78, `url(#${u}-ring)`, 5)}
      {ring(79.9, "#fff1c2", 0.7, 0.6)}
      {ring(76.6, "#7c1d06", 0.6, 0.5)}
      {ring(75, "#3b0a03", 1.2, 0.7)}
      {ring(73.8, "#f97316", 1.2, 0.35)}
    </>
  ),
  layers: [
    {
      under: true,
      motion: "animate-[frame-breathe_2.4s_ease-in-out_-0.8s_infinite]",
      body: (u) => <circle cx="100" cy="100" r="99" fill={`url(#${u}-halo)`} />,
    },
    {
      under: true,
      motion: "animate-[frame-flicker_0.9s_ease-in-out_-0.3s_infinite]",
      body: (u) => (
        <>
          {FLAMES.map((a, i) =>
            i % 2 ? null : flame(u, a, flameHeight(a, i), false),
          )}
        </>
      ),
    },
    {
      under: true,
      motion: "animate-[frame-flicker_1.1s_ease-in-out_-0.7s_infinite]",
      body: (u) => (
        <>
          {FLAMES.map((a, i) =>
            i % 2 ? flame(u, a, flameHeight(a, i), false) : null,
          )}
        </>
      ),
    },
    {
      motion: "animate-[frame-flicker_0.8s_ease-in-out_-0.5s_infinite]",
      body: (u) => (
        <>
          {FLAMES.map((a, i) =>
            flame(u, a + 4, flameHeight(a, i) * 0.62, true),
          )}
        </>
      ),
    },
  ],
  parts: [
    ember(24, 86, 1, "animate-[frame-bob_1.8s_ease-in-out_-0.2s_infinite]"),
    ember(176, 80, 0.8, "animate-[frame-bob_2.1s_ease-in-out_-1.1s_infinite]"),
    ember(38, 54, 0.7, "animate-[frame-bob_2.4s_ease-in-out_-0.6s_infinite]"),
    ember(160, 44, 0.9, "animate-[frame-bob_1.9s_ease-in-out_-1.5s_infinite]"),
    ember(
      126,
      20,
      0.6,
      "animate-[frame-twinkle_2.2s_ease-in-out_-0.9s_infinite]",
    ),
  ],
};

/* ------------------------------------------------------------- Diamond */

function shard(
  u: string,
  angle: number,
  length: number,
  width: number,
  tilt: number,
) {
  const [x, y] = point(78, angle);
  return (
    <g
      key={angle}
      transform={`translate(${round(x)} ${round(y)}) rotate(${angle + tilt})`}
    >
      <path
        d={`M0 4 L${-width} -2 L${-width * 0.7} ${-length + 4} L0 ${-length} L${width * 0.7} ${-length + 4} L${width} -2Z`}
        fill={`url(#${u}-shard)`}
        stroke="#e0fbff"
        strokeWidth=".8"
        strokeLinejoin="round"
      />
      <path
        d={`M0 4 L0 ${-length}`}
        stroke="#fff"
        strokeWidth=".6"
        opacity=".7"
      />
    </g>
  );
}

const diamond: FrameArt = {
  defs: (u) => (
    <defs>
      <linearGradient id={`${u}-ice`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f0fdff" />
        <stop offset=".4" stopColor="#62d4f4" />
        <stop offset="1" stopColor="#1d6c94" />
      </linearGradient>
      <linearGradient id={`${u}-shard`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#bff3ff" stopOpacity=".95" />
        <stop offset=".5" stopColor="#62d4f4" stopOpacity=".85" />
        <stop offset=".5" stopColor="#2b8fbf" stopOpacity=".9" />
        <stop offset="1" stopColor="#155e82" stopOpacity=".95" />
      </linearGradient>
      <Halo id={`${u}-halo`} colour="#62d4f4" />
    </defs>
  ),
  base: (u) => (
    <>
      {[
        [40, 70],
        [160, 76],
        [50, 158],
        [150, 132],
        [70, 30],
        [130, 24],
        [28, 100],
      ].map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={i % 2 ? 1 : 1.5}
          fill="#e0fbff"
          opacity=".7"
        />
      ))}
      {ring(80, "#0c3a52", 1.2, 0.8)}
      {ring(77.5, `url(#${u}-ice)`, 5)}
      {Array.from({ length: 18 }, (_, index) => {
        const [x1, y1] = point(75.4, index * 20 + 6);
        const [x2, y2] = point(79.6, index * 20 + 12);
        return (
          <path
            key={index}
            d={`M${round(x1)} ${round(y1)} L${round(x2)} ${round(y2)}`}
            stroke={index % 2 ? "#0c3a52" : "#fff"}
            strokeWidth=".7"
            opacity={index % 2 ? 0.3 : 0.55}
          />
        );
      })}
      {ring(74.4, "#e0fbff", 1, 0.8)}
      {[
        [318, 20, 5.5, -10],
        [334, 28, 7, -4],
        [350, 19, 5.5, 8],
        [146, 18, 5.5, -8],
        [160, 25, 6.5, 2],
        [176, 16, 5, 10],
        [62, 14, 4.5, 0],
        [242, 13, 4, 0],
      ].map(([a, l, w, t]) => shard(u, a, l, w, t))}
    </>
  ),
  layers: [
    {
      under: true,
      motion: "animate-[frame-breathe_3.6s_ease-in-out_-1s_infinite]",
      body: (u) => <circle cx="100" cy="100" r="99" fill={`url(#${u}-halo)`} />,
    },
    {
      motion: "animate-[frame-spin_3.6s_linear_-0.8s_infinite]",
      body: (u) => glint(`${u}-l`, 77.5, 3.2),
    },
  ],
  parts: [
    sparkle(
      66,
      18,
      1.1,
      "#fff",
      "animate-[frame-twinkle_2.2s_ease-in-out_-0.2s_infinite]",
    ),
    sparkle(
      150,
      176,
      1,
      "#e0fbff",
      "animate-[frame-twinkle_2.4s_ease-in-out_-1.2s_infinite]",
    ),
    sparkle(
      180,
      92,
      0.7,
      "#fff",
      "animate-[frame-twinkle_2.6s_ease-in-out_-1.9s_infinite]",
    ),
    sparkle(
      20,
      74,
      0.8,
      "#bff3ff",
      "animate-[frame-twinkle_2.6s_ease-in-out_-0.9s_infinite]",
    ),
  ],
};

/* ------------------------------------------------------------- Arcade pad */

const PAD_PAD = point(82, 244);
const PAD_BUTTONS = point(82, 116);
/** The face buttons around their cluster, turned 26 degrees with it. */
const faceButton = (dx: number, dy: number) => {
  const t = (26 * Math.PI) / 180;
  return [
    PAD_BUTTONS[0] + dx * Math.cos(t) - dy * Math.sin(t),
    PAD_BUTTONS[1] + dx * Math.sin(t) + dy * Math.cos(t),
  ] as const;
};

function button(dx: number, dy: number, colour: string, motion: string): Part {
  const [x, y] = faceButton(dx, dy);
  return {
    x,
    y,
    size: 13,
    motion,
    body: () => (
      <>
        <circle r="5.6" fill={colour} stroke="#0b0c12" strokeWidth="1" />
        <path
          d="M-4.4 2.2 A4.9 4.9 0 0 0 4.4 2.2"
          fill="none"
          stroke="#000"
          strokeWidth="1.1"
          opacity=".22"
        />
        <circle cx="-1.6" cy="-1.8" r="1.6" fill="#fff" opacity=".5" />
      </>
    ),
  };
}

const arcadePad: FrameArt = {
  defs: (u) => (
    <defs>
      <linearGradient id={`${u}-body`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#454a61" />
        <stop offset=".5" stopColor="#2a2d3d" />
        <stop offset="1" stopColor="#171923" />
      </linearGradient>
    </defs>
  ),
  base: (u) => (
    <>
      {[
        [-52, -24],
        [24, 52],
      ].map(([from, to]) => {
        const [x1, y1] = point(94.5, from);
        const [x2, y2] = point(94.5, to);
        const [h1, h2] = [point(96, from + 3), point(96, to - 3)];
        return (
          <g key={from}>
            <path
              d={`M${round(x1)} ${round(y1)} A94.5 94.5 0 0 1 ${round(x2)} ${round(y2)}`}
              fill="none"
              stroke="#0b0c12"
              strokeWidth="7.6"
              strokeLinecap="round"
            />
            <path
              d={`M${round(x1)} ${round(y1)} A94.5 94.5 0 0 1 ${round(x2)} ${round(y2)}`}
              fill="none"
              stroke="#454a62"
              strokeWidth="5.4"
              strokeLinecap="round"
            />
            <path
              d={`M${round(h1[0])} ${round(h1[1])} A96 96 0 0 1 ${round(h2[0])} ${round(h2[1])}`}
              fill="none"
              stroke="#fff"
              strokeWidth="1"
              strokeLinecap="round"
              opacity=".28"
            />
          </g>
        );
      })}
      {ring(92, "#5865f2", 1.6, 0.85)}
      {ring(82, `url(#${u}-body)`, 17)}
      {ring(90.2, "#0b0c12", 0.9, 0.9)}
      <path
        d="M37 52 A82 82 0 0 1 163 52"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        opacity=".12"
        strokeLinecap="round"
      />
      <path
        d="M30.5 130 A76 76 0 0 0 169.5 130"
        fill="none"
        stroke="#000"
        strokeWidth="3"
        opacity=".22"
        strokeLinecap="round"
      />
      {ring(73, "#5865f2", 1.6, 0.85)}
      <g
        transform={`translate(${round(PAD_PAD[0])} ${round(PAD_PAD[1])}) rotate(-26)`}
      >
        <circle r="12.5" fill="#1b1d28" stroke="#0b0c12" />
        <circle
          r="11.2"
          fill="none"
          stroke="#fff"
          strokeWidth=".6"
          opacity=".1"
        />
        <path
          d="M-3.6 -10.5 H3.6 V-3.6 H10.5 V3.6 H3.6 V10.5 H-3.6 V3.6 H-10.5 V-3.6 H-3.6Z"
          fill="#0b0c12"
          transform="translate(.5 .9)"
          opacity=".6"
        />
        <path
          d="M-3.6 -10.5 H3.6 V-3.6 H10.5 V3.6 H3.6 V10.5 H-3.6 V3.6 H-10.5 V-3.6 H-3.6Z"
          fill="#d6d9e6"
          stroke="#8d93ab"
          strokeWidth=".5"
          strokeLinejoin="round"
        />
        <path
          d="M-3.1 -10 H3.1 V-4.2 M-10 -3.1 V-.6"
          fill="none"
          stroke="#fff"
          strokeWidth=".8"
          opacity=".7"
        />
        {[0, 90, 180, 270].map((turn) => (
          <path
            key={turn}
            d="M0 -9 L1.7 -6.6 H-1.7Z"
            fill="#8d93ab"
            transform={`rotate(${turn})`}
          />
        ))}
        <circle r="1.9" fill="#b9bed0" stroke="#8d93ab" strokeWidth=".5" />
      </g>
      <circle
        cx={round(PAD_BUTTONS[0])}
        cy={round(PAD_BUTTONS[1])}
        r="15"
        fill="#1b1d28"
        stroke="#0b0c12"
      />
      <circle
        cx={round(PAD_BUTTONS[0])}
        cy={round(PAD_BUTTONS[1])}
        r="13.7"
        fill="none"
        stroke="#fff"
        strokeWidth=".6"
        opacity=".1"
      />
      <g transform="translate(100 182)">
        <rect
          x="-17"
          y="-3.6"
          width="13"
          height="7.2"
          rx="3.6"
          fill="#9aa0b8"
          transform="rotate(-12 -10 0)"
        />
        <rect
          x="4"
          y="-3.6"
          width="13"
          height="7.2"
          rx="3.6"
          fill="#9aa0b8"
          transform="rotate(-12 10 0)"
        />
      </g>
      {[-1, 0, 1].map((step) => (
        <rect
          key={step}
          x={94 + step * 5}
          y="13.2"
          width="2.4"
          height="7"
          rx="1.2"
          fill="#0b0c12"
          opacity=".75"
        />
      ))}
    </>
  ),
  parts: [
    button(0, -8, "#f2c14e", "animate-[frame-press_2s_ease-out_infinite]"),
    button(8, 0, "#e0304f", "animate-[frame-press_2s_ease-out_-1.5s_infinite]"),
    button(0, 8, "#3ccf7a", "animate-[frame-press_2s_ease-out_-1s_infinite]"),
    button(
      -8,
      0,
      "#4aa3ff",
      "animate-[frame-press_2s_ease-out_-0.5s_infinite]",
    ),
  ],
};

/* ------------------------------------------------------------- Pixel hero */

function pixelRing(cell: number) {
  const cells: ReactNode[] = [];
  for (let y = 0; y < 200; y += cell)
    for (let x = 0; x < 200; x += cell) {
      const cx = x + cell / 2 - 100;
      const cy = y + cell / 2 - 100;
      const d = Math.hypot(cx, cy);
      let colour: string | null = null;
      if (d >= 72 && d < 90) {
        const angle = (Math.atan2(cy, cx) * 180) / Math.PI;
        if (d < 75 || d >= 86) colour = "#0f3d24";
        else if (d < 79 && angle < -60 && angle > -170) colour = "#a7f3c5";
        else if (d >= 82) colour = "#1f8f52";
        else colour = "#3ccf7a";
      }
      if (colour)
        cells.push(
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width={cell}
            height={cell}
            fill={colour}
          />,
        );
    }
  return cells;
}

const HEART = [
  "0110110",
  "1111111",
  "1111111",
  "0111110",
  "0011100",
  "0001000",
];
const COIN = [
  "0011100",
  "0122210",
  "1223221",
  "1223221",
  "1223221",
  "0122210",
  "0011100",
];

const pixelHero: FrameArt = {
  base: () => (
    <g shapeRendering="crispEdges">
      {pixelRing(5)}
      <rect x="64" y="172" width="72" height="24" fill="#0f3d24" />
      <rect x="66" y="174" width="68" height="20" fill="#0b1f14" />
      {[0, 1, 2].map((h) =>
        HEART.map((row, ry) =>
          [...row].map((v, rx) =>
            v === "1" ? (
              <rect
                key={`${h}-${rx}-${ry}`}
                x={70 + h * 22 + rx * 3}
                y={175 + ry * 3}
                width="3"
                height="3"
                fill={
                  h === 2 && rx > 3
                    ? "#4b4453"
                    : rx === 1 && ry === 1
                      ? "#ffd1da"
                      : "#ef4444"
                }
              />
            ) : null,
          ),
        ),
      )}
    </g>
  ),
  parts: [
    {
      x: 166,
      y: 30,
      size: 22,
      motion: "animate-[frame-coin_1.4s_ease-in-out_-0.3s_infinite]",
      body: () => (
        <g shapeRendering="crispEdges">
          {COIN.map((row, ry) =>
            [...row].map((v, rx) =>
              v === "0" ? null : (
                <rect
                  key={`${rx}-${ry}`}
                  x={-10.5 + rx * 3}
                  y={-10.5 + ry * 3}
                  width="3"
                  height="3"
                  fill={
                    v === "1" ? "#8a5c12" : v === "2" ? "#f2c14e" : "#fff4c7"
                  }
                />
              ),
            ),
          )}
        </g>
      ),
    },
    {
      x: 26,
      y: 22,
      size: 26,
      motion: "animate-[frame-bob_3s_ease-in-out_-1s_infinite]",
      body: () => (
        <text
          textAnchor="middle"
          y="4"
          fontSize="11"
          fontWeight="900"
          fill="#4ade80"
          stroke="#0f3d24"
          strokeWidth=".8"
          paintOrder="stroke"
          fontFamily="ui-monospace, Consolas, monospace"
        >
          1UP
        </text>
      ),
    },
  ],
};

/* -------------------------------------------------------------- Copper */

const copper: FrameArt = {
  defs: (u) => (
    <defs>
      <linearGradient id={`${u}-copper`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffd0ac" />
        <stop offset=".18" stopColor="#e39260" />
        <stop offset=".42" stopColor="#b8642f" />
        <stop offset=".62" stopColor="#7a3e18" />
        <stop offset=".82" stopColor="#c9773f" />
        <stop offset="1" stopColor="#f0a874" />
      </linearGradient>
      <linearGradient id={`${u}-bezel`} x1="1" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor="#f0a874" />
        <stop offset=".5" stopColor="#8a4720" />
        <stop offset="1" stopColor="#d98a55" />
      </linearGradient>
    </defs>
  ),
  base: (u) => (
    <>
      {ring(84.5, "#3d1d09", 1.4)}
      {ring(79, `url(#${u}-copper)`, 10)}
      {ring(83.3, "#ffe0c7", 0.8, 0.45)}
      {ring(80.6, "#fff", 0.4, 0.12)}
      {ring(77.4, "#2b1305", 0.4, 0.2)}
      {ring(75.1, "#2b1305", 0.9, 0.35)}
      <circle
        cx="100"
        cy="100"
        r="79"
        fill="none"
        stroke="#fff"
        strokeWidth="1"
        strokeDasharray="2 5"
        opacity=".18"
      />
      {ring(73.6, "#3d1d09", 1.2)}
      {ring(71.9, `url(#${u}-bezel)`, 2.2)}
      {ring(70.6, "#3d1d09", 0.6, 0.6)}
      <path
        d="M44 44 A79 79 0 0 1 100 21"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity=".32"
      />
      {[200, 214, 58, 40, 112].map((a, i) => {
        const [x, y] = point(79 + (i % 2 ? 2 : -2), a);
        return (
          <circle
            key={a}
            cx={round(x)}
            cy={round(y)}
            r={1.6 + (i % 2)}
            fill="#4fa38a"
            opacity=".55"
          />
        );
      })}
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
        const [x, y] = point(79, a);
        return (
          <g key={a}>
            <circle
              cx={round(x + 0.5)}
              cy={round(y + 0.7)}
              r="3.2"
              fill="#2b1305"
              opacity=".45"
            />
            <circle cx={round(x)} cy={round(y)} r="3" fill="#5a2c10" />
            <circle
              cx={round(x - 0.6)}
              cy={round(y - 0.6)}
              r="2.1"
              fill="#e9a274"
            />
            <circle
              cx={round(x - 1.2)}
              cy={round(y - 1.2)}
              r=".8"
              fill="#fff3e6"
              opacity=".85"
            />
          </g>
        );
      })}
    </>
  ),
};

const ART: Record<FrameSlug, FrameArt> = {
  "frame-copper": copper,
  "frame-arcade-pad": arcadePad,
  "frame-pixel-hero": pixelHero,
  "frame-neon": neon,
  "frame-eternal-flame": eternalFlame,
  "frame-goty-2026": goty,
  "frame-diamond": diamond,
  "frame-ruby-crown": ruby,
};

/** Whether a frame has parts that move: the copper ring has none. */
export function frameMoves(frame: FrameSlug) {
  const art = ART[frame];
  return Boolean(art.layers?.length || art.parts?.length);
}

const PAUSED =
  "[animation-play-state:paused] group-hover/avatar:[animation-play-state:running]";

/**
 * A frame around whatever box holds it: the box is the avatar's, and the
 * frame spills past it by `FRAME_INSET`. Decoration only. `motion` is
 * "ambient" where one avatar is the page's subject (the profile, the shop,
 * the frame picker), "hover" in lists (it moves while the pointer is on
 * the avatar), "still" anywhere else.
 */
export function AvatarFrame({
  frame,
  motion = "still",
  className,
}: {
  frame: FrameSlug;
  motion?: FrameMotion;
  className?: string;
}) {
  const u = `f${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const art = ART[frame];
  const moving = (layer: string) =>
    motion === "still" ? undefined : cn(layer, motion === "hover" && PAUSED);
  const svg = "absolute inset-0 size-full overflow-visible";
  return (
    <span
      aria-hidden
      data-avatar-frame={frame}
      className={cn(
        "pointer-events-none absolute select-none",
        FRAME_INSET,
        className,
      )}
    >
      {art.layers
        ?.filter((layer) => layer.under)
        .map((layer, index) => (
          <svg
            key={`under-${index}`}
            viewBox="0 0 200 200"
            className={cn(svg, moving(layer.motion))}
          >
            {layer.body(u)}
          </svg>
        ))}
      <svg viewBox="0 0 200 200" className={svg}>
        {art.defs?.(u)}
        {art.base(u)}
      </svg>
      {art.layers
        ?.filter((layer) => !layer.under)
        .map((layer, index) => (
          <svg
            key={`over-${index}`}
            viewBox="0 0 200 200"
            className={cn(svg, moving(layer.motion))}
          >
            {layer.body(u)}
          </svg>
        ))}
      {art.parts?.map((part, index) => (
        <svg
          key={`part-${index}`}
          viewBox={`${-part.size / 2} ${-part.size / 2} ${part.size} ${part.size}`}
          className={cn("absolute overflow-visible", moving(part.motion))}
          style={{
            left: `${(part.x - part.size / 2) / 2}%`,
            top: `${(part.y - part.size / 2) / 2}%`,
            width: `${part.size / 2}%`,
            height: `${part.size / 2}%`,
          }}
        >
          {part.body(u)}
        </svg>
      ))}
    </span>
  );
}

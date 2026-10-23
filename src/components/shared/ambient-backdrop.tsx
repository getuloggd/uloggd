import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Dices,
  Gamepad2,
  Ghost,
  Joystick,
  Puzzle,
  Star,
  Swords,
  Trophy,
} from "lucide-react";
import { cn } from "@/shared/utils/utils";

/**
 * Ambient decoration over the accent's bare gradient or wash (the owner's
 * request of 2026-10-22: "vaziozão assim fica feio"): thin waves flowing
 * slowly along themselves, the four face buttons of a game pad as
 * outlines, and a few game icons, drifting in long loops. It fills the box
 * that holds it (`relative` or `absolute`, clipping), behind that box's
 * content, and is never read, focused or clicked.
 *
 * It is not an entrance (`frontend-styling.md`, "Motion"): every part is
 * drawn where it belongs in the first frame, at its own opacity, and its
 * loop starts part way through (a negative delay) so nothing moves in
 * step. The motion is CSS alone (keyframes in `styles/motion.css`), so the
 * reduced-motion stop in `reset.css` (the site's switch and the system's
 * setting) leaves each part at its resting place, which is a composition
 * of its own. Only transform and opacity within a visible range move, so
 * the compositor runs it and nothing is painted again while it moves (a
 * travelling dash did repaint every frame); `contain: strict` keeps the
 * box's layout and paint its own.
 *
 * One scene per place, each kept out from under the words around it:
 * `page` behind the sign-in card (its motifs hug the card's edges; on a
 * phone, where the card covers the page, the waves and three motifs under
 * the card's foot), `panel` in the card's picture
 * half when there is no picture (the richest: a band of waves and four
 * glyphs up to 1024px, the left half from there), `dialog` in the
 * welcome's first visit (around its column, clear of the close button) and
 * `aside` in Contato's panel (waves and glyphs in the room its caller
 * gives). The colour is the accent's bright step over the theme's
 * surfaces and white over the accent's gradient, in every theme.
 */

export type AmbientScene = "page" | "panel" | "dialog" | "aside";

type Glyph = "triangle" | "circle" | "cross" | "square";

type Motif =
  | { glyph: Glyph; size: number; className: string }
  | { icon: LucideIcon; size: number; className: string }
  | { pad: true; className: string };

/**
 * A strand's course over one period of a wave, across a 100 box: it leaves
 * `start`, bends toward `before`, crosses `middle` halfway and bends toward
 * `after` on its way back to `start`.
 */
type Shape = [start: number, before: number, middle: number, after: number];

/**
 * A wave across the scene (`x`) or down it (`y`): one or more strands that
 * move together, two periods long, flowing one period a loop. `box` puts
 * the wave in part of the scene only (a clipping box, with its own fade).
 */
type Wave = {
  axis: "x" | "y";
  strands: Shape[];
  className: string;
  box?: string;
};

type Scene = {
  tone: string;
  waves: { className: string; list: Wave[] };
  motifs: Motif[];
};

const SCENES: Record<AmbientScene, Scene> = {
  page: {
    tone: "text-brand-bright",
    waves: {
      className: "animate-[ambient-sway_56s_ease-in-out_-21s_infinite]",
      list: [
        {
          axis: "x",
          strands: [
            [76, 90, 72, 60],
            [82, 96, 78, 66],
          ],
          className:
            "opacity-35 animate-[ambient-flow-x_72s_linear_-30s_infinite]",
        },
        {
          axis: "x",
          strands: [[22, 12, 18, 30]],
          className:
            "opacity-30 animate-[ambient-flow-x_88s_linear_-52s_reverse_infinite]",
        },
      ],
    },
    // Placed from the card's edge (half of 34rem up to 1024px, of 70rem
    // from there) rather than the window's, so they keep beside the card
    // at any width. From 1024px each shows only from the width where it
    // fits whole between the card and the window's edge, its loop
    // included, so none is cut by the edge; the pad takes the gutter's
    // width, up to 15rem, and shows from 1360px, where that is 5.5rem.
    // On a window under about 920px tall the pad rises, its lowest ring
    // kept above 84% of the page, where the lower waves pass beside it
    // (at 58% its rings crossed them at rest from 1600px wide).
    motifs: [
      {
        pad: true,
        className:
          "top-[58%] right-[calc(50%+12rem)] w-60 opacity-35 max-sm:hidden lg:top-[min(58%,calc(84%-15rem))] lg:right-[calc(50%+36rem)] lg:w-[min(15rem,calc(50%-37rem))] lg:max-[1360px]:hidden animate-[ambient-sway_48s_ease-in-out_-30s_infinite]",
      },
      {
        icon: Gamepad2,
        size: 30,
        className:
          "top-[23%] right-[calc(50%+20rem)] opacity-40 max-sm:hidden lg:right-[calc(50%+38rem)] lg:max-xl:hidden animate-[ambient-float_28s_ease-in-out_-6s_infinite]",
      },
      {
        glyph: "triangle",
        size: 20,
        className:
          "top-[36%] right-[calc(50%+24.5rem)] opacity-45 max-sm:hidden lg:right-[calc(50%+42rem)] lg:max-[1400px]:hidden animate-[ambient-drift_40s_ease-in-out_-17s_infinite]",
      },
      {
        icon: Trophy,
        size: 24,
        className:
          "top-[50%] right-[calc(50%+19.5rem)] opacity-35 max-sm:hidden lg:right-[calc(50%+37.5rem)] lg:max-xl:hidden animate-[ambient-float_32s_ease-in-out_-20s_infinite]",
      },
      {
        icon: Ghost,
        size: 24,
        className:
          "top-[44%] right-[calc(50%+52rem)] opacity-30 max-[1730px]:hidden animate-[ambient-drift_44s_ease-in-out_-8s_infinite]",
      },
      {
        icon: Joystick,
        size: 26,
        className:
          "top-[12%] left-[calc(50%+20rem)] opacity-40 max-sm:hidden lg:left-[calc(50%+37.5rem)] lg:max-xl:hidden animate-[ambient-drift_38s_ease-in-out_-25s_infinite]",
      },
      {
        glyph: "square",
        size: 18,
        className:
          "top-[31%] left-[calc(50%+24.5rem)] opacity-45 max-sm:hidden lg:left-[calc(50%+42rem)] lg:max-[1380px]:hidden animate-[ambient-float_24s_ease-in-out_-13s_infinite]",
      },
      {
        icon: Dices,
        size: 26,
        className:
          "top-[50%] left-[calc(50%+20.5rem)] opacity-35 max-sm:hidden lg:left-[calc(50%+38rem)] lg:max-xl:hidden animate-[ambient-float_30s_ease-in-out_-3s_infinite]",
      },
      {
        glyph: "cross",
        size: 18,
        className:
          "top-[80%] left-[calc(50%+25rem)] opacity-45 max-sm:hidden lg:left-[calc(50%+43rem)] lg:max-[1430px]:hidden animate-[ambient-drift_36s_ease-in-out_-29s_infinite]",
      },
      {
        icon: Star,
        size: 16,
        className:
          "top-[86%] left-[calc(50%+21rem)] opacity-40 max-sm:hidden lg:left-[calc(50%+38.5rem)] lg:max-xl:hidden animate-[ambient-float_22s_ease-in-out_-15s_infinite]",
      },
      {
        icon: Puzzle,
        size: 24,
        className:
          "top-[60%] left-[calc(50%+52rem)] opacity-30 max-[1730px]:hidden animate-[ambient-drift_42s_ease-in-out_-34s_infinite]",
      },
      // A phone's: under the card's foot when the form is short, behind
      // the card when it is not.
      {
        glyph: "triangle",
        size: 16,
        className:
          "top-[74%] left-[12%] opacity-45 sm:hidden animate-[ambient-float_26s_ease-in-out_-8s_infinite]",
      },
      {
        icon: Gamepad2,
        size: 24,
        className:
          "top-[84%] left-[66%] opacity-35 sm:hidden animate-[ambient-drift_38s_ease-in-out_-21s_infinite]",
      },
      {
        glyph: "circle",
        size: 14,
        className:
          "top-[92%] left-[28%] opacity-45 sm:hidden animate-[ambient-float_30s_ease-in-out_-14s_infinite]",
      },
    ],
  },

  panel: {
    tone: "text-white",
    waves: {
      className: "animate-[ambient-sway_46s_ease-in-out_-12s_infinite]",
      list: [
        // The left half, from 1024px: one wave under the top row and a
        // pair under the pad, so at rest (the reduced-motion frame) both
        // pass beside every motif and the pad sits between them.
        {
          axis: "x",
          strands: [[13, 27, 24, 9]],
          className:
            "opacity-45 max-lg:hidden animate-[ambient-flow-x_40s_linear_-22s_reverse_infinite]",
        },
        {
          axis: "x",
          strands: [
            [66, 56, 68, 84],
            [73, 63, 75, 91],
          ],
          className:
            "opacity-40 max-lg:hidden animate-[ambient-flow-x_52s_linear_-9s_infinite]",
        },
        // The band up to 1024px: one wave over the row of the mark and the
        // way out and one under it, never through the word.
        {
          axis: "x",
          strands: [[15, 4, 15, 26]],
          className:
            "opacity-45 lg:hidden animate-[ambient-flow-x_40s_linear_-22s_reverse_infinite]",
        },
        {
          axis: "x",
          strands: [[83, 71, 83, 95]],
          className:
            "opacity-40 lg:hidden animate-[ambient-flow-x_52s_linear_-9s_infinite]",
        },
      ],
    },
    motifs: [
      // The left half, from 1024px: the pad large on its right, whole
      // inside the panel, the icons around it, clear of the mark and the
      // way out along the top.
      {
        pad: true,
        className:
          "top-[34%] left-[43%] w-[54%] opacity-50 max-lg:hidden animate-[ambient-sway_52s_ease-in-out_-20s_infinite]",
      },
      {
        icon: Gamepad2,
        size: 32,
        className:
          "top-[29%] left-[9%] opacity-45 max-lg:hidden animate-[ambient-float_28s_ease-in-out_-6s_infinite]",
      },
      {
        icon: Trophy,
        size: 24,
        className:
          "top-[22%] left-[83%] opacity-40 max-lg:hidden animate-[ambient-drift_40s_ease-in-out_-18s_infinite]",
      },
      {
        icon: Star,
        size: 16,
        className:
          "top-[13%] left-[38%] opacity-50 max-lg:hidden animate-[ambient-float_22s_ease-in-out_-11s_infinite]",
      },
      {
        icon: Dices,
        size: 26,
        className:
          "top-[44%] left-[13%] opacity-40 max-lg:hidden animate-[ambient-drift_36s_ease-in-out_-4s_infinite]",
      },
      {
        icon: Ghost,
        size: 24,
        className:
          "top-[79%] left-[25%] opacity-35 max-lg:hidden animate-[ambient-float_30s_ease-in-out_-17s_infinite]",
      },
      {
        icon: Puzzle,
        size: 22,
        className:
          "top-[89%] left-[8%] opacity-40 max-lg:hidden animate-[ambient-drift_42s_ease-in-out_-29s_infinite]",
      },
      {
        icon: Swords,
        size: 22,
        className:
          "top-[91%] left-[62%] opacity-35 max-lg:hidden animate-[ambient-float_34s_ease-in-out_-23s_infinite]",
      },
      {
        icon: Joystick,
        size: 24,
        className:
          "top-[64%] left-[86%] opacity-40 max-lg:hidden animate-[ambient-drift_38s_ease-in-out_-9s_infinite]",
      },
      {
        glyph: "cross",
        size: 14,
        className:
          "top-[82%] left-[43%] opacity-50 max-lg:hidden animate-[ambient-float_26s_ease-in-out_-19s_infinite]",
      },
      // The band up to 1024px: four glyphs above and below the word, each
      // where its wave bends away from it, and all of them between the
      // mark and the way out through their whole loop. The way out is 44px
      // tall on a touch screen, which leaves no room for a drift over or
      // under it: placed beside it, the square slid under it (390px,
      // 2026-10-23). At 320px the way out starts 122px in.
      {
        glyph: "triangle",
        size: 11,
        className:
          "top-[11%] left-[22%] opacity-55 lg:hidden animate-[ambient-drift_24s_ease-in-out_-7s_infinite]",
      },
      {
        glyph: "circle",
        size: 10,
        className:
          "top-[78%] left-[26%] opacity-55 lg:hidden animate-[ambient-drift_30s_ease-in-out_-21s_infinite]",
      },
      {
        glyph: "cross",
        size: 10,
        className:
          "top-[10%] left-[33%] opacity-55 lg:hidden animate-[ambient-drift_28s_ease-in-out_-14s_infinite]",
      },
      {
        glyph: "square",
        size: 10,
        className:
          "top-[79%] left-[35%] opacity-55 lg:hidden animate-[ambient-drift_26s_ease-in-out_-3s_infinite]",
      },
    ],
  },

  dialog: {
    tone: "text-white",
    waves: {
      className: "animate-[ambient-sway_44s_ease-in-out_-16s_infinite]",
      list: [
        // Between the mark and the three lines: in a box measured from the
        // top as the column is (its padding, the mark's 2.5rem and the
        // 2.5rem gap under it), so it keeps to that gap at any height of
        // the sheet and of the lines, the sway included. Low by the
        // corner's pad, high past the mark.
        {
          axis: "x",
          strands: [[68, 30, 20, 4]],
          box: "top-25 h-6 sm:top-27",
          className:
            "opacity-40 animate-[ambient-flow-x_44s_linear_-11s_infinite]",
        },
        // Down the two edges of the lower half, clear of the corner's pad
        // and the close button, fading in from above.
        {
          axis: "y",
          strands: [[4, 6, 3, 1]],
          box: "top-[40%] -bottom-[4%] max-sm:hidden [mask-image:linear-gradient(to_bottom,transparent,black_45%)]",
          className:
            "opacity-40 animate-[ambient-flow-y_38s_linear_-6s_infinite]",
        },
        {
          axis: "y",
          strands: [[96, 94, 97, 99]],
          box: "top-[40%] -bottom-[4%] max-sm:hidden [mask-image:linear-gradient(to_bottom,transparent,black_45%)]",
          className:
            "opacity-40 animate-[ambient-flow-y_34s_linear_-20s_reverse_infinite]",
        },
      ],
    },
    // Around the column (the mark, the three lines, the answers) and clear
    // of the close button at the top right; on a phone's sheet only the
    // corner's pad, the top wave and the glyphs at the very edges. The
    // corner's pad is cut by the top and left edges on purpose, and sized
    // in rem as the top wave's box is placed, so its lowest ring (the
    // cross's), sway included, always ends above the highest the wave
    // goes (sized as a share of the sheet, it passed 3px under that ring
    // at 1440px, 2026-10-23).
    motifs: [
      {
        pad: true,
        className:
          "-top-9 -left-6 w-33 opacity-30 sm:-top-11 sm:-left-8 sm:w-38 animate-[ambient-sway_50s_ease-in-out_-8s_infinite]",
      },
      {
        icon: Gamepad2,
        size: 26,
        className:
          "top-[44%] left-[7%] opacity-40 max-sm:hidden animate-[ambient-float_28s_ease-in-out_-13s_infinite]",
      },
      {
        icon: Dices,
        size: 22,
        className:
          "top-[74%] left-[9%] opacity-35 max-sm:hidden animate-[ambient-drift_38s_ease-in-out_-24s_infinite]",
      },
      {
        icon: Trophy,
        size: 24,
        className:
          "top-[34%] left-[86%] opacity-40 max-sm:hidden animate-[ambient-drift_40s_ease-in-out_-5s_infinite]",
      },
      {
        icon: Ghost,
        size: 22,
        className:
          "top-[60%] left-[87%] opacity-35 max-sm:hidden animate-[ambient-float_32s_ease-in-out_-19s_infinite]",
      },
      {
        icon: Star,
        size: 14,
        className:
          "top-[60%] left-[18%] opacity-45 max-sm:hidden animate-[ambient-float_22s_ease-in-out_-9s_infinite]",
      },
      {
        glyph: "circle",
        size: 13,
        className:
          "top-[45%] left-[90%] opacity-50 max-sm:top-[30%] max-sm:left-[91%] animate-[ambient-drift_30s_ease-in-out_-27s_infinite]",
      },
      {
        glyph: "square",
        size: 12,
        className:
          "top-[85%] left-[82%] opacity-50 max-sm:top-[58%] max-sm:left-[93%] animate-[ambient-float_26s_ease-in-out_-4s_infinite]",
      },
      {
        glyph: "cross",
        size: 12,
        className:
          "top-[88%] left-[16%] opacity-50 max-sm:top-[62%] max-sm:left-[3%] animate-[ambient-drift_34s_ease-in-out_-15s_infinite]",
      },
    ],
  },

  aside: {
    tone: "text-brand-bright",
    waves: {
      className: "animate-[ambient-sway_48s_ease-in-out_-27s_infinite]",
      list: [
        // High on the left and low on the right, where they pass under the
        // pad.
        {
          axis: "x",
          strands: [
            [48, 24, 48, 72],
            [62, 38, 62, 86],
          ],
          className:
            "opacity-45 animate-[ambient-flow-x_44s_linear_-17s_infinite]",
        },
      ],
    },
    // The pad at the top right, half the room's height: at 84% of it no
    // strand could pass, and both ran through its rings at rest (2026-10-23).
    // The glyphs keep their loop inside the room (a 72px band on a phone)
    // and, at rest, off the waves: two over them and two under them
    // (lower still from 1024px, where the room is tall).
    motifs: [
      {
        pad: true,
        className:
          "top-[6%] right-[6%] h-[50%] opacity-50 animate-[ambient-sway_50s_ease-in-out_-14s_infinite]",
      },
      {
        glyph: "triangle",
        size: 13,
        className:
          "top-[12%] left-[9%] opacity-50 animate-[ambient-drift_24s_ease-in-out_-10s_infinite]",
      },
      {
        glyph: "circle",
        size: 12,
        className:
          "top-[66%] left-[30%] opacity-50 lg:top-[84%] lg:left-[27%] animate-[ambient-drift_32s_ease-in-out_-22s_infinite]",
      },
      {
        glyph: "cross",
        size: 13,
        className:
          "top-[14%] left-[45%] opacity-50 animate-[ambient-drift_28s_ease-in-out_-3s_infinite]",
      },
      {
        glyph: "square",
        size: 12,
        className:
          "top-[74%] left-[52%] opacity-50 lg:top-[86%] lg:left-[46%] animate-[ambient-drift_26s_ease-in-out_-16s_infinite]",
      },
    ],
  },
};

/** Every stroke a hairline at any size: the waves stretch, the rest scale. */
const hairline = {
  vectorEffect: "non-scaling-stroke",
} as const;

const GLYPHS: Record<Glyph, ReactNode> = {
  triangle: <path d="M12 4.5 20.5 19h-17z" {...hairline} />,
  circle: <circle cx="12" cy="12" r="7.5" {...hairline} />,
  cross: <path d="m6.5 6.5 11 11m0-11-11 11" {...hairline} />,
  square: (
    <rect x="5.5" y="5.5" width="13" height="13" rx="1.5" {...hairline} />
  ),
};

const strokes = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/**
 * A strand's path over two periods of 100 along the wave. Its first
 * control mirrors the last, so the seam between the periods is as smooth
 * as the rest, and a loop that moves it one period on has no seam at all.
 */
function strand(
  [start, before, middle, after]: Shape,
  axis: Wave["axis"],
): string {
  const at = (along: number, across: number) =>
    axis === "x" ? `${along} ${across}` : `${across} ${along}`;
  return (
    `M${at(0, start)}C${at(17, 2 * start - after)} ${at(33, before)} ` +
    `${at(50, middle)}S${at(83, after)} ${at(100, start)}S${at(133, before)} ` +
    `${at(150, middle)}S${at(183, after)} ${at(200, start)}`
  );
}

/**
 * One wave: two periods long, so that moving it one period on (half its
 * length, `ambient-flow-*`) lands on what it showed. It overhangs the
 * scene at both ends by more than the scene's own sway, so no end ever
 * shows. A box across the scene clips its wave only up and down: it sways
 * with the wave, and its clipped sides stopped the welcome's top wave
 * short of the sheet's right edge (2026-10-23). A box down the scene
 * starts where its wave fades in and ends past the scene's foot.
 */
function WaveLines({ wave }: { wave: Wave }) {
  const across = wave.axis === "x";
  const svg = (
    <svg
      viewBox={across ? "0 0 200 100" : "0 0 100 200"}
      preserveAspectRatio="none"
      strokeWidth={1}
      {...strokes}
      className={cn(
        "absolute max-w-none",
        across
          ? "inset-y-0 -left-[4%] h-full w-[216%]"
          : "inset-x-0 -top-[4%] h-[216%] w-full",
        wave.className,
      )}
    >
      {wave.strands.map((shape) => (
        <path key={shape.join()} d={strand(shape, wave.axis)} {...hairline} />
      ))}
    </svg>
  );
  if (!wave.box) return svg;
  return (
    <div
      className={cn(
        "absolute inset-x-0",
        across ? "overflow-y-clip" : "overflow-hidden",
        wave.box,
      )}
    >
      {svg}
    </div>
  );
}

/**
 * A pad's four face buttons, a ring round each glyph. The glyphs light one
 * after another, a quarter of the loop apart, as a slow combo would; at
 * rest they share one step.
 */
function Pad({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      strokeWidth={1.25}
      {...strokes}
      className={cn("absolute aspect-square", className)}
    >
      <g className="opacity-60">
        <circle cx="60" cy="22" r="18" {...hairline} />
        <circle cx="98" cy="60" r="18" {...hairline} />
        <circle cx="60" cy="98" r="18" {...hairline} />
        <circle cx="22" cy="60" r="18" {...hairline} />
      </g>
      {/* Clockwise from the top: each starts a quarter of the loop after
          the one before it. */}
      <path
        d="M60 13.5 68 27.5H52z"
        className="opacity-45 animate-[ambient-press_16s_ease-in-out_infinite]"
        {...hairline}
      />
      <circle
        cx="98"
        cy="60"
        r="7"
        className="opacity-45 animate-[ambient-press_16s_ease-in-out_-12s_infinite]"
        {...hairline}
      />
      <path
        d="m53.5 91.5 13 13m0-13-13 13"
        className="opacity-45 animate-[ambient-press_16s_ease-in-out_-8s_infinite]"
        {...hairline}
      />
      <rect
        x="15.5"
        y="53.5"
        width="13"
        height="13"
        rx="1.5"
        className="opacity-45 animate-[ambient-press_16s_ease-in-out_-4s_infinite]"
        {...hairline}
      />
    </svg>
  );
}

export function AmbientBackdrop({
  scene,
  className,
}: {
  scene: AmbientScene;
  className?: string;
}) {
  const { tone, waves, motifs } = SCENES[scene];
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden select-none [contain:strict]",
        tone,
        className,
      )}
      aria-hidden
      data-ambient={scene}
    >
      <div className={cn("absolute inset-0", waves.className)}>
        {waves.list.map((wave) => (
          <WaveLines key={wave.className} wave={wave} />
        ))}
      </div>
      {motifs.map((motif) => {
        if ("pad" in motif)
          return <Pad key={motif.className} className={motif.className} />;
        if ("icon" in motif) {
          const Icon = motif.icon;
          return (
            <Icon
              key={motif.className}
              size={motif.size}
              strokeWidth={1.5}
              absoluteStrokeWidth
              className={cn("absolute", motif.className)}
            />
          );
        }
        return (
          <svg
            key={motif.className}
            viewBox="0 0 24 24"
            width={motif.size}
            height={motif.size}
            strokeWidth={1.5}
            {...strokes}
            className={cn("absolute", motif.className)}
          >
            {GLYPHS[motif.glyph]}
          </svg>
        );
      })}
    </div>
  );
}

import Image from "next/image";
import type { CSSProperties } from "react";
import {
  MINERAL_ART,
  MINERAL_TINT,
  type MineralKind,
} from "@/features/wallet/minerals";
import { cn } from "@/shared/utils/utils";

/**
 * Missing is one neutral silhouette, whatever the mineral: brightness(0)
 * removes the art's own luminance so ruby and copper land on the same tone;
 * dark themes lift it, light keeps it dark.
 */
const SILHOUETTE =
  "opacity-72 brightness-0 invert-72 [[data-theme=light]_&]:opacity-44 [[data-theme=light]_&]:invert-0";

/**
 * In the light theme a thin edge in the text colour: the diamond is pale
 * cyan and white, and on a white card or a grey tile it all but vanished.
 * The dark themes need none.
 */
const LIGHT_EDGE =
  "[[data-theme=light]_&]:drop-shadow-[0_0_1px_color-mix(in_srgb,var(--color-fg)_55%,transparent)]";

/**
 * A mineral's picture, sized by its caller's classes (`size-12 sm:size-16`),
 * on a soft halo of its own colour. The picture fills that box at an
 * explicit size, so it never takes the file's own proportions.
 *
 * No hooks, so the server's parts of the wallet draw it as well as the
 * client's.
 */
export function MineralArt({
  mineral,
  missing = false,
  halo = true,
  pixels = 64,
  className,
}: {
  mineral: MineralKind;
  /** A mineral not held yet: the neutral silhouette, without the halo. */
  missing?: boolean;
  halo?: boolean;
  /** The largest size it is drawn at, for the picture's own resolution. */
  pixels?: number;
  className?: string;
}) {
  return (
    <span
      className={cn("relative grid flex-none place-items-center", className)}
      style={{ "--tint": MINERAL_TINT[mineral] } as CSSProperties}
      aria-hidden
    >
      {halo && !missing && (
        <span className="absolute inset-[-18%] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--tint)_34%,transparent)_0%,transparent_68%)]" />
      )}
      <Image
        className={cn(
          "relative size-full object-contain",
          missing ? SILHOUETTE : LIGHT_EDGE,
        )}
        src={MINERAL_ART[mineral]}
        alt=""
        width={pixels}
        height={pixels}
      />
    </span>
  );
}

/**
 * A tile tinted with the mineral's own colour (the history's draws), so a
 * pale mineral is not a pale picture on a grey square.
 */
export const mineralTileClass =
  "border-[color-mix(in_srgb,var(--tint)_32%,transparent)] bg-[color-mix(in_srgb,var(--tint)_14%,var(--color-panel))]";

/** The custom property `mineralTileClass` reads. */
export function mineralTint(mineral: MineralKind) {
  return { "--tint": MINERAL_TINT[mineral] } as CSSProperties;
}

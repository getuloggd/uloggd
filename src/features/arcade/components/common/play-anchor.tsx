"use client";

import type { ComponentProps } from "react";
import { rememberPlayIntent } from "@/features/arcade/arcade-links";

/**
 * Jogar, Testar or Jogar como revisor: a plain anchor, so the player page
 * arrives by a full load with the policy built for its game (`arcade.md`
 * 4.1). A plain left click also leaves the 15-second intent the player looks
 * for before it mounts the frame by itself; a link opened any other way
 * lands on the player's own Jogar button. Build `href` with `arcadePlayHref`,
 * `arcadeReviewHref` or `arcadeTestHref`.
 */
export function ArcadePlayAnchor({
  href,
  onClick,
  children,
  ...props
}: Omit<ComponentProps<"a">, "href" | "target"> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      data-ui
      onClick={(event) => {
        onClick?.(event);
        if (
          !event.defaultPrevented &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        )
          rememberPlayIntent(href);
      }}
    >
      {children}
    </a>
  );
}

"use client";

import type { ComponentProps } from "react";

/** A button elsewhere on the game page that opens one of its tabs. */
export function GameTabTrigger({
  tab,
  ...props
}: Omit<ComponentProps<"button">, "type" | "onClick"> & {
  tab: "spawnd" | "media";
}) {
  return (
    <button
      {...props}
      type="button"
      onClick={() =>
        window.dispatchEvent(
          new CustomEvent("uloggd:open-game-tab", { detail: tab }),
        )
      }
    />
  );
}

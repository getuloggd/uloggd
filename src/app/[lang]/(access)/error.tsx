"use client";

import type { ComponentProps } from "react";
import PlatformError from "../(platform)/error";

/**
 * The sign-in pages' failures read as the site's own error screen, in the
 * card's column; only the frame around it differs. Its sheet holds the
 * screen to the window's height less the site's header from 621px
 * (`status-screen.css`), which inside the card made the card taller than
 * the window: here the screen is as tall as what it says, and the column's
 * padding is its own, as a form's is. Important because that sheet is
 * unlayered, so a plain utility loses to it.
 */
export default function AccessError(
  props: ComponentProps<typeof PlatformError>,
) {
  return (
    <div className="[&>.status-screen]:min-h-0! [&>.status-screen]:p-0!">
      <PlatformError {...props} />
    </div>
  );
}

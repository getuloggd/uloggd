"use client";

import { useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { BadgeArt } from "@/features/badges/components/badge-art";
import { BadgeDialog } from "@/features/badges/components/badge-dialog";
import type { BadgeEntry } from "@/features/badges/badge-view";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The profile's earned badges as a row of art alone, each at its own size
 * and wrapping as the column narrows, so a wide block keeps them together
 * instead of spreading them over its width; each opens its dialog.
 * The name is the button's label and its tooltip. The profile's header
 * draws the same grid smaller (`size`), as its achievements strip.
 */
export function BadgeGrid({
  badges,
  lang,
  size = 60,
  className,
}: {
  badges: BadgeEntry[];
  lang: UiLang;
  /** The art's side in pixels. */
  size?: number;
  className?: string;
}) {
  const [open, setOpen] = useState<BadgeEntry | null>(null);
  return (
    <>
      <ul className={cn("m-0 flex list-none flex-wrap gap-3 p-0", className)}>
        {badges.map((entry) => {
          const name = tri(lang, ...entry.badge.name);
          return (
            <li key={entry.badge.slug} className="grid place-items-center">
              <Tooltip label={name}>
                <button
                  type="button"
                  aria-label={name}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(entry)}
                  data-ui
                  className="grid cursor-pointer place-items-center rounded-12 border-0 bg-transparent p-1 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                >
                  <BadgeArt badge={entry.badge} size={size} />
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <BadgeDialog entry={open} lang={lang} onClose={() => setOpen(null)} />
    </>
  );
}

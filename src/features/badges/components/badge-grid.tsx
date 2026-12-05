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
 * The name is the button's label and its tooltip.
 */
export function BadgeGrid({
  badges,
  lang,
  className,
}: {
  badges: BadgeEntry[];
  lang: UiLang;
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
                  className="grid cursor-pointer place-items-center rounded-12 border-0 bg-transparent p-1 transition-transform duration-(--motion-quick) ease-out hover:-translate-y-0.5 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <BadgeArt badge={entry.badge} size={60} />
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

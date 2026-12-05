"use client";

import { X } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogPopupClass,
} from "@/components/ui/dialog-skin";
import { BadgeArt } from "@/features/badges/components/badge-art";
import { BadgeProgressBar } from "@/features/badges/components/badge-progress-bar";
import {
  earnedText,
  holdersText,
  say,
  type BadgeEntry,
} from "@/features/badges/badge-view";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * One badge, opened: the art large, its name, how it is earned, when it was
 * or how far along the owner is, and how many members hold it. A sheet from
 * the bottom on a phone and a card in the middle from 621px, as every
 * dialog of the site's skin.
 */
export function BadgeDialog({
  entry,
  lang,
  onClose,
}: {
  entry: BadgeEntry | null;
  lang: UiLang;
  onClose: () => void;
}) {
  const badge = entry?.badge;
  return (
    <Dialog.Root
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({
            size: "sm",
            className: "items-center text-center",
          })}
        >
          {entry && badge ? (
            <>
              <Dialog.Close
                className={cn(dialogCloseClass, "absolute top-3 right-3 m-0")}
                aria-label={say("close", lang)}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
              <BadgeArt
                badge={badge}
                size={128}
                locked={!entry.earnedAt}
                className="mt-2"
              />
              <div className="flex w-full min-w-0 flex-col gap-1.5">
                <Dialog.Title className="m-0 text-20 font-[680] tracking-[-0.03em] text-balance text-fg">
                  {tri(lang, ...badge.name)}
                </Dialog.Title>
                <Dialog.Description className="m-0 text-14 leading-relaxed text-pretty text-dim">
                  {tri(lang, ...badge.rule)}
                </Dialog.Description>
              </div>
              <div className="flex w-full flex-col items-center gap-2.5 rounded-12 border border-line bg-inset px-4 py-3.5">
                {entry.earnedAt ? (
                  <p className="m-0 text-13 font-semibold text-fg">
                    {earnedText(entry.earnedAt, lang)}
                  </p>
                ) : entry.closed ? (
                  <p className="m-0 text-13 font-semibold text-dim">
                    {say("closed", lang)}
                  </p>
                ) : entry.progress ? (
                  <BadgeProgressBar
                    entry={entry}
                    lang={lang}
                    className="w-full"
                  />
                ) : (
                  <p className="m-0 text-13 font-semibold text-dim">
                    {say("locked", lang)}
                  </p>
                )}
                {entry.hidden ? (
                  <p className="m-0 text-12 text-warning">
                    {say("hidden", lang)}
                  </p>
                ) : null}
                <p className="m-0 text-12 text-muted">
                  {holdersText(entry.holders, lang)}
                </p>
              </div>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

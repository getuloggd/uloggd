"use client";

import { useId } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogFooterClass,
  dialogPopupClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { cn } from "@/shared/utils/utils";
import Image from "next/image";
import { LevelDialogHeader } from "@/features/profile/components/profile-level-badge";
import {
  LevelProgress,
  xpNumber,
} from "@/features/profile/components/level-progress";
import { points, type ProfileLevel } from "@/features/profile/profile-level";
import {
  MINERAL_ART,
  mineralName,
  type MineralKind,
} from "@/features/wallet/minerals";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** How many of the minerals won on the way are named; the rest are counted. */
const SHOWN_GRANTS = 4;

/**
 * Reaching a level, as a moment of its own.
 *
 * It was the same corner toast as "+0,6 XP" with a trophy in it, gone on a
 * timer while the person was still reading what they had earned. A level is
 * rare enough to stop for: the new level, what earned it, the rewards as what
 * they are, and it stays until it is dismissed.
 *
 * The XP breakdown's dialog in another moment (2026-10-20): the same skin,
 * the same head (`LevelDialogHeader`) and the same bar (`LevelProgress`), so
 * the two say one thing. It was the verified badge's frame, centred on a ring
 * that popped in and filled from empty; the skin's own opening is the only
 * motion now, and the eyebrow says what happened.
 */
export function LevelUpDialog({
  lang,
  next,
  levelsGained,
  deltaTenths,
  reason,
  grants,
  onClose,
}: {
  lang: UiLang;
  next: ProfileLevel;
  levelsGained: number;
  deltaTenths: number;
  /** What earned it, in a sentence ("Avaliação publicada"). */
  reason: string;
  grants: { level: number; mineral: MineralKind }[];
  onClose: () => void;
}) {
  const rewardsId = useId();
  const number = xpNumber(lang);
  const shown = grants.slice(-SHOWN_GRANTS);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        {/* `level-up-dialog` is a hook only, as the breakdown's
            `level-dialog` is; no stylesheet rule may name either. */}
        <Dialog.Content
          className={dialogPopupClass({
            size: "sm",
            className: "level-up-dialog gap-5 text-left",
          })}
        >
          <LevelDialogHeader
            lang={lang}
            standing={next}
            eyebrow={
              levelsGained > 1
                ? tri(
                    lang,
                    `Você subiu ${levelsGained} níveis`,
                    `You went up ${levelsGained} levels`,
                    `Subiste ${levelsGained} niveles`,
                  )
                : tri(
                    lang,
                    "Você subiu de nível",
                    "Level up",
                    "Subiste de nivel",
                  )
            }
          >
            {reason} · +{number.format(points(deltaTenths))} XP
          </LevelDialogHeader>

          <LevelProgress lang={lang} standing={next} />

          {/* The minerals as the breakdown's lines: the picture where the
              breakdown has nothing, the name and the level that drew it. They
              were tiles, each in its own grey box. */}
          {shown.length > 0 && (
            <section aria-labelledby={rewardsId}>
              <h3 id={rewardsId} className={cn(eyebrowClass, "m-0")}>
                {grants.length === 1
                  ? tri(lang, "Recompensa", "Reward", "Recompensa")
                  : tri(lang, "Recompensas", "Rewards", "Recompensas")}
              </h3>
              <ul className="m-0 mt-1.5 grid list-none p-0 sm:grid-cols-2 sm:gap-x-4">
                {shown.map((grant) => (
                  <li
                    key={grant.level}
                    className="flex min-w-0 items-center gap-3 py-1.75"
                  >
                    <Image
                      src={MINERAL_ART[grant.mineral]}
                      alt=""
                      width={36}
                      height={36}
                      className="size-9 flex-none object-contain"
                      aria-hidden
                    />
                    <span className="grid min-w-0 gap-0.5">
                      <span className="truncate text-13 font-[560] text-fg">
                        {mineralName(grant.mineral, lang)}
                      </span>
                      <span className="text-11 text-muted">
                        {tri(
                          lang,
                          `Nível ${grant.level}`,
                          `Level ${grant.level}`,
                          `Nivel ${grant.level}`,
                        )}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {grants.length > SHOWN_GRANTS && (
                <p className="m-0 mt-1 text-11 text-muted">
                  {tri(
                    lang,
                    `E mais ${grants.length - SHOWN_GRANTS} na sua carteira.`,
                    `And ${grants.length - SHOWN_GRANTS} more in your wallet.`,
                    `Y ${grants.length - SHOWN_GRANTS} más en tu cartera.`,
                  )}
                </p>
              )}
            </section>
          )}

          <footer className={dialogFooterClass}>
            <Dialog.Close
              className={dialogActionClass({ tone: "primary" })}
              data-ui
            >
              {tri(lang, "Continuar", "Continue", "Continuar")}
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

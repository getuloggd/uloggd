"use client";

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { cn } from "@/shared/utils/utils";
import Image from "next/image";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { LevelRing } from "@/features/profile/components/profile-level-badge";
import {
  levelProgress,
  points,
  profileXpTenths,
  type ProfileLevel,
} from "@/features/profile/profile-level";
import {
  MINERAL_ART,
  mineralName,
  type MineralKind,
} from "@/features/wallet/minerals";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { useStill } from "@/shared/hooks/use-still";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Reaching a level, as a moment of its own.
 *
 * It was the same corner toast as "+0,6 XP" with a trophy in it, gone on a
 * timer while the person was still reading what they had earned. A level is
 * rare enough to stop for: the ring fills to the new level, the rewards are
 * shown as what they are, and it stays until it is dismissed.
 *
 * Built on the same surface as the level breakdown, so the two read as one
 * system: the same ring, the same progress panel, the same type.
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
  const t = uiText(lang);
  const still = useStill();
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const exactXp = points(profileXpTenths(next));
  const progress = levelProgress({ ...next, xp: exactXp });
  const remaining = Math.max(0, next.next_level_at - exactXp);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn(
            "verified-dialog-overlay z-(--layer-dialog-backdrop)",
            rootVeilClass("frame"),
          )}
        />
        <Dialog.Content className="verified-dialog level-dialog level-up-dialog z-(--layer-dialog)">
          <Dialog.Close className="verified-dialog-close" aria-label={t.close}>
            <X size={18} />
          </Dialog.Close>

          <motion.div
            className="level-up-ring"
            aria-hidden="true"
            initial={still ? false : { scale: 0.86, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: MOTION_MS.slow / 1000, ease: EASE_OUT }}
          >
            <LevelRing level={next.level} progress={progress} />
          </motion.div>

          <div className="level-up-copy">
            <span className="level-dialog-eyebrow">
              {levelsGained > 1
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
                  )}
            </span>
            <Dialog.Title>
              {tri(
                lang,
                `Nível ${next.level}`,
                `Level ${next.level}`,
                `Nivel ${next.level}`,
              )}
            </Dialog.Title>
            <Dialog.Description>
              {reason} · +{number.format(points(deltaTenths))} XP
            </Dialog.Description>
          </div>

          <section className="level-dialog-progress">
            <div className="level-dialog-progress-head">
              <strong>
                {number.format(exactXp - next.level_floor)}
                <span>
                  {" / "}
                  {number.format(next.next_level_at - next.level_floor)} XP
                </span>
              </strong>
              <span>
                {tri(
                  lang,
                  `faltam ${number.format(remaining)} para o nível ${next.level + 1}`,
                  `${number.format(remaining)} to level ${next.level + 1}`,
                  `faltan ${number.format(remaining)} para el nivel ${next.level + 1}`,
                )}
              </span>
            </div>
            <div
              className="level-dialog-bar"
              role="progressbar"
              aria-valuemin={next.level_floor}
              aria-valuemax={next.next_level_at}
              aria-valuenow={exactXp}
            >
              <motion.span
                initial={{ width: 0 }}
                animate={{ width: `${progress * 100}%` }}
                transition={{
                  duration: still ? 0 : MOTION_MS.slow / 1000,
                  ease: EASE_OUT,
                }}
              />
            </div>
          </section>

          {grants.length > 0 && (
            <section className="level-up-rewards">
              <h3 className="level-dialog-section">
                {grants.length === 1
                  ? tri(lang, "Recompensa", "Reward", "Recompensa")
                  : tri(lang, "Recompensas", "Rewards", "Recompensas")}
              </h3>
              <ul>
                {grants.slice(-4).map((grant) => (
                  <li key={grant.level}>
                    <Image
                      src={MINERAL_ART[grant.mineral]}
                      alt=""
                      width={36}
                      height={36}
                      aria-hidden
                    />
                    <span>
                      {mineralName(grant.mineral, lang)}
                      <small>
                        {tri(
                          lang,
                          `Nível ${grant.level}`,
                          `Level ${grant.level}`,
                          `Nivel ${grant.level}`,
                        )}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
              {grants.length > 4 && (
                <p className="level-dialog-footnote">
                  {tri(
                    lang,
                    `E mais ${grants.length - 4} na sua carteira.`,
                    `And ${grants.length - 4} more in your wallet.`,
                    `Y ${grants.length - 4} más en tu cartera.`,
                  )}
                </p>
              )}
            </section>
          )}

          <Dialog.Close className="level-up-continue">
            {tri(lang, "Continuar", "Continue", "Continuar")}
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

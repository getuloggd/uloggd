"use client";

import { api, settle } from "@/shared/api/api-client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { X } from "lucide-react";
import { iconButtonClass } from "@/components/ui/button";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralKind } from "@/features/wallet/minerals";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

type Grant = { level: number; mineral: MineralKind };

const noSubscription = () => () => undefined;

/**
 * News, not a decision: a notice in the corner where the XP card appears
 * (`.xp-feedback`, the same place and layer), never a dialog, so nothing has
 * to be dismissed to keep reading. Its stylesheet rules went with the
 * wallet's move to its own page and it was drawn unstyled at the top of the
 * profile until 2026-10-21; it is utilities now.
 *
 * The layer only counts from `document.body`, where the XP card is portalled
 * too: `.profile-page` is a stacking context of its own (`isolation:
 * isolate`), so drawn in place the notice ranked inside the profile only and
 * the fixed play bar, a sibling of it, covered the notice and its close
 * button.
 */
const noticeClass =
  "fixed right-3 bottom-[max(calc(90px+env(safe-area-inset-bottom)),calc(var(--bottom-upload-tray,0px)+12px))] z-(--layer-toast) flex w-[calc(100vw-24px)] items-start gap-3 rounded-12 border border-control bg-(--overlay-panel) py-3 pr-2 pl-4 text-fg shadow-[0_20px_60px_var(--shadow-modal)] sm:right-6 sm:bottom-[max(calc(24px+env(safe-area-inset-bottom)),calc(var(--bottom-upload-tray,0px)+12px))] sm:w-[min(340px,calc(100vw-32px))]";

/**
 * Collects the minerals owed for levels reached since the last visit.
 *
 * Rendered on your own profile only. A level here is derived from what you
 * have logged rather than raised by an event, so there is no moment a reward
 * could be pushed from; something has to ask, and your own profile is the page
 * where finding out what you won makes sense.
 *
 * Safe to call whenever it mounts. The ledger has one row per level with a
 * unique key, so a second call pays nothing and returns nothing.
 */
export function ClaimLevelMinerals({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const still = useStill();
  const [grants, setGrants] = useState<Grant[]>([]);
  // The server has no body to portal into; false there and on the hydrating
  // pass, so the first client render matches the server's empty one.
  const mounted = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

  useEffect(() => {
    let active = true;
    void settle(api.post<{ data: Grant[] }>("/minerals")).then(({ data }) => {
      // Nothing owed is the common case and says nothing: the panel only
      // appears when there is something new to show.
      if (active && data?.length) setGrants(data);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {grants.length > 0 && (
        <motion.aside
          className={noticeClass}
          role="status"
          initial={still ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={
            still
              ? { duration: 0 }
              : { duration: MOTION_MS.normal / 1000, ease: EASE_OUT }
          }
        >
          <div className="min-w-0 flex-1 pt-1.5">
            <strong className="block text-13 leading-normal font-[650] text-fg">
              {grants.length === 1
                ? tri(
                    lang,
                    `Nível ${grants[0].level} alcançado`,
                    `Level ${grants[0].level} reached`,
                    `Nivel ${grants[0].level} alcanzado`,
                  )
                : tri(
                    lang,
                    `${grants.length} níveis alcançados`,
                    `${grants.length} levels reached`,
                    `${grants.length} niveles alcanzados`,
                  )}
            </strong>
            <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-3 gap-y-1.5 p-0">
              {grants.map((grant) => (
                <li
                  key={grant.level}
                  className="flex items-center gap-1.5 text-12 text-dim"
                >
                  <MineralArt
                    mineral={grant.mineral}
                    className="size-6.5"
                    halo={false}
                    pixels={26}
                  />
                  <span>{mineralName(grant.mineral, lang)}</span>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className={iconButtonClass()}
            onClick={() => setGrants([])}
            aria-label={t.close}
            data-ui
          >
            <X size={16} aria-hidden />
          </button>
        </motion.aside>
      )}
    </AnimatePresence>,
    document.body,
  );
}

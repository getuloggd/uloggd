"use client";

import { api, settle } from "@/shared/api/api-client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { iconButtonClass } from "@/components/ui/button";
import {
  MineralArt,
  mineralTileClass,
  mineralTint,
} from "@/features/wallet/components/mineral-art";
import { isWalletPath } from "@/features/wallet/components/wallet-header-anchor";
import {
  createMineralTracker,
  drawSummary,
  MINERAL_CHECK_EVENT,
  oneReadAtATime,
  takeAnnouncedMinerals,
  type MineralCheckDetail,
  type PaidMineral,
} from "@/features/wallet/mineral-check";
import { mineralName } from "@/features/wallet/minerals";
import { useInterfacePreferences } from "@/features/settings/use-interface-preferences";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Notice = { id: number; draws: PaidMineral[] };

const noSubscription = () => () => undefined;

/**
 * The corner the XP card had, and the gallery's upload tray shares: 24px
 * from the right and the bottom and 360px wide from 621px, as the tray is,
 * so the two line up (`shell-overlaps.test.mts`); on a phone 12px from the
 * sides and 90px up. While the tray is up it says how much of the bottom
 * edge it covers (`--bottom-upload-tray`, `gallery-upload-tray.tsx`) and the
 * notice sits 12px above that. On the toast layer, under every sheet and
 * dialog, and drawn in the body: `.profile-page` is a stacking context of
 * its own, so drawn in place the play bar covered it.
 *
 * An open play session's bar it steps over: 12px above the closed bar at
 * every width, so the bar's stop button stays in reach, and not drawn over
 * the opened one where the bar runs edge to edge (900px and under). It does
 * not narrow into the room beside the bar from 901px as the tray does: at
 * 901px that room left about 55px for "Esmeralda", so it keeps its 360px
 * and sits higher instead.
 */
const noticeClass = cn(
  "fixed z-(--layer-toast) flex items-start gap-3 rounded-12 border border-control bg-overlay py-3 pr-2 pl-3 text-fg shadow-[0_16px_42px_var(--overlay-shadow)]",
  "right-3 bottom-[max(calc(90px+env(safe-area-inset-bottom)),calc(var(--bottom-upload-tray,0px)+12px))] w-[calc(100vw-24px)]",
  "sm:right-6 sm:bottom-[max(calc(24px+env(safe-area-inset-bottom)),calc(var(--bottom-upload-tray,0px)+12px))] sm:w-[min(360px,calc(100vw-32px))]",
  "max-[900px]:[body:has(.play-bar)_&]:bottom-[max(calc(84px+var(--bottom-notice,env(safe-area-inset-bottom))),calc(var(--bottom-upload-tray,0px)+12px))]",
  "max-[900px]:[body:has(.play-bar[data-open])_&]:hidden",
  "min-[901px]:[body:has(.play-bar)_&]:bottom-[max(calc(84px+var(--bottom-notice,env(safe-area-inset-bottom))),calc(var(--bottom-upload-tray,0px)+12px))]",
);

/** How long a notice stays, as long as the reward card did. */
const NOTICE_MS = 7600;

function MineralNotice({
  notice,
  lang,
  walletHref,
  onClose,
}: {
  notice: Notice;
  lang: UiLang;
  walletHref: string;
  onClose: () => void;
}) {
  const t = uiText(lang);
  const still = useStill();
  const [paused, setPaused] = useState(false);
  const onWallet = isWalletPath(usePathname() ?? "", walletHref);
  const kinds = drawSummary(notice.draws);
  // The rarest of them on the tile: the one worth seeing first.
  const lead = kinds.at(-1)!.mineral;
  const count = notice.draws.length;

  // A draw added to the notice on screen gives it its time again. A notice
  // hidden while it waits (over an opened play bar on a phone, where the
  // bar's own shot button earns draws) keeps waiting until it can be seen:
  // it is one-off news, not something that comes back.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (paused) return;
    let timeout = 0;
    const wait = () => {
      timeout = window.setTimeout(() => {
        if (frame.current && frame.current.getClientRects().length === 0)
          wait();
        else onClose();
      }, NOTICE_MS);
    };
    wait();
    return () => window.clearTimeout(timeout);
  }, [count, onClose, paused]);

  return (
    <motion.div
      ref={frame}
      className={noticeClass}
      data-mineral-notice
      initial={still ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={still ? { opacity: 0 } : { opacity: 0, y: 12 }}
      transition={{
        duration: still ? 0 : MOTION_MS.normal / 1000,
        ease: EASE_OUT,
      }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {/* The wallet history's tile for a draw, tinted with its mineral. */}
      <span
        className={cn(
          "grid size-11 flex-none place-items-center rounded-10 border",
          mineralTileClass,
        )}
        style={mineralTint(lead)}
        aria-hidden
      >
        <MineralArt
          mineral={lead}
          className="size-7"
          halo={false}
          pixels={28}
        />
      </span>
      <div className="grid min-w-0 flex-1 gap-1 self-center">
        <strong className="text-13 leading-normal font-[650] text-pretty text-fg">
          {count === 1
            ? tri(
                lang,
                `Novo minério: ${mineralName(lead, lang)}`,
                `New mineral: ${mineralName(lead, lang)}`,
                `Nuevo mineral: ${mineralName(lead, lang)}`,
              )
            : tri(
                lang,
                `${count} novos minérios`,
                `${count} new minerals`,
                `${count} nuevos minerales`,
              )}
        </strong>
        {count > 1 && (
          <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0">
            {kinds.map((kind) => (
              <li
                key={kind.mineral}
                className="flex items-center gap-1.5 text-12 leading-normal text-dim"
              >
                <MineralArt
                  mineral={kind.mineral}
                  className="size-5"
                  halo={false}
                  pixels={20}
                />
                {mineralName(kind.mineral, lang)}
                {kind.count > 1 && (
                  <span className="text-muted tabular-nums">
                    ×{kind.count.toLocaleString(lang)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {!onWallet && (
          <Link
            href={walletHref}
            onClick={onClose}
            className="justify-self-start rounded-4 text-12 leading-normal font-semibold text-brand-bright no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
            data-ui
          >
            {tri(lang, "Abrir carteira", "Open wallet", "Abrir cartera")}
          </Link>
        )}
      </div>
      <button
        type="button"
        className={iconButtonClass()}
        onClick={onClose}
        aria-label={t.close}
        data-ui
      >
        <X size={16} aria-hidden />
      </button>
    </motion.div>
  );
}

/**
 * The notice of a new mineral, in the shell, for the signed-in reader.
 *
 * It reads the reader's own draws once (`GET /minerals`) and keeps what it
 * read. When something that scores is written (`requestMineralCheck`) it
 * reads them again, and what was not there before is new: "Novo minério:
 * Ouro", or how many and which, with the way to the wallet. A claim that
 * paid something hands its answer over instead (`announceMinerals`), since
 * a read made after it would already count those draws as seen. What is
 * new and what was told is the tracker's (`createMineralTracker`); this
 * only reads, listens and draws.
 *
 * It replaced the XP card and its level-up dialog (2026-10-21): no points
 * and no level, only the draw they bought.
 */
export function MineralNotices({
  viewerId,
  lang,
  walletHref,
}: {
  viewerId: string | null;
  lang: UiLang;
  /** The reader's own wallet, which the notice opens. */
  walletHref: string;
}) {
  /**
   * Whether notices are wanted. Read through a ref so turning them off does
   * not tear down the subscription and lose a check in flight: the draws
   * keep being read either way, so turning them on again does not tell old
   * news.
   */
  const noticesWanted = useInterfacePreferences().mineralNotices;
  const noticesWantedRef = useRef(noticesWanted);
  const [notice, setNotice] = useState<Notice | null>(null);
  const nextNoticeId = useRef(0);
  // The server has no body to portal into; false there and on the hydrating
  // pass, so the first client render matches the server's empty one.
  const mounted = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

  // Turned off, the notice on screen goes with its state, not only from
  // the screen: kept, it came back when they were turned on again in the
  // same visit. Adjusted while rendering, as React advises for state that
  // follows a value, rather than in an effect a frame later.
  const [noticesWere, setNoticesWere] = useState(noticesWanted);
  if (noticesWere !== noticesWanted) {
    setNoticesWere(noticesWanted);
    if (!noticesWanted) setNotice(null);
  }

  const closeNotice = useCallback(() => setNotice(null), []);

  // Mirrored into the ref rather than assigned during render, which React
  // refuses: a ref written while rendering can be read from a stale render.
  useEffect(() => {
    noticesWantedRef.current = noticesWanted;
  }, [noticesWanted]);

  useEffect(() => {
    if (!viewerId) return;
    let active = true;
    let timer: number | null = null;
    const tracker = createMineralTracker();

    async function readDraws(): Promise<PaidMineral[] | null> {
      const { data } = await settle(
        api.get<{ data: { grants: PaidMineral[] } }>("/minerals"),
      );
      return data?.grants ?? null;
    }

    function tell(draws: PaidMineral[]) {
      // The tracker has counted them as told already, so a notice turned
      // off and on again never brings them back.
      if (!active || !draws.length || !noticesWantedRef.current) return;
      // One notice: a draw found while one is on screen joins it.
      setNotice((current) => {
        if (current) return { ...current, draws: [...current.draws, ...draws] };
        nextNoticeId.current += 1;
        return { id: nextNoticeId.current, draws };
      });
    }

    const initial = readDraws().then((draws) => {
      if (!active) return;
      tracker.baseline(draws);
      // A claim that answered before this was listening.
      tell(tracker.paid(takeAnnouncedMinerals()));
    });

    const check = oneReadAtATime(async () => {
      const draws = await readDraws();
      if (active) tell(tracker.found(draws));
    });

    function onCheck(event: Event) {
      if ((event as CustomEvent<MineralCheckDetail>).detail?.paid) {
        // The batch waits for the notice as well (`takeAnnouncedMinerals`):
        // taken from there, so it is told here and not again on a mount.
        tell(tracker.paid(takeAnnouncedMinerals()));
        return;
      }
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => void initial.then(check), 180);
    }

    window.addEventListener(MINERAL_CHECK_EVENT, onCheck);
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      window.removeEventListener(MINERAL_CHECK_EVENT, onCheck);
    };
  }, [viewerId]);

  if (!mounted || !viewerId) return null;

  return createPortal(
    // The live region stays in the page, so a notice added inside it is
    // heard; one that arrives together with its region often is not. A
    // live region without the status role, so it is not one more status on
    // every page for whatever looks for the page's own.
    <div aria-live="polite" aria-atomic="true">
      <AnimatePresence mode="wait">
        {/* Also gated here, not only where notices are raised, so turning
            the setting off takes the notice on screen with it. */}
        {notice && noticesWanted && (
          <MineralNotice
            key={notice.id}
            notice={notice}
            lang={lang}
            walletHref={walletHref}
            onClose={closeNotice}
          />
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

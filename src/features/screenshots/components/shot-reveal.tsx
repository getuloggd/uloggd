"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * Whether a covered shot's or clip's page has been revealed. The page draws
 * the item in two places: the picture or the player, where it is revealed
 * (the veil, or the cover row), and the card beside it, where the
 * description sits as it does on every plain item. A covered item's
 * description used to wait in a box under the picture instead, so the page
 * had two layouts depending on a flag; now it waits in the card and comes
 * and goes with the picture.
 */
type Reveal = {
  revealed: boolean;
  setRevealed: Dispatch<SetStateAction<boolean>>;
};

const ShotRevealContext = createContext<Reveal | null>(null);

/** One item page's reveal, around its picture (or player) and its card. */
export function ShotRevealScope({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  const value = useMemo(() => ({ revealed, setRevealed }), [revealed]);
  return (
    <ShotRevealContext.Provider value={value}>
      {children}
    </ShotRevealContext.Provider>
  );
}

/** The page's reveal, or null outside one (the viewer keeps its own). */
export function useShotReveal() {
  return useContext(ShotRevealContext);
}

/**
 * What the cover also hides (the description): nothing until the picture is
 * revealed, so its words are neither drawn nor read out before then,
 * and nothing again once it is covered. Outside a scope it stays hidden: a
 * spoiler left without its switch is not shown by default.
 */
export function ShotRevealed({ children }: { children: ReactNode }) {
  return useContext(ShotRevealContext)?.revealed ? children : null;
}

/**
 * The row an item's page asks with when the picture itself cannot be
 * veiled: a sensitive item (the one ask, saying the spoilers too when it
 * has them), or a spoiler whose file is gone. Inside, the frame's margin; once
 * open, the picture (or the player) runs to the frame's edges, as it does
 * uncovered. A clip's spoiler row names a clip (`clip`).
 *
 * A native details, as every cover is, so it opens before the page hydrates.
 * Its state reaches the card through a capture-phase listener (toggle does
 * not bubble) and a read on mount, which also catches a cover opened before
 * anything was listening.
 */
export function ShotCover({
  sensitive,
  spoilers,
  clip = false,
  lang,
  children,
}: {
  sensitive: boolean;
  spoilers: boolean;
  clip?: boolean;
  lang: UiLang;
  children: ReactNode;
}) {
  const setRevealed = useContext(ShotRevealContext)?.setRevealed;
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const details = frame.current?.querySelector("details");
    if (!frame.current || !details || !setRevealed) return;
    const node = frame.current;
    const sync = (event?: Event) => {
      if (!event || event.target === details) setRevealed(details.open);
    };
    sync();
    node.addEventListener("toggle", sync, true);
    return () => node.removeEventListener("toggle", sync, true);
  }, [setRevealed]);
  const className =
    "m-0 [&>summary]:m-3 sm:[&>summary]:m-4 [&[open]>summary]:mb-2.5";
  return (
    <div ref={frame} className="contents">
      {sensitive ? (
        <SensitiveCover
          sensitive
          spoilers={spoilers}
          lang={lang}
          size="page"
          className={className}
        >
          {children}
        </SensitiveCover>
      ) : (
        <SpoilerCover
          kind={clip ? "clip" : "screenshot"}
          lang={lang}
          size="page"
          className={className}
        >
          {children}
        </SpoilerCover>
      )}
    </div>
  );
}

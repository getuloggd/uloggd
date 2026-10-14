import {
  ARCADE_CHECKLIST,
  type ArcadeChecklistKey,
  type ArcadeReviewItem,
} from "@/features/arcade/contracts";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The rules the review console draws before the database enforces them, so a
 * reviewer sees why Aprovar is not ready instead of finding out from a
 * refusal. The database is still the judge (`decide_arcade_release` refuses
 * without the claim, the passkey session, the play time and a fresh check);
 * these only say the same thing earlier. A plain module, read by the tests.
 */

/** How long a reviewer plays as the persona, in this claim, before approving. */
export const REVIEW_PLAY_SECONDS = 180;

/** How long a claim lasts. */
export const REVIEW_CLAIM_HOURS = 2;

/** Seconds of persona play still owed before Aprovar, never below zero. */
export function playSecondsLeft(played: number | null | undefined) {
  const done = Math.max(0, Math.floor(played ?? 0));
  return Math.max(0, REVIEW_PLAY_SECONDS - done);
}

/** "2:05": minutes and seconds, as the play counter shows them. */
export function clockText(time: number) {
  // Seconds into minutes, for a counter of three: `playtime.ts` is the one
  // that turns a length of play in minutes into hours.
  const seconds = Math.max(0, Math.floor(time));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export type Checklist = Partial<Record<ArcadeChecklistKey, boolean>>;

/** The checklist as the decision sends it: every key, ticked or not. */
export function checklistBody(checked: Checklist) {
  return Object.fromEntries(
    ARCADE_CHECKLIST.map((key) => [key, checked[key] === true]),
  ) as Record<ArcadeChecklistKey, boolean>;
}

export function checklistComplete(checked: Checklist) {
  return ARCADE_CHECKLIST.every((key) => checked[key] === true);
}

/** What still stands between the reviewer and Aprovar, in order. */
export type ApproveBlock =
  "claim" | "claimed_by_other" | "play_time" | "checklist" | null;

/**
 * Why Aprovar is not ready for this item yet, or null when it is. A store
 * page revision needs only the claim: there is nothing to play.
 */
export function approveBlock(
  item: Pick<ArcadeReviewItem, "item_kind" | "claim">,
  checked: Checklist,
): ApproveBlock {
  const claim = item.claim;
  if (!claim) return "claim";
  if (!claim.mine) return "claimed_by_other";
  if (item.item_kind === "listing") return null;
  if (playSecondsLeft(claim.played_seconds) > 0) return "play_time";
  if (!checklistComplete(checked)) return "checklist";
  return null;
}

export function approveBlockText(
  block: ApproveBlock,
  played: number | null | undefined,
  lang: UiLang,
) {
  switch (block) {
    case "claim":
      return tri(
        lang,
        "Assuma a revisão para poder decidir.",
        "Claim the review to decide it.",
        "Asume la revisión para poder decidir.",
      );
    case "claimed_by_other":
      return tri(
        lang,
        "Outra pessoa está com esta revisão.",
        "Someone else holds this review.",
        "Otra persona tiene esta revisión.",
      );
    case "play_time": {
      const left = clockText(playSecondsLeft(played));
      return tri(
        lang,
        `Jogue como persona por mais ${left} antes de aprovar.`,
        `Play as the persona for ${left} more before approving.`,
        `Juega como persona ${left} más antes de aprobar.`,
      );
    }
    case "checklist":
      return tri(
        lang,
        "Marque todos os itens da lista de verificação.",
        "Tick every item on the checklist.",
        "Marca todos los puntos de la lista de verificación.",
      );
    default:
      return null;
  }
}

/**
 * Whether this browser is desktop Chromium, the one reviews are done in: its
 * site isolation keeps the developer's frame out of the staff page's
 * process (`arcade.md` 10.2). Read from the client hints when the browser
 * gives them, from the user agent otherwise; a tablet or a phone is never
 * "desktop", whatever its engine.
 */
export function isDesktopChromium(nav: {
  userAgent: string;
  userAgentData?: {
    mobile?: boolean;
    brands?: readonly { brand: string }[];
  } | null;
}) {
  const hints = nav.userAgentData;
  if (hints?.brands?.length)
    return (
      hints.mobile !== true &&
      hints.brands.some((one) => /chromium/i.test(one.brand))
    );
  const agent = nav.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(agent)) return false;
  // Firefox and Safari carry no "Chrome/"; Edge, Opera, Brave and Chrome do.
  return /\bChrome\/\d+/.test(agent) && !/\bFirefox\//.test(agent);
}

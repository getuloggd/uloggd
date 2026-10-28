import { readSignInMethod } from "@/features/auth/last-sign-in-method";

/**
 * The welcome a first visit meets (the owner's request of 2026-10-21, like
 * Bluesky's): who uloggd is for, creating an account, or looking around
 * first. Once per browser, never for anybody signed in, and never on the
 * sign-in pages, which are outside the shell that draws it.
 *
 * Not on the first page (2026-10-28): somebody who follows a shared link
 * came for what it points to, and a dialog over it before they had taken it
 * in interrupted them. It waits until two pages of the site have been read
 * and opens on the third, unless the visitor is busy with something then.
 */

/** Where the browser remembers it has been shown. */
export const WELCOME_SEEN_KEY = "uloggd:welcome-seen";

/** Where the browser counts the pages read before it. */
export const WELCOME_PAGES_KEY = "uloggd:welcome-pages";

/** The pages read first: it opens on the one after them. */
export const WELCOME_AFTER_PAGES = 2;

/**
 * The browser specs run with the welcome off (`ULOGGD_E2E`), since a
 * dialog over a page would stand in front of every other spec. A spec that
 * tests it sets this key to "1" before the page loads.
 */
export const WELCOME_E2E_KEY = "uloggd:welcome-e2e";

/**
 * After the page it opens on shows: on a full load, after the splash screen
 * (at least 550ms and a 300ms fade) and once the page under it can be used,
 * so the dialog opens over a page rather than as part of its first paint;
 * after a link, a moment to see where it led first.
 */
export const WELCOME_DELAY_MS = 1200;

/**
 * Crawlers and automated browsers: a page indexed with a dialog over it,
 * or a measurement taken through one, would describe a page nobody reads.
 */
const AUTOMATED = /bot|crawl|spider|slurp|preview|lighthouse|headless/i;

export type WelcomeContext = {
  /** Opened before in this browser (or this tab, without storage). */
  seen: boolean;
  /** This browser has signed in before: not a first visit. */
  returning: boolean;
  automated: boolean;
  /** The browser specs' server, where only an opted-in spec sees it. */
  e2e: boolean;
  optedIn: boolean;
};

/** Whether it can still open in this browser, on this page or a later one. */
export function welcomePossible(context: WelcomeContext): boolean {
  if (context.seen) return false;
  if (context.e2e) return context.optedIn;
  return !context.returning && !context.automated;
}

/** Whether it opens on this page, the `pages`th this browser has read. */
export function shouldWelcome(context: WelcomeContext, pages: number): boolean {
  return welcomePossible(context) && pages > WELCOME_AFTER_PAGES;
}

/** The pages read so far, and the last of them. */
export type WelcomePages = { count: number; last: string };

/**
 * The record once `path` shows. A page is a pathname other than the last
 * one: a reload, or the same page with another query or hash, is the page
 * already counted, not one more read.
 */
export function nextWelcomePages(
  previous: WelcomePages | null,
  path: string,
): WelcomePages {
  const pathname = path.split(/[?#]/, 1)[0];
  if (previous?.last === pathname) return previous;
  return { count: (previous?.count ?? 0) + 1, last: pathname };
}

/**
 * Shown on this page load: without storage, once per load is all that can
 * be held, and the layout that draws it mounts again after a visit to the
 * sign-in pages, which must not show it again.
 */
let shownThisLoad = false;

/** The pages read, held for this page load where no storage would keep them. */
let pagesThisLoad: WelcomePages | null = null;

/** The stored mark, or undefined where that storage cannot be read. */
function storedMark(storage: () => Storage) {
  try {
    return storage().getItem(WELCOME_SEEN_KEY);
  } catch {
    return undefined;
  }
}

function welcomeSeen() {
  return (
    shownThisLoad ||
    Boolean(storedMark(() => window.localStorage)) ||
    Boolean(storedMark(() => window.sessionStorage))
  );
}

/** The stored record, or null where there is none that reads as one. */
function storedPages(storage: () => Storage): WelcomePages | null {
  try {
    const record: unknown = JSON.parse(
      storage().getItem(WELCOME_PAGES_KEY) ?? "null",
    );
    if (typeof record !== "object" || record === null) return null;
    const { count, last } = record as Record<string, unknown>;
    return typeof count === "number" &&
      Number.isSafeInteger(count) &&
      count > 0 &&
      typeof last === "string"
      ? { count, last }
      : null;
  } catch {
    return null;
  }
}

/**
 * Counts the page now shown and says how many have been read, this one
 * included. Kept where the seen mark is: in localStorage, so the pages of
 * an earlier visit count too, else in the tab's storage, else for this page
 * load. A count only grows, so the highest of the three is the latest,
 * wherever the browser last managed to keep it.
 */
export function countWelcomePage(pathname: string): number {
  const previous = [
    storedPages(() => window.localStorage),
    storedPages(() => window.sessionStorage),
    pagesThisLoad,
  ].reduce<WelcomePages | null>(
    (furthest, record) =>
      record && record.count > (furthest?.count ?? 0) ? record : furthest,
    null,
  );
  const next = nextWelcomePages(previous, pathname);
  if (next === previous) return next.count;
  const value = JSON.stringify(next);
  try {
    window.localStorage.setItem(WELCOME_PAGES_KEY, value);
    return next.count;
  } catch {
    // Try the tab's storage instead.
  }
  try {
    window.sessionStorage.setItem(WELCOME_PAGES_KEY, value);
    return next.count;
  } catch {
    // Held for this page load only.
  }
  pagesThisLoad = next;
  return next.count;
}

/** What the browser says, read after hydration. */
export function readWelcomeContext(e2e: boolean): WelcomeContext {
  let optedIn = false;
  try {
    optedIn = window.localStorage.getItem(WELCOME_E2E_KEY) === "1";
  } catch {
    // No storage, no opt-in.
  }
  return {
    seen: welcomeSeen(),
    returning: readSignInMethod() !== null,
    automated: navigator.webdriver || AUTOMATED.test(navigator.userAgent),
    e2e,
    optedIn,
  };
}

/**
 * Another dialog or menu open. Base UI marks an open popup `data-open`, on
 * the element that carries its role or, for a select, on the popup that
 * holds its list. The site's own elements that use the same attribute (the
 * play bar, the game page's "more languages" button) carry no such role and
 * hold no list; a tooltip carries none either, and a pointer resting on
 * something is not somebody busy.
 */
const OPEN_POPUP =
  '[data-open]:is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]), [data-open] [role="listbox"]';

/**
 * Somebody in the middle of something when the moment comes: writing in a
 * field, or in another dialog or menu. It does not open over that; it waits
 * for the next page they open.
 */
export function welcomeWouldInterrupt(): boolean {
  const focused = document.activeElement;
  if (
    focused instanceof HTMLElement &&
    (focused.isContentEditable || focused.matches("input, textarea"))
  )
    return true;
  return document.querySelector(OPEN_POPUP) !== null;
}

/**
 * It opened: never again in this browser, or in this tab where the browser
 * keeps nothing (a private window that refuses localStorage may still keep
 * sessionStorage). Marked as it opens, not as it closes: "só uma vez" is a
 * visit that saw it, and a visitor who reloads or leaves with it still open
 * has seen it as much as one who dismissed it.
 */
export function markWelcomeSeen() {
  shownThisLoad = true;
  try {
    window.localStorage.setItem(WELCOME_SEEN_KEY, new Date().toISOString());
    return;
  } catch {
    // Try the tab's storage instead.
  }
  try {
    window.sessionStorage.setItem(WELCOME_SEEN_KEY, "1");
  } catch {
    // Held for this page load only.
  }
}

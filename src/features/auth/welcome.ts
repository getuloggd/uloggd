import { readSignInMethod } from "@/features/auth/last-sign-in-method";

/**
 * The welcome a first visit opens with (the owner's request of 2026-10-21,
 * like Bluesky's): who uloggd is for, creating an account, or looking
 * around first. Once per browser, never for anybody signed in, and never on
 * the sign-in pages, which are outside the shell that draws it.
 */

/** Where the browser remembers it has been shown. */
export const WELCOME_SEEN_KEY = "uloggd:welcome-seen";

/**
 * The browser specs run with the welcome off (`ULOGGD_E2E`), since a
 * dialog over the first page would stand in front of every other spec. A
 * spec that tests it sets this key to "1" before the page loads.
 */
export const WELCOME_E2E_KEY = "uloggd:welcome-e2e";

/**
 * After the splash screen (at least 550ms and a 300ms fade) and once the
 * page under it can be used, so the dialog opens over a page rather than
 * as part of its first paint.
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

export function shouldWelcome(context: WelcomeContext): boolean {
  if (context.seen) return false;
  if (context.e2e) return context.optedIn;
  return !context.returning && !context.automated;
}

/**
 * Shown on this page load: without storage, once per load is all that can
 * be held, and the layout that draws it mounts again after a visit to the
 * sign-in pages, which must not show it again.
 */
let shownThisLoad = false;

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

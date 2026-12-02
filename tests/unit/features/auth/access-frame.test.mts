import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  WELCOME_AFTER_PAGES,
  WELCOME_PAGES_KEY,
  WELCOME_SEEN_KEY,
  countWelcomePage,
  markWelcomeSeen,
  nextWelcomePages,
  readWelcomeContext,
  shouldWelcome,
  welcomePossible,
} from "@/features/auth/welcome.ts";
import {
  AccessArtFill,
  AccessBackdrop,
  AccessPanel,
} from "@/features/auth/components/access-frame.tsx";

/**
 * The sign-in pages outside the site's shell, and the welcome a first visit
 * opens with (the owner's requests of 2026-10-21).
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const ACCESS = "src/app/[lang]/(access)";
const PLATFORM = "src/app/[lang]/(platform)";

test("the sign-in pages are drawn without the site's shell", async () => {
  // Every page of signing in and up, with its wait state where it has one.
  for (const route of [
    "login",
    "auth/forgot-password",
    "auth/mfa",
    "auth/reset-password",
    "onboarding/username",
  ]) {
    assert.ok(existsSync(path.join(ROOT, ACCESS, route, "page.tsx")), route);
    assert.ok(
      !existsSync(path.join(ROOT, PLATFORM, route, "page.tsx")),
      `${route} is still in the shell too`,
    );
  }
  // The route handlers draw nothing, and stay where their tests import them.
  for (const handler of ["auth/callback", "auth/signout"])
    assert.ok(existsSync(path.join(ROOT, PLATFORM, handler, "route.ts")));
  // The library import, the step after them, is a page of the site.
  assert.ok(existsSync(path.join(ROOT, PLATFORM, "onboarding/library")));

  const layout = await read(`${ACCESS}/layout.tsx`);
  assert.doesNotMatch(
    layout,
    /PlatformNavigation|SmartHeader|PlatformFooter|PlaySessionBar|QuickCreateAction|HeaderSignIn/,
  );
  // The frame is drawn once, around every step, its picture behind
  // boundaries of its own so the form never waits for the catalogue.
  assert.match(
    layout,
    /<Suspense fallback=\{<AccessBackdrop art=\{null\} \/>\}>\s*<AccessBackdropArt \/>/,
  );
  assert.match(
    layout,
    /<Suspense fallback=\{<AccessPanel art=\{null\} lang=\{lang\} \/>\}>\s*<AccessPanelArt lang=\{lang\} \/>/,
  );
  // Its failures read as the site's error screen, as Profile Studio's do,
  // at the height of what they say: the screen's sheet holds it to the
  // window less the header (unlayered, hence important), which in the card
  // made the card taller than the window.
  const error = await read(`${ACCESS}/error.tsx`);
  assert.match(error, /^"use client";/);
  assert.match(error, /import PlatformError from "\.\.\/\(platform\)\/error";/);
  assert.match(
    error,
    /<div className="\[&>\.status-screen\]:min-h-0! \[&>\.status-screen\]:p-0!">\s*<PlatformError \{\.\.\.props\} \/>/,
  );
  assert.match(
    await read("src/components/shared/styles/status-screen.css"),
    /\.status-screen \{[^}]*min-height: calc\(100dvh - 64px\);/,
  );
});

test("the way out is a plain link home, only where a visitor may leave", async () => {
  const exit = await read("src/features/auth/components/access-exit-link.tsx");
  // The owner's exception to "no back buttons": a link to the home page,
  // never the browser's history.
  assert.match(exit, /href=\{`\/\$\{lang\}`\}/);
  assert.doesNotMatch(exit, /history\.back|router\.back|ArrowLeft|ChevronLeft/);
  assert.match(
    exit,
    /tri\(lang, "Voltar ao site", "Back to the site", "Volver al sitio"\)/,
  );
  // Not the code step or the username: the proxy sends an account owing
  // either back to it, so a way to the site there would land on it again.
  assert.match(
    exit,
    /const LEAVABLE = new Set\(\["login", "auth\/reset-password"\]\);/,
  );
  // Nothing in the forms goes back either.
  for (const file of [
    "login-panel",
    "mfa-challenge",
    "reset-password-panel",
    "username-panel",
    "birth-date-panel",
  ])
    assert.doesNotMatch(
      await read(`src/features/auth/components/${file}.tsx`),
      /Voltar|history\.back|router\.back/,
      file,
    );
});

test("the panel's top row fits a 320px phone in every language", async () => {
  // Under 17rem of row (in rem, so a larger reading size hides it sooner)
  // the word is left to screen readers, and the way out's label ellipsises
  // rather than running past the panel, which clips it.
  const panel = renderToStaticMarkup(
    createElement(AccessPanel, { art: null, lang: "en" }),
  );
  assert.match(panel, /<div class="@container flex min-w-0 /);
  assert.match(
    panel,
    /<span class="sr-only @min-\[17rem\]:not-sr-only">uloggd<\/span>/,
  );
  const exit = await read("src/features/auth/components/access-exit-link.tsx");
  assert.match(exit, /className="inline-flex [^"]*\bmin-w-0\b/);
  assert.match(exit, /<House className="flex-none"/);
  assert.match(
    exit,
    /<span className="min-w-0 truncate">\s*\{tri\(lang, "Voltar ao site"/,
  );
  assert.doesNotMatch(exit, /whitespace-nowrap|flex-none items-center/);
});

test("the confirmation's countdown is not read aloud, its end is", async () => {
  // A live region around a button that counts every second would be read
  // sixty times; the error and the message carry their own roles.
  const login = await read("src/features/auth/components/login-panel.tsx");
  assert.doesNotMatch(login, /aria-live/);
  assert.match(
    login,
    /<span className="sr-only" role="status">\s*\{resent && !cooldown \? copy\.resendReady : ""\}\s*<\/span>/,
  );
  assert.match(
    login,
    /"Você já pode reenviar a confirmação\.",\s*"You can resend the confirmation now\.",\s*"Ya puedes reenviar la confirmación\."/,
  );
});

test("the frame draws the accent's gradient until a picture arrives", () => {
  const plain = renderToStaticMarkup(
    createElement(AccessPanel, { art: null, lang: "pt-BR" }),
  );
  assert.match(plain, /^<header class="/);
  assert.match(plain, /bg-brand/);
  assert.doesNotMatch(plain, /images\.igdb\.com/);
  const art = {
    name: "Hollow Knight",
    image: "https://images.igdb.com/igdb/image/upload/t_1080p/abc.jpg",
    backdrop:
      "https://images.igdb.com/igdb/image/upload/t_screenshot_med/abc.jpg",
  };
  const pictured = renderToStaticMarkup(
    createElement(AccessPanel, { art, lang: "es" }),
  );
  assert.match(pictured, /t_1080p\/abc\.jpg/);
  assert.match(pictured, /Arte de Hollow Knight/);
  // The page behind takes the small copy, and only from 621px: on a phone
  // the card covers it.
  const behind = renderToStaticMarkup(createElement(AccessBackdrop, { art }));
  assert.match(behind, /t_screenshot_med\/abc\.jpg/);
  assert.match(behind, /class="hidden [^"]*sm:block"/);
  assert.doesNotMatch(
    renderToStaticMarkup(createElement(AccessBackdrop, { art: null })),
    /<img/,
  );
});

test("the picture pans slowly across its box and back, and rests centred", async () => {
  // The owner's request of 2026-10-24: a landscape picture covering a tall
  // box showed only its middle, so it is drawn at the box's height and
  // travels from one edge to the other, very slowly, for as long as the
  // page is open, without entering, and still under reduced motion.
  const art = {
    name: "Hollow Knight",
    image: "https://images.igdb.com/igdb/image/upload/t_1080p/abc.jpg",
    backdrop:
      "https://images.igdb.com/igdb/image/upload/t_screenshot_med/abc.jpg",
  };
  const picture = (html: string) => {
    const tag = /<img [^>]*data-access-art="[^>]*>/.exec(html)?.[0];
    assert.ok(tag, "the picture is drawn");
    return {
      tag,
      classes: /class="([^"]*)"/.exec(tag)![1].split(" "),
      at: html.indexOf(tag),
    };
  };

  // The panel's, and the fill on its own as anything but the welcome draws
  // it (the welcome's stands still, below).
  const panel = renderToStaticMarkup(
    createElement(AccessPanel, { art, lang: "pt-BR" }),
  );
  const fill = renderToStaticMarkup(createElement(AccessArtFill, { art }));
  for (const html of [panel, fill]) {
    const { classes } = picture(html);
    const loops = classes.filter((one) => one.startsWith("animate-"));
    assert.equal(loops.length, 1, classes.join(" "));
    const [name, duration, timing, delay, ...rest] = /^animate-\[(.+)\]$/
      .exec(loops[0])![1]
      .split("_");
    assert.equal(name, "ambient-pan");
    // Very slow: 45 to 75 seconds a way.
    const seconds = Number(/^(\d+)s$/.exec(duration)![1]);
    assert.ok(seconds >= 45 && seconds <= 75, duration);
    // Back and forth for good, easing to rest at each edge, and started
    // half a way in: ease-in-out is symmetric, so half its time is half
    // its way, the picture centred where it is drawn.
    assert.equal(timing, "ease-in-out");
    assert.equal(delay, `-${seconds / 2}s`);
    assert.deepEqual(rest, ["infinite", "alternate"]);
    // Drawn whole at the box's height, centred, and covering a box wider
    // than it (the band up to 1024px), where the pan has nowhere to go.
    for (const one of [
      "absolute",
      "top-0",
      "left-1/2",
      "-translate-x-1/2",
      "h-full",
      "w-auto",
      "max-w-none",
      "min-w-full",
      "object-cover",
    ])
      assert.ok(classes.includes(one), `${one} in ${classes.join(" ")}`);
    assert.doesNotMatch(picture(html).tag, /\bdata-nimg="fill"/);
    // Its box fills what holds it, measures the pan (`50cqw`) and clips it.
    const box = /<span class="([^"]*)" aria-hidden="true"><img /
      .exec(html)?.[1]
      .split(" ");
    assert.ok(box, "the picture has a box of its own");
    for (const one of ["absolute", "inset-0", "@container", "overflow-hidden"])
      assert.ok(box.includes(one), `${one} in ${box.join(" ")}`);
  }
  // In the panel, behind its content and under the scrim that keeps the
  // top row and the name readable, which stays as it was.
  assert.match(
    panel,
    /<span class="[^"]*\B-z-1\b[^"]*" aria-hidden="true"><img /,
  );
  assert.ok(picture(panel).at < panel.indexOf("rgb(0_0_0/0.5)"));

  // The keyframe goes from the picture's left edge at the box's left to its
  // right edge at the box's right, mirror images around the centre it is
  // drawn at: transform only, so nothing is painted again as it moves.
  const motion = (await read("src/styles/motion.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.match(
    motion,
    /@keyframes ambient-pan \{\s*from \{\s*transform: translate3d\(calc\(50% - 50cqw\), 0, 0\);\s*\}\s*to \{\s*transform: translate3d\(calc\(50cqw - 50%\), 0, 0\);\s*\}\s*\}/,
  );

  // Reduced motion (the site's switch and the system's setting) ends every
  // animation at once; with no fill mode the picture is left at its own
  // place, centred, not held at an edge.
  const reset = (await read("src/styles/reset.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.match(
    reset,
    /:root\[data-reduce-motion="true"\] \*,[^{]*\{[^}]*animation-duration: 0\.01ms !important;[^}]*animation-iteration-count: 1 !important;/,
  );
  assert.match(
    reset,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\*,[^{]*\{[^}]*animation-duration: 0\.01ms !important;[^}]*animation-iteration-count: 1 !important;/,
  );
  for (const html of [panel, fill])
    assert.doesNotMatch(
      picture(html).tag,
      /animate-\[[^\]]*_(?:forwards|backwards|both)\b/,
    );

  // Only the panel's picture moves: the blurred page behind it stays still,
  // and the gradient without a picture is as it was.
  assert.doesNotMatch(
    renderToStaticMarkup(createElement(AccessBackdrop, { art })),
    /ambient-pan/,
  );
  for (const bare of [
    renderToStaticMarkup(createElement(AccessPanel, { art: null, lang: "en" })),
    renderToStaticMarkup(createElement(AccessArtFill, { art: null })),
  ])
    assert.doesNotMatch(bare, /ambient-pan|<img [^>]*data-access-art/);
});

test("the welcome's picture stands still and covers the whole dialog", async () => {
  // The owner (2026-12-02), of the pan in the welcome: "só deixar a imagem
  // normal mesmo". Panned, the picture slid behind the dialog's words and
  // left the gradient showing at one side.
  const art = {
    name: "Hollow Knight",
    image: "https://images.igdb.com/igdb/image/upload/t_1080p/abc.jpg",
    backdrop:
      "https://images.igdb.com/igdb/image/upload/t_screenshot_med/abc.jpg",
  };
  const html = renderToStaticMarkup(
    createElement(AccessArtFill, { art, still: true }),
  );
  const tag = /<img [^>]*data-access-art="[^>]*>/.exec(html)?.[0];
  assert.ok(tag, "the picture is drawn, marked for the welcome's decoration");
  const classes = /class="([^"]*)"/.exec(tag)![1].split(" ");
  assert.ok(!classes.some((one) => one.startsWith("animate-")), tag);
  assert.ok(!classes.some((one) => one.includes("translate")), tag);
  for (const one of ["absolute", "inset-0", "size-full", "object-cover"])
    assert.ok(classes.includes(one), `${one} in ${classes.join(" ")}`);
  assert.doesNotMatch(html, /@container/);
  const slots = await read("src/features/auth/components/access-art-slots.tsx");
  assert.match(
    slots,
    /export async function WelcomeArt\(\) \{\s*return <AccessArtFill art=\{await getAccessArt\(\)\} still \/>;/,
  );
});

const FIRST_VISIT = {
  seen: false,
  returning: false,
  automated: false,
  e2e: false,
  optedIn: false,
};

test("the welcome opens on the third page of a first visit only", () => {
  const first = FIRST_VISIT;
  // Two pages read first (2026-10-28): a shared link is read before
  // anything stands in front of it.
  assert.equal(WELCOME_AFTER_PAGES, 2);
  assert.equal(shouldWelcome(first, 1), false);
  assert.equal(shouldWelcome(first, 2), false);
  assert.equal(shouldWelcome(first, 3), true);
  // Past the third (it gave way to somebody busy), the next page tries again.
  assert.equal(shouldWelcome(first, 4), true);
  for (const pages of [1, 3, 40]) {
    // Shown before, a browser that has signed in, a crawler.
    assert.equal(shouldWelcome({ ...first, seen: true }, pages), false);
    assert.equal(shouldWelcome({ ...first, returning: true }, pages), false);
    assert.equal(shouldWelcome({ ...first, automated: true }, pages), false);
    // The specs' server: only for a spec that asks.
    assert.equal(shouldWelcome({ ...first, e2e: true }, pages), false);
  }
  // A spec that asks still waits for the third page, and sees it once.
  const asked = { ...first, e2e: true, optedIn: true, automated: true };
  assert.equal(shouldWelcome(asked, 2), false);
  assert.equal(shouldWelcome(asked, 3), true);
  assert.equal(shouldWelcome({ ...asked, seen: true }, 3), false);

  // Whether pages are counted at all: only while it can still open.
  assert.equal(welcomePossible(first), true);
  assert.equal(welcomePossible(asked), true);
  for (const never of [
    { ...first, seen: true },
    { ...first, returning: true },
    { ...first, automated: true },
    { ...first, e2e: true },
    { ...asked, seen: true },
  ])
    assert.equal(welcomePossible(never), false);
});

test("the welcome counts a page per pathname, not per load", () => {
  // The page a visit starts on is the first read.
  const first = nextWelcomePages(null, "/pt-BR");
  assert.deepEqual(first, { count: 1, last: "/pt-BR" });
  // Reloading it, or the same page with another query or hash, is the page
  // already counted.
  assert.equal(nextWelcomePages(first, "/pt-BR"), first);
  assert.equal(nextWelcomePages(first, "/pt-BR?tab=reviews"), first);
  assert.equal(nextWelcomePages(first, "/pt-BR#comments"), first);
  // Another pathname is another page, kept without its query.
  const second = nextWelcomePages(first, "/pt-BR/about?ref=share#team");
  assert.deepEqual(second, { count: 2, last: "/pt-BR/about" });
  assert.equal(nextWelcomePages(second, "/pt-BR/about"), second);
  assert.equal(shouldWelcome(FIRST_VISIT, second.count), false);
  // The third distinct page makes it due.
  const third = nextWelcomePages(second, "/pt-BR/branding");
  assert.deepEqual(third, { count: 3, last: "/pt-BR/branding" });
  assert.equal(shouldWelcome(FIRST_VISIT, third.count), true);
  // Going back to a page read before is opening a page again.
  assert.equal(nextWelcomePages(third, "/pt-BR").count, 4);
});

test("the welcome is the shell's, for somebody signed out, and the cookie notice waits for it", async () => {
  const shell = await read(`${PLATFORM}/layout.tsx`);
  assert.match(
    shell,
    /\{!viewer && \(\s*<WelcomeDialog\s+lang=\{lang\}\s+e2e=\{E2E_ENABLED\}/,
  );
  assert.doesNotMatch(await read(`${ACCESS}/layout.tsx`), /WelcomeDialog/);
  assert.doesNotMatch(await read("src/app/[lang]/layout.tsx"), /WelcomeDialog/);

  const dialog = await read("src/features/auth/components/welcome-dialog.tsx");
  // Every page the shell shows is counted, loaded or reached by a link, but
  // only while it can still open; it opens on the third.
  assert.match(dialog, /const pathname = usePathname\(\);/);
  assert.match(dialog, /\}, \[e2e, pathname\]\);/);
  assert.match(
    dialog,
    /const context = readWelcomeContext\(e2e\);\s*(?:\/\/[^\n]*\n\s*)*if \(!welcomePossible\(context\)\) return;\s*if \(!shouldWelcome\(context, countWelcomePage\(pathname\)\)\) return;/,
  );
  // Nothing holds the notice before that page. On it, a notice not up yet
  // is held from the decision on (it would come up during the delay and go
  // again as the welcome opened); one up since an earlier page goes as the
  // welcome opens, never under its veil.
  assert.ok(
    dialog.indexOf("holdCookieNotice(true)") >
      dialog.indexOf("countWelcomePage(pathname)"),
  );
  assert.match(
    dialog,
    /return \(\) => \{\s*window\.clearTimeout\(opening\);\s*(?:\/\/[^\n]*\n\s*)*if \(!opened\) holdCookieNotice\(false\);\s*\};/,
  );
  assert.match(dialog, /if \(!cookieNoticeUp\(\)\) holdCookieNotice\(true\);/);
  assert.match(dialog, /getPropertyValue\("--bottom-notice"\) !== ""/);
  // Somebody busy when the moment comes is left to it, and the notice let
  // up; the next page tries again.
  assert.match(
    dialog,
    /if \(welcomeWouldInterrupt\(\)\) \{\s*(?:\/\/[^\n]*\n\s*)*holdCookieNotice\(false\);\s*return;\s*\}/,
  );
  // Released however it closes, or as the shell goes, not by a page changing
  // under it while it is open.
  assert.match(dialog, /if \(!next\) holdCookieNotice\(false\);/);
  assert.match(
    dialog,
    /useEffect\(\(\) => \(\) => holdCookieNotice\(false\), \[\]\);/,
  );
  // "Só uma vez": seen as it opens, so a reload or a visit left with it open
  // does not bring it back; nowhere else. The notice goes first.
  assert.match(
    dialog,
    /opened = true;\s*holdCookieNotice\(true\);\s*markWelcomeSeen\(\);\s*setOpen\(true\);\s*\}, WELCOME_DELAY_MS\)/,
  );
  assert.equal(dialog.match(/markWelcomeSeen\(\)/g)?.length, 1);
  // Creating an account or signing in leaves it open while the sign-in page
  // loads: a click there that let the notice up would draw it under the veil.
  assert.match(dialog, /href=\{`\/\$\{lang\}\/login\?mode=signup`\}/);
  assert.match(dialog, /href=\{`\/\$\{lang\}\/login`\}/);
  assert.doesNotMatch(dialog, /onClick=/);
  // Focus starts on the dialog itself: opened by itself, before any key, a
  // button given focus was drawn ringed on the first paint.
  assert.match(dialog, /<Dialog\.Content\s+ref=\{popup\}/);
  assert.match(dialog, /initialFocus=\{popup\}/);
  for (const line of [
    /"Seus jogos\.", "Your games\.", "Tus juegos\."/,
    /"Suas jornadas\.", "Your journeys\.", "Tus recorridos\."/,
    /"Uma comunidade que joga junto\.",\s*"A community that plays together\.",\s*"Una comunidad que juega unida\."/,
  ])
    assert.match(dialog, line);

  const notice = await read(
    "src/features/cookies/components/cookie-consent.tsx",
  );
  assert.match(notice, /const held = useCookieNoticeHeld\(\);/);
  assert.match(notice, /\{ready && !acknowledged && !held && \(/);
});

/** A browser's storage, or one that refuses (a strict private window). */
class MemoryStorage {
  readonly items = new Map<string, string>();
  constructor(readonly refuses = false) {}
  getItem(key: string) {
    if (this.refuses) throw new Error("SecurityError");
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.refuses) throw new Error("SecurityError");
    this.items.set(key, value);
  }
}

test("the welcome, once marked, is seen in this browser", () => {
  const browse = (local: MemoryStorage, session = new MemoryStorage()) =>
    Object.assign(globalThis, {
      window: { localStorage: local, sessionStorage: session },
    });
  try {
    // A browser that kept the mark from an earlier visit.
    const earlier = new MemoryStorage();
    earlier.setItem(WELCOME_SEEN_KEY, "2026-10-21T12:00:00.000Z");
    browse(earlier);
    assert.equal(readWelcomeContext(false).seen, true);

    // A first visit: not seen until it opens, then seen, in localStorage.
    const local = new MemoryStorage();
    browse(local);
    assert.equal(readWelcomeContext(false).seen, false);
    assert.equal(shouldWelcome(readWelcomeContext(false), 3), true);
    markWelcomeSeen();
    assert.ok(local.items.get(WELCOME_SEEN_KEY));
    assert.equal(shouldWelcome(readWelcomeContext(false), 3), false);

    // Without localStorage, the tab's storage keeps it.
    const session = new MemoryStorage();
    browse(new MemoryStorage(true), session);
    markWelcomeSeen();
    assert.equal(session.items.get(WELCOME_SEEN_KEY), "1");
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});

test("the pages read before the welcome are kept where its seen mark is", () => {
  const browse = (local: MemoryStorage, session = new MemoryStorage()) =>
    Object.assign(globalThis, {
      window: { localStorage: local, sessionStorage: session },
    });
  const kept = (storage: MemoryStorage) =>
    JSON.parse(storage.items.get(WELCOME_PAGES_KEY) ?? "null");
  try {
    // In localStorage, so the pages of an earlier visit count too.
    const local = new MemoryStorage();
    browse(local);
    assert.equal(countWelcomePage("/pt-BR"), 1);
    assert.equal(countWelcomePage("/pt-BR"), 1);
    assert.equal(countWelcomePage("/pt-BR/about"), 2);
    assert.deepEqual(kept(local), { count: 2, last: "/pt-BR/about" });
    browse(local);
    assert.equal(countWelcomePage("/pt-BR/branding"), 3);

    // Something else under the key is nothing read.
    const odd = new MemoryStorage();
    odd.setItem(WELCOME_PAGES_KEY, JSON.stringify({ count: "9", last: "/" }));
    browse(odd);
    assert.equal(countWelcomePage("/pt-BR"), 1);

    // Without localStorage, the tab's storage keeps them.
    const session = new MemoryStorage();
    browse(new MemoryStorage(true), session);
    assert.equal(countWelcomePage("/pt-BR"), 1);
    assert.equal(countWelcomePage("/pt-BR/about"), 2);
    assert.deepEqual(kept(session), { count: 2, last: "/pt-BR/about" });

    // A localStorage that still reads but no longer writes (full): the
    // tab's record is the later one, and the count goes on from it.
    const full = new MemoryStorage();
    full.setItem(
      WELCOME_PAGES_KEY,
      JSON.stringify({ count: 1, last: "/pt-BR" }),
    );
    full.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const tab = new MemoryStorage();
    browse(full, tab);
    assert.equal(countWelcomePage("/pt-BR/about"), 2);
    assert.equal(countWelcomePage("/pt-BR/branding"), 3);
    assert.deepEqual(kept(tab), { count: 3, last: "/pt-BR/branding" });

    // Neither storage: this page load holds them, across its links. Last,
    // as that record stays for the rest of this process.
    browse(new MemoryStorage(true), new MemoryStorage(true));
    assert.equal(countWelcomePage("/pt-BR"), 1);
    assert.equal(countWelcomePage("/pt-BR/about"), 2);
    assert.equal(countWelcomePage("/pt-BR/about"), 2);
    assert.equal(countWelcomePage("/pt-BR/branding"), 3);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});

test("the sign-in picture is the day's game, the same all day", async () => {
  // `access-art.ts` is server-only: the marker resolves only under the
  // react-server condition, so the choice runs in a child process.
  const script = `
    const { gameOfTheDay } = await import("./src/features/auth/server/access-art.ts");
    const shelf = JSON.parse(process.env.SHELF);
    const day = Date.UTC(2026, 9, 21);
    const pick = (games, at) => gameOfTheDay(games, at)?.id ?? null;
    console.log(JSON.stringify({
      morning: pick(shelf, day + 60_000),
      night: pick(shelf, day + 86_399_000),
      reordered: pick([...shelf].reverse(), day + 43_200_000),
      tomorrow: pick(shelf, day + 86_400_000),
      week: Array.from({ length: 7 }, (_, n) => pick(shelf, day + n * 86_400_000)),
      bare: pick(shelf.map((game) => ({ ...game, heroUrl: null })), day),
    }));
  `;
  const shelf = [
    {
      id: 30,
      heroUrl: "https://images.igdb.com/igdb/image/upload/t_1080p/c.jpg",
    },
    {
      id: 10,
      heroUrl: "https://images.igdb.com/igdb/image/upload/t_1080p/a.jpg",
    },
    { id: 50, heroUrl: null },
    {
      id: 20,
      heroUrl: "https://images.igdb.com/igdb/image/upload/t_1080p/b.jpg",
    },
  ];
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--no-warnings",
      "--input-type=module",
      "-e",
      script,
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, SHELF: JSON.stringify(shelf) },
      timeout: 120_000,
    },
  );
  const picks = JSON.parse(stdout.trim().split("\n").pop()!);
  // The same game from the first minute of the UTC day to the last, in
  // whatever order the shelf comes: a refresh mid sign-in keeps the picture.
  assert.equal(picks.night, picks.morning);
  assert.equal(picks.reordered, picks.morning);
  // Another the next day, every pictured game in turn, never one without.
  assert.notEqual(picks.tomorrow, picks.morning);
  assert.deepEqual(new Set(picks.week), new Set([10, 20, 30]));
  assert.equal(picks.bare, null);
});

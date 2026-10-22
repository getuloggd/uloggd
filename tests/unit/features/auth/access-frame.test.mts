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
  WELCOME_SEEN_KEY,
  markWelcomeSeen,
  readWelcomeContext,
  shouldWelcome,
} from "@/features/auth/welcome.ts";
import {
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

test("the welcome opens for a first visit only", () => {
  const first = {
    seen: false,
    returning: false,
    automated: false,
    e2e: false,
    optedIn: false,
  };
  assert.equal(shouldWelcome(first), true);
  // Shown before, a browser that has signed in, a crawler.
  assert.equal(shouldWelcome({ ...first, seen: true }), false);
  assert.equal(shouldWelcome({ ...first, returning: true }), false);
  assert.equal(shouldWelcome({ ...first, automated: true }), false);
  // The specs' server: only for a spec that asks, and still only once.
  assert.equal(shouldWelcome({ ...first, e2e: true }), false);
  assert.equal(
    shouldWelcome({ ...first, e2e: true, optedIn: true, automated: true }),
    true,
  );
  assert.equal(
    shouldWelcome({ ...first, e2e: true, optedIn: true, seen: true }),
    false,
  );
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
  // Held from the decision on, released however it closes, or as the shell
  // goes.
  assert.match(
    dialog,
    /if \(!shouldWelcome\(readWelcomeContext\(e2e\)\)\) return;\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*holdCookieNotice\(true\);/,
  );
  assert.match(dialog, /if \(!next\) holdCookieNotice\(false\);/);
  assert.match(
    dialog,
    /return \(\) => \{\s*window\.clearTimeout\(opening\);\s*holdCookieNotice\(false\);\s*\};/,
  );
  // "Só uma vez": seen as it opens, so a reload or a visit left with it open
  // does not bring it back; nowhere else.
  assert.match(
    dialog,
    /window\.setTimeout\(\(\) => \{\s*markWelcomeSeen\(\);\s*setOpen\(true\);\s*\}, WELCOME_DELAY_MS\)/,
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
    assert.equal(shouldWelcome(readWelcomeContext(false)), true);
    markWelcomeSeen();
    assert.ok(local.items.get(WELCOME_SEEN_KEY));
    assert.equal(shouldWelcome(readWelcomeContext(false)), false);

    // Without localStorage, the tab's storage keeps it.
    const session = new MemoryStorage();
    browse(new MemoryStorage(true), session);
    markWelcomeSeen();
    assert.equal(session.items.get(WELCOME_SEEN_KEY), "1");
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

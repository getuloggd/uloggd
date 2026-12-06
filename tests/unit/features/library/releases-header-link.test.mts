import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReleasesHeaderLink } from "@/features/library/components/releases-header-link.tsx";

/**
 * The release calendar moved from the account menu to the header (2026-12-06),
 * an icon link beside the wallet and the bell, for whoever is signed in.
 */

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

test("the header link names the calendar in each language and wears the header's icon rule", () => {
  for (const [lang, label] of [
    ["pt-BR", "Lançamentos"],
    ["en", "Releases"],
    ["es", "Lanzamientos"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(ReleasesHeaderLink, { lang }),
    );
    assert.match(html, /^<a class="header-wallet-link"/);
    assert.ok(html.includes(`href="/${lang}/releases"`), html);
    assert.ok(html.includes(`aria-label="${label}"`), html);
    assert.match(html, /lucide-calendar-days/);
  }
});

test("both headers show it to a signed-in reader, and the account menu no longer does", async () => {
  const [desktop, mobile, menu] = await Promise.all([
    read("src/app/[lang]/(platform)/layout.tsx"),
    read("src/components/layout/platform-navigation.tsx"),
    read("src/components/layout/account-menu.tsx"),
  ]);
  assert.match(
    desktop,
    /\{user \? \([\s\S]*<QuickCreateAction[\s\S]*<ReleasesHeaderLink lang=\{lang\} \/>[\s\S]*<WalletHeaderLink[\s\S]*\) : \(/,
  );
  assert.match(
    mobile,
    /\{viewerId && \(\s*<>\s*<ReleasesHeaderLink lang=\{lang\} \/>[\s\S]*<WalletHeaderLink/,
  );
  assert.doesNotMatch(menu, /\/releases|CalendarDays/);
});

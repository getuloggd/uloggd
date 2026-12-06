import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MissionsHeaderLink } from "@/features/missions/components/missions-header-link.tsx";

/**
 * Missões has an icon link in the header, beside the release calendar, the
 * wallet and the bell, on the desktop and the phone, for whoever is signed
 * in. Its dot comes from the reader's own missions, asked for after mount,
 * so the server never draws it.
 */

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

test("the header link names Missões in each language and wears the header's icon rule", () => {
  for (const [lang, label] of [
    ["pt-BR", "Missões"],
    ["en", "Missions"],
    ["es", "Misiones"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(MissionsHeaderLink, { lang }),
    );
    assert.match(html, /^<a class="header-wallet-link"/);
    assert.ok(html.includes(`href="/${lang}/missions"`), html);
    assert.ok(html.includes(`aria-label="${label}"`), html);
    assert.match(html, /lucide-target/);
    assert.doesNotMatch(html, /data-missions-pending/);
  }
});

test("both headers show it after the release calendar and before the wallet", async () => {
  const [desktop, mobile, proxy] = await Promise.all([
    read("src/app/[lang]/(platform)/layout.tsx"),
    read("src/components/layout/platform-navigation.tsx"),
    read("src/proxy.ts"),
  ]);
  assert.match(
    desktop,
    /\{user \? \([\s\S]*<ReleasesHeaderLink lang=\{lang\} \/>\s*<MissionsHeaderLink lang=\{lang\} \/>[\s\S]*<WalletHeaderLink[\s\S]*\) : \(/,
  );
  assert.match(
    mobile,
    /\{viewerId && \(\s*<>\s*<ReleasesHeaderLink lang=\{lang\} \/>\s*<MissionsHeaderLink lang=\{lang\} \/>[\s\S]*<WalletHeaderLink/,
  );
  assert.match(proxy, /"missions",/);
});

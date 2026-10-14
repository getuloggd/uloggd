import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  ARCADE_CONSENT_VERSION,
  arcadeConsentText,
  arcadeCountryName,
  arcadeNicknameWarning,
  arcadeNoticeText,
} from "@/features/arcade/consent";

/**
 * The consent route stores the sha256 of what these render, and the dialog
 * shows the same string, so the wording is a record: pt-BR is `arcade.md`
 * 4.6 word for word, and every change is a new version.
 */

const LOCALES = ["pt-BR", "en", "es"] as const;
const fields = {
  game_name: "Bom Jogo",
  controller_name: "Acme",
  controller_country: "BR",
  mode: "live",
} as const;

async function design() {
  return readFile(
    path.join(process.cwd(), "docs/architecture/arcade.md"),
    "utf8",
  );
}

test("the pt-BR notice and consent are the design's sentences", async () => {
  const doc = await design();
  const notice = arcadeNoticeText("pt-BR", {
    host: "{host}",
    controller_name: "{controller_name}",
    controller_country: "BR",
  }).replace("(Brasil)", "({país})");
  assert.ok(doc.includes(`"${notice}"`), notice);
  const consent = arcadeConsentText("pt-BR", {
    game_name: "{jogo}",
    controller_name: "{controller_name}",
    controller_country: "BR",
    mode: "live",
  }).replace("(Brasil)", "({país})");
  assert.ok(doc.includes(`"${consent}"`), consent);
  assert.ok(doc.includes(`"${arcadeNicknameWarning("pt-BR")}"`));
});

test("a controller outside Brazil and an owner's test each add their sentence", () => {
  for (const locale of LOCALES) {
    const plain = arcadeConsentText(locale, fields);
    const abroad = arcadeConsentText(locale, {
      ...fields,
      controller_country: "US",
    });
    const tested = arcadeConsentText(locale, { ...fields, mode: "test" });
    assert.ok(abroad.length > plain.length, locale);
    assert.ok(tested.length > plain.length, locale);
    assert.notEqual(abroad, tested);
  }
  assert.match(
    arcadeConsentText("pt-BR", { ...fields, controller_country: "us" }),
    /Os dados serão tratados fora do Brasil\.$/,
  );
  assert.match(
    arcadeConsentText("pt-BR", { ...fields, mode: "test" }),
    /Versão não revisada\.$/,
  );
});

test("each locale renders its own text, deterministically, with no long dash", () => {
  const texts = LOCALES.map((locale) => arcadeConsentText(locale, fields));
  assert.equal(new Set(texts).size, 3);
  for (const locale of LOCALES) {
    assert.equal(
      arcadeConsentText(locale, fields),
      arcadeConsentText(locale, fields),
    );
    for (const text of [
      arcadeConsentText(locale, { ...fields, mode: "test" }),
      arcadeNoticeText(locale, {
        host: "game.example.com",
        controller_name: "Acme",
        controller_country: "DE",
      }),
      arcadeNicknameWarning(locale),
    ])
      assert.ok(!text.includes(String.fromCharCode(0x2014)), text);
  }
  assert.equal(ARCADE_CONSENT_VERSION, "2026-10-13");
});

test("a country is named from the table, never from the runtime's own CLDR data", () => {
  const abroad = { ...fields, controller_country: "TR" } as const;
  const rendered = LOCALES.map((locale) => arcadeConsentText(locale, abroad));
  // The dialog renders in a browser and the route in Node, whose region
  // names differ between versions: the text cannot depend on either.
  const intl = Intl as unknown as { DisplayNames: unknown };
  const original = intl.DisplayNames;
  intl.DisplayNames = class {
    of() {
      return "Somewhere else";
    }
  };
  try {
    assert.deepEqual(
      LOCALES.map((locale) => arcadeConsentText(locale, abroad)),
      rendered,
    );
  } finally {
    intl.DisplayNames = original;
  }
  assert.match(rendered[1], /^Acme \(Türkiye\), responsible for Bom Jogo/);
  assert.equal(arcadeCountryName("cz", "es"), "Chequia");
  assert.equal(arcadeCountryName("BR", "pt-BR"), "Brasil");
  assert.equal(arcadeCountryName("QQ", "en"), "QQ");
});

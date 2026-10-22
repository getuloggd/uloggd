import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  otpBackspace,
  otpDelete,
  otpDigits,
  otpInput,
  otpMove,
  otpPaste,
  otpReachable,
} from "@/components/ui/otp-input-model.ts";
import { OtpInput } from "@/components/ui/otp-input.tsx";
import { MfaChallenge } from "@/features/auth/components/mfa-challenge.tsx";
import { MfaChallengeSkeleton } from "@/features/auth/components/mfa-challenge-frame.tsx";
import {
  accessCardClass,
  accessColumnClass,
  accessPageClass,
} from "@/features/auth/components/auth-ui.ts";
import {
  formatRecoveryCode,
  isRecoveryCode,
} from "@/features/auth/recovery-code.ts";
import { parseSecondFactorCode } from "@/features/settings/second-factor-code.ts";

/**
 * The one-time code field: six cells holding one value with no gaps, the way
 * the sign-in step and the security settings ask for an authenticator code.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("a pasted or autofilled code fills every cell, whatever is around it", () => {
  for (const pasted of ["123456", "123 456", "123-456", " 123456\n"])
    for (const cell of [0, 2, 5])
      assert.deepEqual(otpPaste("", cell, pasted), {
        value: "123456",
        focus: 5,
      });
  // Over a code already there, and with words around it from a message.
  assert.deepEqual(otpPaste("987", 1, "Seu código: 123456"), {
    value: "123456",
    focus: 5,
  });
  // More digits than cells keeps the first six.
  assert.equal(otpPaste("", 0, "1234567")?.value, "123456");
  // Part of a code is written from the cell onwards, over what was there.
  assert.deepEqual(otpPaste("12", 2, "34"), { value: "1234", focus: 4 });
  assert.deepEqual(otpPaste("12345", 1, "99"), { value: "19945", focus: 3 });
  // Nothing to take: nothing changes.
  assert.equal(otpPaste("12", 2, "abc"), null);
  assert.equal(otpDigits("12-34 56"), "123456");
});

test("typing writes the digit and moves on, and never leaves a gap", () => {
  assert.deepEqual(otpInput("", 0, "1"), { value: "1", focus: 1 });
  assert.deepEqual(otpInput("12", 2, "3"), { value: "123", focus: 3 });
  // The last cell keeps focus once the code is whole.
  assert.deepEqual(otpInput("12345", 5, "6"), { value: "123456", focus: 5 });
  // A cell past the first empty one writes into the first empty one.
  assert.deepEqual(otpInput("12", 4, "7"), { value: "127", focus: 3 });
  // Replacing a digit: selected (only the new one arrives) or with the
  // caret beside it (both arrive, either side).
  assert.deepEqual(otpInput("123456", 2, "9"), { value: "129456", focus: 3 });
  assert.deepEqual(otpInput("123456", 2, "39"), { value: "129456", focus: 3 });
  assert.deepEqual(otpInput("123456", 2, "93"), { value: "129456", focus: 3 });
  // Letters are ignored.
  assert.equal(otpInput("12", 2, "a"), null);
  assert.equal(otpInput("12", 1, "2a"), null);
  // Several digits at once is the phone's autofill or a paste.
  assert.deepEqual(otpInput("", 0, "123456"), { value: "123456", focus: 5 });
  // An emptied cell with no Backspace event (some phone keyboards).
  assert.deepEqual(otpInput("123", 1, ""), { value: "13", focus: 1 });
  assert.equal(otpInput("12", 2, ""), null);
});

test("Backspace clears the cell, then steps back and clears the one before", () => {
  // From the end of a whole code: the last digit goes, focus stays.
  assert.deepEqual(otpBackspace("123456", 5), { value: "12345", focus: 5 });
  // From an empty cell: back one, and that digit goes.
  assert.deepEqual(otpBackspace("12345", 5), { value: "1234", focus: 4 });
  assert.deepEqual(otpBackspace("12", 2), { value: "1", focus: 1 });
  // In the middle, the digits after it close up.
  assert.deepEqual(otpBackspace("123456", 2), { value: "12456", focus: 2 });
  // Nothing before the first cell.
  assert.deepEqual(otpBackspace("", 0), { value: "", focus: 0 });
  assert.deepEqual(otpDelete("123", 0), { value: "23", focus: 0 });
  assert.deepEqual(otpDelete("123", 3), { value: "123", focus: 3 });
});

test("the arrows, Home and End move between cells, no further than the code", () => {
  assert.equal(otpMove("123", 2, "ArrowLeft"), 1);
  assert.equal(otpMove("123", 0, "ArrowLeft"), 0);
  assert.equal(otpMove("123", 2, "ArrowRight"), 3);
  assert.equal(otpMove("123", 3, "ArrowRight"), 3);
  assert.equal(otpMove("123456", 5, "ArrowRight"), 5);
  assert.equal(otpMove("123", 2, "Home"), 0);
  assert.equal(otpMove("123", 0, "End"), 3);
  assert.equal(otpMove("123456", 0, "End"), 5);
  assert.equal(otpMove("123", 1, "a"), null);
  assert.equal(otpReachable(""), 0);
  assert.equal(otpReachable("123456"), 5);
});

test("the field is six named cells in one group, autofill on the first", () => {
  for (const [lang, digit] of [
    ["pt-BR", "Dígito 1 de 6"],
    ["en", "Digit 1 of 6"],
    ["es", "Dígito 1 de 6"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(OtpInput, {
        lang,
        value: "12",
        onChange: () => {},
        label: "Código",
        describedBy: "help",
      }),
    );
    assert.match(html, /^<div role="group" aria-label="Código"/);
    assert.match(html, /aria-describedby="help"/);
    const cells = html.match(/<input[^>]*>/g) ?? [];
    assert.equal(cells.length, 6);
    assert.ok(cells[0].includes(`aria-label="${digit}"`), lang);
    assert.ok(cells[5].includes(`aria-label="${digit.replace("1", "6")}"`));
    // The phones' one-time code autofill looks for this, on one cell.
    assert.match(cells[0], /autoComplete="one-time-code"/);
    assert.equal(html.match(/one-time-code/g)?.length, 1);
    assert.ok(cells.every((cell) => cell.includes('inputMode="numeric"')));
    // No length cap: the autofill puts the whole code in one cell.
    assert.ok(cells.every((cell) => !/maxLength/i.test(cell)));
    // One stop in the tab order, where the next digit goes.
    assert.deepEqual(
      cells.map((cell) => /tabindex="0"/i.test(cell)),
      [false, false, true, false, false, false],
    );
    assert.match(cells[0], /value="1"/);
    assert.match(cells[2], /value=""/);
  }
  const invalid = renderToStaticMarkup(
    createElement(OtpInput, {
      lang: "pt-BR",
      value: "",
      onChange: () => {},
      labelledBy: "x",
      invalid: true,
      disabled: true,
    }),
  );
  assert.equal(invalid.match(/aria-invalid="true"/g)?.length, 6);
  assert.equal(invalid.match(/disabled=""/g)?.length, 6);
  assert.match(invalid, /aria-labelledby="x"/);
});

test("the field reads the tokens and leaves motion to the reader's choice", async () => {
  const source = await read("src/components/ui/otp-input.tsx");
  // The brand ring the other inputs draw, and no stock palette or fixed type.
  assert.match(source, /focus-visible:outline-brand/);
  assert.doesNotMatch(source, /text-(xs|sm|base)\b|#[0-9a-f]{3,6}\b/i);
  // The shake waits for both ways of asking for less motion.
  assert.match(source, /const still = useStill\(\);/);
  assert.match(source, /if \(!invalid \|\| still\) return;/);
});

test("a recovery code is typed as five, a dash, five", () => {
  assert.equal(formatRecoveryCode("AbC12x9Yz0"), "AbC12-x9Yz0");
  assert.equal(formatRecoveryCode("AbC12 x9Yz0"), "AbC12-x9Yz0");
  assert.equal(formatRecoveryCode("AbC12-x9Yz0-extra"), "AbC12-x9Yz0");
  assert.equal(formatRecoveryCode("AbC12"), "AbC12");
  // Backspace over the dash leaves the first half.
  assert.equal(formatRecoveryCode("AbC12-"), "AbC12");
  assert.equal(formatRecoveryCode("AbC12x"), "AbC12-x");
  assert.equal(isRecoveryCode("AbC12-x9Yz0"), true);
  assert.equal(isRecoveryCode("AbC12-x9Yz"), false);
  // What the field gives is what settings and the API read as one.
  assert.deepEqual(parseSecondFactorCode(formatRecoveryCode("AbC12x9Yz0")), {
    kind: "backup",
    code: "AbC12-x9Yz0",
  });
});

test("the sign-in code step offers to trust the device only where it works", async () => {
  const page = await read("src/app/[lang]/(access)/auth/mfa/page.tsx");
  // The pending challenge's cookie with no session yet: the only path on
  // which Better Auth reads trustDevice.
  assert.match(
    page,
    /<MfaChallenge\s+lang=\{lang\}\s+canTrustDevice=\{pending && !current\}\s+signedIn=\{current !== null\}\s*\/>/,
  );
  for (const [lang, trust] of [
    ["pt-BR", "Confiar neste dispositivo por 30 dias"],
    ["en", "Trust this device for 30 days"],
    ["es", "Confiar en este dispositivo durante 30 días"],
  ] as const) {
    // As the page draws it: the trust row only with no session yet.
    const draw = (canTrustDevice: boolean) =>
      renderToStaticMarkup(
        createElement(MfaChallenge, {
          lang,
          canTrustDevice,
          signedIn: !canTrustDevice,
        }),
      );
    assert.ok(draw(true).includes(trust), lang);
    assert.ok(!draw(false).includes(trust), lang);
    assert.equal(draw(false).match(/role="checkbox"/g), null);
    // The authenticator's code is the six cells of the one-time code field.
    assert.equal(draw(false).match(/<input type="text"/g)?.length, 6);
  }
  const form = await read("src/features/auth/components/mfa-challenge.tsx");
  assert.match(form, /const trust = canTrustDevice && trustDevice;/);
  // The authenticator's code goes the moment it is whole; the destination
  // still goes through the same check.
  assert.match(form, /onComplete=\{\(value\) => void verify\(value\)\}/);
  assert.match(
    form,
    /window\.location\.replace\(safeInternalNext\(searchParams\.get\("next"\), lang\)\)/,
  );
  // The stylesheet it had is gone; the page and its wait state share a frame.
  assert.doesNotMatch(form, /mfa\.css/);
  assert.match(page, /<MfaChallengeFrame>/);
});

test("the code fits a 320px phone at the largest reading size", async () => {
  // The reading sizes a reader can pick, and how large the largest one is.
  const preferences = await read(
    "src/features/settings/interface-preferences.ts",
  );
  assert.match(
    preferences,
    /export type ReadingSize = "standard" \| "large" \| "extra-large";/,
  );
  const base = await read("src/styles/base.css");
  const largest =
    /:root\[data-reading-size="extra-large"\] \{\s*--interface-root-font-size: (\d+)%;/.exec(
      base,
    );
  assert.ok(largest, "the largest reading size moved");
  const rem = (16 * Number(largest[1])) / 100;
  // Tailwind's spacing unit is a quarter of a rem.
  const unit = (source: string, pattern: RegExp) => {
    const found = pattern.exec(source);
    assert.ok(found, `${pattern} is gone`);
    return (Number(found[1]) / 4) * rem;
  };
  const field = await read("src/components/ui/otp-input.tsx");
  const row = /const rowClass =\s*"([^"]+)"/.exec(field)?.[1] ?? "";
  const cell = /const cellClass = cn\(\s*"([^"]+)"/.exec(field)?.[1] ?? "";
  // The sign-in pages' frame since 2026-10-21 (`(access)/layout.tsx`): the
  // page's gutter, the card's rim and the form column's own padding, the
  // same around every step, the code step's among them.
  const page = accessPageClass;
  const card = accessCardClass;
  const column = accessColumnClass;
  // Six cells at their floor and five gaps, inside the page's gutter, the
  // card's rim and 1px border and the column's padding. min-w-8 and gap-2
  // crossed the card's edge on both sides at 124%.
  const code =
    6 * unit(cell, /(?:^| )min-w-(\d+(?:\.\d+)?)(?: |$)/) +
    5 * unit(row, /(?:^| )gap-(\d+(?:\.\d+)?)(?: |$)/);
  const room =
    320 -
    2 -
    2 * unit(page, /(?:^| )px-(\d+)(?: |$)/) -
    2 * unit(card, /(?:^| )p-(\d+)(?: |$)/) -
    2 * unit(column, /(?:^| )px-(\d+)(?: |$)/);
  assert.ok(code <= room, `${code}px of code in ${room}px`);
  // A cell's floor is its digit's type size, so the digit always fits it.
  assert.match(cell, /(?:^| )min-w-6 /);
  assert.match(field, /"text-center text-24 /);
  // Anything that still overflows runs off the end, never past the first
  // cell; the settings dialogs that start the row at the left keep doing so.
  assert.match(row, /(?:^| )justify-center-safe /);
  const startAligned = renderToStaticMarkup(
    createElement(OtpInput, {
      lang: "pt-BR",
      value: "",
      onChange: () => {},
      label: "Código",
      className: "justify-start",
    }),
  );
  const group = /^<div role="group"[^>]* class="([^"]+)"/.exec(
    startAligned,
  )?.[1];
  assert.ok(group?.split(" ").includes("justify-start"));
  assert.ok(!group?.split(" ").includes("justify-center-safe"));
  // The route's skeleton draws its cells at the field's size and spacing.
  const sizing = (classes: string) =>
    classes
      .split(" ")
      .filter((name) => /^(?:sm:)?(?:h|w|min-w|max-w|flex|gap)-/.test(name))
      .sort();
  const waiting = renderToStaticMarkup(
    createElement(MfaChallengeSkeleton, { trust: false }),
  );
  const waitingRow =
    /<span class="mt-6 (flex w-full min-w-0 justify-center-safe [^"]+)"><span class="([^"]+)">/.exec(
      waiting,
    );
  assert.ok(waitingRow, "the skeleton's code row moved");
  assert.deepEqual(sizing(waitingRow[1]), sizing(row));
  assert.deepEqual(sizing(waitingRow[2]), sizing(cell));
});

test("the method picker stacks rather than spilling a label", async () => {
  const form = await read("src/features/auth/components/mfa-challenge.tsx");
  // A row that wraps, and options no narrower than their labels: at the
  // largest reading size on a 320px phone no two labels fit side by side,
  // and a grid of two columns pushed them out of their halves.
  assert.match(
    form,
    /const pickerClass =\s*"mt-6 flex w-full flex-wrap gap-1 rounded-12 border border-line bg-inset p-1";/,
  );
  assert.match(
    form,
    /const optionItemClass = "group block min-w-max flex-1 rounded-8";/,
  );
  assert.doesNotMatch(form, /grid-cols-2/);
  // "Recovery", like "Recuperação" and "Recuperación": "Recovery code" ran
  // out of its half at 320px even at the standard size.
  for (const [lang, totp, backup] of [
    ["pt-BR", "Autenticador", "Recuperação"],
    ["en", "Authenticator", "Recovery"],
    ["es", "Autenticador", "Recuperación"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(MfaChallenge, {
        lang,
        canTrustDevice: false,
        signedIn: true,
      }),
    );
    const options = [
      ...html.matchAll(
        /<span[^>]*role="radio"[^>]*>([\s\S]*?)<\/span><span[^>]*ui-radio-indicator/g,
      ),
    ].map(([, inner]) => inner.replace(/<[^>]+>/g, ""));
    assert.deepEqual(options, [totp, backup], lang);
  }
  // The skeleton's picker is the same track around two options, stacked
  // below the width at which the Portuguese ones stack.
  const waiting = renderToStaticMarkup(
    createElement(MfaChallengeSkeleton, { trust: false }),
  );
  assert.match(
    waiting,
    /<span class="mt-6 flex w-full flex-wrap gap-1 skeleton-block rounded-12 border border-transparent p-1">(<span class="min-h-10 min-w-full flex-1 pointer-coarse:min-h-11 @min-\[calc\(12\.75rem\+37px\)\]\/mfa:min-w-0"><\/span>){2}<\/span>/,
  );
  assert.match(
    form,
    /const optionClass =\s*"flex min-h-10 [^"]*pointer-coarse:min-h-11/,
  );
});

test("an error under the code leaves the code where it was", async () => {
  // The card hangs from a fixed offset rather than being centred: centred,
  // the error under the code moved the code up by half the error's height,
  // and back down when the next digit cleared it. The sign-in pages' frame
  // holds it since 2026-10-21 (`accessPageClass`), and the form's column
  // starts at its top.
  const page = accessPageClass;
  assert.match(page, /(?:^| )content-start(?: |$)/);
  assert.match(
    page,
    /(?:^| )sm:pt-\[max\(1\.5rem,calc\(50dvh-23rem\)\)\](?: |$)/,
  );
  for (const frame of [page, accessCardClass, accessColumnClass])
    assert.doesNotMatch(
      frame,
      /(?:^| )(?:place-items-center|items-center|content-center|align-middle)(?: |$)/,
    );
  // The error is drawn under the code, in the code's own column.
  const form = await read("src/features/auth/components/mfa-challenge.tsx");
  assert.match(
    form,
    /<div className="flex min-w-0 flex-col gap-2\.5">\s*\{method === "totp" \? \([\s\S]*\{message && \(\s*<p\s+id="mfa-problem"\s+role="alert"/,
  );
});

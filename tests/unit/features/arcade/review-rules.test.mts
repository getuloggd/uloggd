import assert from "node:assert/strict";
import test from "node:test";
import { ARCADE_CHECKLIST } from "@/features/arcade/contracts";
import {
  REVIEW_PLAY_SECONDS,
  approveBlock,
  approveBlockText,
  checklistBody,
  checklistComplete,
  clockText,
  isDesktopChromium,
  playSecondsLeft,
} from "@/features/arcade/components/moderation/review-rules";

/**
 * What the review console says before the database does: Aprovar waits for
 * the claim, three minutes of persona play and the whole checklist, and the
 * reviewer is told which of them is missing, in that order.
 */

const all = Object.fromEntries(ARCADE_CHECKLIST.map((key) => [key, true]));
const claim = (played: number, mine = true) => ({
  claimed_until: "2026-10-13T12:00:00Z",
  mine,
  persona: { subject: "s", nickname: "Lobo Azul 42" },
  played_seconds: played,
});

test("three minutes of persona play, counted down to zero and never below", () => {
  assert.equal(REVIEW_PLAY_SECONDS, 180);
  assert.equal(playSecondsLeft(0), 180);
  assert.equal(playSecondsLeft(null), 180);
  assert.equal(playSecondsLeft(179.9), 1);
  assert.equal(playSecondsLeft(180), 0);
  assert.equal(playSecondsLeft(900), 0);
  assert.equal(clockText(65), "1:05");
  assert.equal(clockText(0), "0:00");
  assert.equal(clockText(-4), "0:00");
});

test("Aprovar waits for the claim, then the play, then the checklist", () => {
  const release = { item_kind: "release" as const };
  assert.equal(approveBlock({ ...release, claim: null }, all), "claim");
  assert.equal(
    approveBlock({ ...release, claim: claim(400, false) }, all),
    "claimed_by_other",
  );
  assert.equal(
    approveBlock({ ...release, claim: claim(120) }, all),
    "play_time",
  );
  assert.equal(
    approveBlock({ ...release, claim: claim(200) }, {}),
    "checklist",
  );
  assert.equal(approveBlock({ ...release, claim: claim(200) }, all), null);
  // A store page has nothing to play: the claim is enough.
  assert.equal(
    approveBlock({ item_kind: "listing", claim: claim(0) }, {}),
    null,
  );
  // A re-review plays the live release like a review does.
  assert.equal(
    approveBlock({ item_kind: "rereview", claim: claim(10) }, all),
    "play_time",
  );
});

test("each wait is said in three languages, with the time left", () => {
  for (const block of [
    "claim",
    "claimed_by_other",
    "play_time",
    "checklist",
  ] as const)
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const text = approveBlockText(block, 130, lang);
      assert.ok(text && text.length > 10, `${block} ${lang}`);
      assert.ok(!text.includes(String.fromCharCode(0x2014)));
    }
  assert.match(approveBlockText("play_time", 130, "pt-BR") ?? "", /0:50/);
  assert.equal(approveBlockText(null, 0, "en"), null);
});

test("the checklist goes out whole, every key ticked or not", () => {
  const body = checklistBody({ plays_as_described: true });
  assert.deepEqual(Object.keys(body).sort(), [...ARCADE_CHECKLIST].sort());
  assert.equal(body.plays_as_described, true);
  assert.equal(body.no_clickfix, false);
  assert.equal(checklistComplete(body), false);
  assert.equal(checklistComplete(all), true);
});

test("only desktop Chromium counts as the review browser", () => {
  const chrome =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
  const firefox =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0";
  const safari =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  const android =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
  assert.equal(isDesktopChromium({ userAgent: chrome }), true);
  assert.equal(isDesktopChromium({ userAgent: firefox }), false);
  assert.equal(isDesktopChromium({ userAgent: safari }), false);
  assert.equal(isDesktopChromium({ userAgent: android }), false);
  // The client hints win over the user agent when the browser gives them.
  assert.equal(
    isDesktopChromium({
      userAgent: safari,
      userAgentData: { mobile: false, brands: [{ brand: "Chromium" }] },
    }),
    true,
  );
  assert.equal(
    isDesktopChromium({
      userAgent: chrome,
      userAgentData: { mobile: true, brands: [{ brand: "Chromium" }] },
    }),
    false,
  );
});

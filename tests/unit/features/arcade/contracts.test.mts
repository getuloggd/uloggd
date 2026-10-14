import assert from "node:assert/strict";
import test from "node:test";
import { nicknameAllowed, nicknameSchema } from "@/features/arcade/contracts";

/**
 * The dialog's nickname rule answers before the database does, so it has to
 * refuse what `private.arcade_nickname_valid` (0127) refuses: a name that
 * draws nothing would otherwise pass the form and fail at the database, or
 * worse, reach a game and Settings as a blank.
 */

test("a nickname that draws nothing is refused, as the database refuses it", () => {
  // Two Hangul fillers: two characters long, and nothing on the screen.
  assert.equal(nicknameAllowed("\u3164\u3164"), false);
  assert.equal(nicknameSchema.safeParse("\u3164\u3164").success, false);
  // A soft hyphen hides inside a name that otherwise reads as another.
  assert.equal(nicknameAllowed("Ana\u00adBia"), false);
  for (const hidden of [
    "\u034f", // the combining grapheme joiner
    "\u115f", // the Hangul choseong filler
    "\u1160", // the Hangul jungseong filler
    "\u17b4", // a Khmer inherent vowel
    "\u180e", // the Mongolian vowel separator
    "\uffa0", // the halfwidth Hangul filler
    "\ufffa", // an interlinear annotation mark
    "\u{e0041}", // a tag character
    "\u200b", // a zero-width space
    "\u202e", // a right-to-left override
    "\u0007", // a control character
  ])
    assert.equal(
      nicknameAllowed(`Ana${hidden}Bia`),
      false,
      `U+${hidden.codePointAt(0)!.toString(16).toUpperCase()} passed`,
    );
});

test("a nickname in any script, of 2 to 32 characters, is accepted", () => {
  for (const name of ["Ana", "Zoë Lima", "김민수", "Ñandú 42", "ab"])
    assert.equal(nicknameAllowed(name), true, `${name} was refused`);
  assert.equal(nicknameAllowed("a"), false);
  assert.equal(nicknameAllowed("a".repeat(33)), false);
  assert.equal(nicknameAllowed(" Ana"), false);
});

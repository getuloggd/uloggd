/**
 * What the one-time code field does with each key, paste and autofill, kept
 * apart from React so it can be tested on its own (`otp-input.tsx` draws it).
 *
 * The value is one string of digits with no gaps: the cells show it from the
 * left, and focus never rests past the first empty one. A field with a hole
 * in the middle cannot be submitted and cannot be read back to a screen
 * reader as a code, so a cell further right is never typed into first.
 */

export const OTP_LENGTH = 6;

/** Where focus goes and what the value becomes after an edit. */
export type OtpEdit = { value: string; focus: number };

/**
 * The digits in what was pasted or filled in: "123 456", "123-456" and
 * "Seu código: 123456" all hold the same code.
 */
export function otpDigits(text: string) {
  return text.replace(/\D/g, "");
}

/** The furthest cell focus may rest on: the first empty one, or the last. */
export function otpReachable(value: string, length = OTP_LENGTH) {
  return Math.min(value.length, length - 1);
}

/**
 * Text arriving in cell `index`, from a paste or from the phone's one-time
 * code autofill (which puts the whole code in the focused cell). A whole code
 * fills every cell wherever it lands; part of one is written from the cell
 * onwards, over what was there.
 */
export function otpPaste(
  value: string,
  index: number,
  text: string,
  length = OTP_LENGTH,
): OtpEdit | null {
  const digits = otpDigits(text);
  if (!digits) return null;
  if (digits.length >= length)
    return { value: digits.slice(0, length), focus: length - 1 };
  const at = Math.min(index, value.length);
  const next = (
    value.slice(0, at) +
    digits +
    value.slice(at + digits.length)
  ).slice(0, length);
  return { value: next, focus: Math.min(at + digits.length, length - 1) };
}

/**
 * A cell's input event: `raw` is the cell's text after the browser applied
 * it. The cell's digit is selected when it takes focus, so typing replaces
 * it; when a click put the caret beside the digit instead, the browser keeps
 * both, and the new one is whichever is not the old. More than one digit is
 * a paste or an autofill. An empty cell is a deletion that came without a
 * Backspace key event, as some phone keyboards send it.
 */
export function otpInput(
  value: string,
  index: number,
  raw: string,
  length = OTP_LENGTH,
): OtpEdit | null {
  const at = Math.min(index, value.length);
  const before = value[at] ?? "";
  if (raw === "") return before ? otpDelete(value, at) : null;
  let typed = raw;
  if (before && raw.length === 2) {
    if (raw.startsWith(before)) typed = raw.slice(1);
    else if (raw.endsWith(before)) typed = raw.slice(0, -1);
  }
  const digits = otpDigits(typed);
  if (!digits) return null;
  if (digits.length > 1) return otpPaste(value, at, digits, length);
  const next = value.slice(0, at) + digits + value.slice(at + 1);
  return { value: next, focus: Math.min(at + 1, length - 1) };
}

/**
 * Backspace: a cell with a digit loses it and keeps focus; an empty one
 * steps back and clears the digit before it.
 */
export function otpBackspace(value: string, index: number): OtpEdit {
  const at = Math.min(index, value.length);
  if (at < value.length) return otpDelete(value, at);
  if (at === 0) return { value, focus: 0 };
  return { value: value.slice(0, at - 1), focus: at - 1 };
}

/** Delete: the cell's digit goes and the ones after it close up. */
export function otpDelete(value: string, index: number): OtpEdit {
  const at = Math.min(index, value.length);
  return { value: value.slice(0, at) + value.slice(at + 1), focus: at };
}

/** The cell an arrow, Home or End moves to, or null for any other key. */
export function otpMove(
  value: string,
  index: number,
  key: string,
  length = OTP_LENGTH,
): number | null {
  switch (key) {
    case "ArrowLeft":
      return Math.max(0, index - 1);
    case "ArrowRight":
      return Math.min(index + 1, otpReachable(value, length));
    case "Home":
      return 0;
    case "End":
      return otpReachable(value, length);
    default:
      return null;
  }
}

/**
 * A code that proves the second factor: six digits from the authenticator
 * app, or one of the recovery codes (`AbC12-x9Yz0`, ten letters and digits
 * that Better Auth splits with a dash and compares exactly).
 *
 * Turning two-factor off and making new recovery codes both ask for one.
 * They used to accept only the six digits, so somebody who had lost the
 * phone, the very case recovery codes exist for, could do neither.
 */
export type SecondFactorCode =
  { kind: "totp"; code: string } | { kind: "backup"; code: string };

/** What the field keeps of what was typed or pasted: no spaces, 11 at most. */
export function cleanSecondFactorInput(value: string) {
  return value.replace(/\s+/g, "").slice(0, 11);
}

export function parseSecondFactorCode(value: string): SecondFactorCode | null {
  const typed = cleanSecondFactorInput(value);
  if (/^\d{6}$/.test(typed)) return { kind: "totp", code: typed };
  const backup = /^([A-Za-z0-9]{5})-?([A-Za-z0-9]{5})$/.exec(typed);
  // Case is kept: the stored codes mix upper and lower case and the
  // comparison is exact.
  if (backup) return { kind: "backup", code: `${backup[1]}-${backup[2]}` };
  return null;
}

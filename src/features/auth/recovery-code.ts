/**
 * A recovery code as it is typed: letters and digits only, ten at most, with
 * the dash after the fifth that Better Auth prints and compares. Pasting
 * "AbC12 x9Yz0" or typing it without the dash gives "AbC12-x9Yz0"; case is
 * kept, since the stored codes mix both and the comparison is exact.
 */
export function formatRecoveryCode(text: string) {
  const kept = text.replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  return kept.length > 5 ? `${kept.slice(0, 5)}-${kept.slice(5)}` : kept;
}

/** Whether a formatted recovery code is whole: five, a dash, five. */
export function isRecoveryCode(text: string) {
  return /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(text);
}

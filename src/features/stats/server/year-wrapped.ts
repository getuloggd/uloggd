import "server-only";

export const MIN_WRAPPED_YEAR = 2000;

export function parseWrappedYear(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  const current = new Date().getUTCFullYear();
  return year >= MIN_WRAPPED_YEAR && year <= current ? year : null;
}

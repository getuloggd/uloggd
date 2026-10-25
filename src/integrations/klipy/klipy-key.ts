/**
 * KLIPY's app key for the GIFs in comments, public by KLIPY's design: the
 * reader's browser calls KLIPY with it, as KLIPY's terms require
 * (docs/architecture/rich-text.md, "GIFs in comments"). Inlined when the
 * site is built (`NEXT_PUBLIC_KLIPY_APP_KEY`, scripts/deploy/production-env.mjs);
 * read on each call, so a test can set it and take it away.
 *
 * A plain module of its own, so the GIF button can ask whether to show
 * itself without bringing the client in: the picker and the share event
 * load that when they are wanted.
 */
export function klipyAppKey(): string | null {
  const key = process.env.NEXT_PUBLIC_KLIPY_APP_KEY?.trim();
  return key ? key : null;
}

/** Whether this build may offer GIFs: without the key no GIF button shows. */
export function klipyEnabled() {
  return klipyAppKey() !== null;
}

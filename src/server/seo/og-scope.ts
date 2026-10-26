import { AsyncLocalStorage } from "node:async_hooks";

/**
 * What one card's render learns about itself while it reads: whether a
 * picture it should have had failed to arrive.
 *
 * Such a card is still served (with the monogram where the picture would be),
 * but kept for a minute instead of its kind's hours. Before, a picture that
 * timed out or met a busy image slot became a null inside the cached card
 * data and a monogram card for an hour on that worker. The routes do not
 * have to carry the fact through their data: the picture loader records it
 * here, in the render that asked for the picture.
 */
export type CardScope = { degraded: boolean };

type Scope = CardScope & { rethrow: (reason: unknown) => void };

const scope = new AsyncLocalStorage<Scope>();

/**
 * `rethrow` is Next's `unstable_rethrow`, handed down from share-image.ts:
 * the picture loader cannot import `next/navigation` itself, since its tests
 * run it under the `react-server` condition outside Next's bundler, where
 * that module fails to load.
 */
export function inCardScope<T>(
  work: (state: CardScope) => Promise<T>,
  rethrow: (reason: unknown) => void = () => undefined,
) {
  const state: Scope = { degraded: false, rethrow };
  return scope.run(state, () => work(state));
}

/** A picture this card should have shown could not be fetched or converted. */
export function markCardDegraded() {
  const state = scope.getStore();
  if (state) state.degraded = true;
}

/**
 * Lets Next's own errors through a catch on the card's path, called first in
 * every catch there: a static render that read the request, a `notFound` or
 * a redirect is not a missing picture. Swallowed, a static render's error
 * became the plain card, and Next kept that as the route's answer
 * (share-image-core.ts). Outside a card's render it does nothing.
 */
export function rethrowNextError(reason: unknown) {
  scope.getStore()?.rethrow(reason);
}

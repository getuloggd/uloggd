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

const scope = new AsyncLocalStorage<CardScope>();

export function inCardScope<T>(work: (state: CardScope) => Promise<T>) {
  const state: CardScope = { degraded: false };
  return scope.run(state, () => work(state));
}

/** A picture this card should have shown could not be fetched or converted. */
export function markCardDegraded() {
  const state = scope.getStore();
  if (state) state.degraded = true;
}

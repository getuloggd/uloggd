"use client";

import { useSyncExternalStore } from "react";

const unchanging = () => () => {};

/**
 * Whether a loading route is one of the viewer's own pages, for the skeletons
 * whose page draws something only for its owner (the library's "who can see
 * it" row, the lists' create button and visibility filter).
 *
 * A route's loading state is given nothing but the URL, and a username in it
 * says nothing about who is looking. The navigation already on screen does:
 * the sidebar links the viewer's own library, lists, reviews, screenshots and
 * awards by exactly these paths, and the header its wallet. On the server and
 * before hydration the answer is unknown, so the owner's extras are left out
 * rather than promised to a visitor, and a page that stops linking from the
 * sidebar only loses the extras, never the skeleton.
 */
export function useOwnPageSkeleton(pathname: string) {
  return useSyncExternalStore(
    unchanging,
    () => {
      if (pathname === "") return false;
      const href = pathname.replace(/["\\]/g, "\\$&");
      return (
        document.querySelector(
          `.sidebar a[href="${href}"], a.header-wallet-link[href="${href}"]`,
        ) !== null
      );
    },
    () => false,
  );
}

/**
 * Whether anybody is signed in, for the skeletons whose page has a different
 * shape for a signed-in reader: the game's log actions and its status panel,
 * the fourth button in a profile's header, the reading progress over a list.
 *
 * Read the same way: the sidebar shows the account menu (`data-account`) to a
 * signed-in viewer and nothing in its place to anybody else. On the server and
 * before hydration the answer is no, which is the shape a first visit from a
 * search result gets anyway; a route skeleton only appears on a navigation,
 * after the shell has hydrated, so by then the answer is the real one.
 */
export function useSignedInSkeleton() {
  return useSyncExternalStore(
    unchanging,
    () => document.querySelector(".sidebar [data-account]") !== null,
    () => false,
  );
}

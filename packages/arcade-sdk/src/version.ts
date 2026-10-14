/**
 * The SDK's name and version, kept whole in every game that bundles the
 * client: uloggd's URL check finds the SDK version in a game's scripts by
 * this string, when the page declares none. The build refuses to run when
 * it differs from package.json, or when minifying the client drops it.
 */
export const VERSION_MARKER = "@uloggd/arcade-sdk@0.1.0";

/**
 * Sent in the handshake. Read out of the marker at run time: a minifier
 * that folds string methods on literals (`.slice()` on a constant) could
 * otherwise replace the marker with the bare version, but none evaluates a
 * regular expression's `exec`.
 */
export const SDK_VERSION: string =
  (/@([^@]+)$/.exec(VERSION_MARKER) ?? [])[1] ?? "";

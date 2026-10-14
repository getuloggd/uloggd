/* Plain Node launcher, copied without bundling into the standalone deployment. */

/**
 * Where the launcher's own workers (push, Arcade) reach this replica's web
 * workers: the rules of `src/server/api/api-origin.ts`, in CommonJS because
 * the launcher is not bundled, and kept to the same order so the two cannot
 * disagree about where this process listens.
 *
 * The loopback alone is not enough. The launcher binds the web workers to
 * `HOSTNAME` when it is set, and on Square Cloud that is the container's
 * hostname rather than a wildcard, so nothing listens on 127.0.0.1 there
 * (api-origin.ts tells how that was learned). Locally Next binds
 * `localhost` to `::1` on Windows, which 127.0.0.1 does not reach either.
 *
 * So addresses are tried rather than chosen, most direct first, and the one
 * that answered is remembered: `ULOGGD_INTERNAL_ORIGIN` when the deployment
 * names it, then the bound hostname unless it is a wildcard, then both
 * loopbacks. Every one of them is this replica, never another.
 */
function internalOrigins({ port, env = process.env }) {
  const found = [];
  const pinned = env.ULOGGD_INTERNAL_ORIGIN?.trim().replace(/\/$/, "");
  if (pinned) found.push(pinned);
  const bound = env.HOSTNAME?.trim();
  if (bound && bound !== "0.0.0.0" && bound !== "::")
    found.push(`http://${bound.includes(":") ? `[${bound}]` : bound}:${port}`);
  found.push(`http://127.0.0.1:${port}`);
  found.push(`http://[::1]:${port}`);
  return [...new Set(found)];
}

/**
 * Whether a fetch failed before any request reached a server: only then is
 * the next address tried. A reset or a timeout after connecting may have
 * started the work, which a second address would start again.
 */
const UNREACHABLE = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EADDRNOTAVAIL",
  // undici's own: no connection within its connect timeout, so nothing sent.
  "UND_ERR_CONNECT_TIMEOUT",
]);
function unreachable(error) {
  return UNREACHABLE.has(error?.cause?.code ?? error?.code);
}

/**
 * A `fetch` for paths on this replica: `send("/api/push/dispatch", init)`.
 * Rejects as fetch does, with the last address's error when none answered.
 */
function internalFetcher({ port, env = process.env, fetcher = fetch }) {
  const origins = internalOrigins({ port, env });
  let reachable = origins[0];
  return async function send(route, init) {
    let failure;
    for (const origin of [
      reachable,
      ...origins.filter((one) => one !== reachable),
    ]) {
      try {
        const response = await fetcher(`${origin}${route}`, init);
        reachable = origin;
        return response;
      } catch (error) {
        if (!unreachable(error) || init?.signal?.aborted) throw error;
        failure = error;
      }
    }
    throw failure;
  };
}

module.exports = { internalOrigins, internalFetcher };

/**
 * Known tracker, session-replay, fingerprinting and ad hosts, for the
 * reviewer's signals (docs/architecture/arcade.md 3.3): v1 forbids them in
 * Arcade games (5.7), and the check lists any it sees beside the third
 * parties the release declared.
 *
 * Deliberately small and bundled: a signal for a person to read, never a
 * verdict, so a host missing here costs a closer look, not a refusal. A host
 * matches itself and every subdomain.
 */
export const TRACKER_HOSTS: readonly string[] = [
  // Analytics and tag managers
  "google-analytics.com",
  "analytics.google.com",
  "googletagmanager.com",
  "connect.facebook.net",
  "mc.yandex.ru",
  "bat.bing.com",
  "analytics.tiktok.com",
  "static.ads-twitter.com",
  "ads-twitter.com",
  "snap.licdn.com",
  "px.ads.linkedin.com",
  "sc-static.net",
  "tr.snapchat.com",
  "ct.pinterest.com",
  "scorecardresearch.com",
  "quantserve.com",
  "cdn.segment.com",
  "api.segment.io",
  "mixpanel.com",
  "amplitude.com",
  "heapanalytics.com",
  "heap.io",
  // Session replay
  "hotjar.com",
  "hotjar.io",
  "clarity.ms",
  "fullstory.com",
  "logrocket.io",
  "lr-ingest.io",
  "mouseflow.com",
  "smartlook.com",
  "inspectlet.com",
  "crazyegg.com",
  "luckyorange.com",
  // Fingerprinting
  "fpjs.io",
  "fpcdn.io",
  "openfpcdn.io",
  // Advertising
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adservice.google.com",
  "imasdk.googleapis.com",
  "amazon-adsystem.com",
  "adnxs.com",
  "criteo.com",
  "criteo.net",
  "taboola.com",
  "outbrain.com",
  "adsrvr.org",
  "rubiconproject.com",
  "pubmatic.com",
  "openx.net",
  "casalemedia.com",
  "moatads.com",
  "an.yandex.ru",
  // Game ad networks and SDKs
  "applixir.com",
  "adinplay.com",
  "gamemonetize.com",
  "gamedistribution.com",
  "cpmstar.com",
  "unityads.unity3d.com",
  "applovin.com",
  "ironsrc.com",
  "vungle.com",
  "chartboost.com",
];

const LISTED = new Set(TRACKER_HOSTS);

/**
 * The listed host a hostname belongs to, or null. Walks the name's own
 * suffixes (`a.b.c`, `b.c`, `c`), so the cost is its label count, not the
 * list's length: the scanner calls this for every URL in a script.
 */
export function trackerHostFor(hostname: string): string | null {
  let host = hostname.toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  for (let at = 0; at >= 0 && host;) {
    const candidate = host.slice(at);
    if (LISTED.has(candidate)) return candidate;
    const dot = host.indexOf(".", at);
    at = dot < 0 ? -1 : dot + 1;
  }
  return null;
}

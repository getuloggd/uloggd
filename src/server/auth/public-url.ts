import { canonicalAuthOrigin } from "@/integrations/better-auth/origin";

/**
 * An absolute address on the public site, for a route handler's redirect.
 *
 * Never `new URL(path, request.url)` or `request.nextUrl.origin` in a route
 * handler: on the deployment those are the internal listener, not
 * https://uloggd.com. The proxy is different, because Next hands it the
 * forwarded host, but a handler has to ask here.
 */
export function publicUrl(path: string) {
  return new URL(path, canonicalAuthOrigin());
}

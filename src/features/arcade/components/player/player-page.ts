import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { DevOverrideResponse } from "@/features/arcade/contracts";
import {
  arcadeRefusalFrom,
  isArcadeRefusalReason,
} from "@/features/arcade/refusal-messages";
import type { DeveloperApp } from "@/features/developers/app-types";
import { serverApi, settleServer } from "@/server/api/api-server";
import type { OverrideUnpinned } from "./player-stage";
import { getAuthUser } from "@/server/auth/session";
import {
  PINNED_ORIGIN_HEADER,
  PLAYER_PATH_PATTERNS,
} from "@/shared/security/content-security-policy";

/**
 * A real 404 for any player address the proxy would not have built a policy
 * for: a slug or an id outside its pattern, upper case, or with a dot (a
 * path with a dot never reaches the proxy at all). Called from each player
 * page's own layout, which renders before the page's loading boundary, so
 * the status is decided before anything streams; the page itself is inside
 * that boundary, where a 404 could only ever be drawn under a 200.
 */
export function requirePlayerPath(
  kind: keyof typeof PLAYER_PATH_PATTERNS,
  path: string,
) {
  if (!PLAYER_PATH_PATTERNS[kind].test(path)) notFound();
}

/**
 * The origin the proxy built this document's `frame-src` for
 * (`arcade.md` 4.2). The proxy strips any copy the request brought and sets
 * its own, so whatever is here came from the policy read. Without it (the
 * proxy did not run, or found nothing playable) no frame is ever mounted,
 * and the page says so. Anything that is not a bare origin counts as none.
 */
export async function readPinnedOrigin() {
  const value = (await headers()).get(PINNED_ORIGIN_HEADER)?.trim();
  if (!value) return null;
  try {
    const origin = new URL(value).origin;
    return origin === value ? origin : null;
  } catch {
    return null;
  }
}

/**
 * Playing needs an account. The proxy sends a signed-out visitor to the
 * sign-in first; this is the page's own copy of that rule, for a session the
 * proxy could not read (it lets the page render, framing nothing) or one
 * that lapsed after it checked.
 */
export async function requirePlayerSession(lang: string, path: string) {
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=${encodeURIComponent(path)}`);
  return user;
}

/**
 * The app an owner's test or development URL belongs to, through the
 * owner-only route, which answers 404 for an app that is not the reader's.
 * Read once per request: the layout decides the 404 with it, and the page
 * draws the bar's name and icon from the same answer.
 */
export const readTestApp = cache((id: string) =>
  settleServer(serverApi.get<{ data: DeveloperApp }>(`/account/apps/${id}`)),
);

/**
 * Why a development URL's page has no policy, from the owner's read of it
 * (`GET /arcade/override`), which answers what a launch would refuse with:
 * none saved, expired, what blocks it, or the read's own refusal (a session
 * that still owes its code reads `mfa_required`). Null when the answer says
 * nothing more than that it would open, and the cover says it in general
 * words. Asked only when the proxy pinned nothing.
 */
export function overrideUnpinnedFrom(read: {
  data: DevOverrideResponse | null;
  error: unknown;
}): OverrideUnpinned | null {
  if (read.data) {
    const override = read.data.data.override;
    if (!override) return { why: "none" };
    if (override.expired) return { why: "expired" };
    return override.blocked_reason
      ? { why: "refused", reason: override.blocked_reason }
      : null;
  }
  const { reason } = arcadeRefusalFrom(read.error);
  return isArcadeRefusalReason(reason) ? { why: "refused", reason } : null;
}

export async function readOverrideUnpinned(appId: string) {
  return overrideUnpinnedFrom(
    await settleServer(
      serverApi.get<DevOverrideResponse>(
        `/account/apps/${encodeURIComponent(appId)}/arcade/override`,
      ),
    ),
  );
}

import type {
  BetterAuthPlugin,
  GenericEndpointContext,
  Session,
  User,
} from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  isAPIError,
} from "better-auth/api";
import {
  deleteSessionCookie,
  expireCookie,
  parseCookies,
  parseSetCookieHeader,
  setSessionCookie,
} from "better-auth/cookies";
import * as z from "zod";
import {
  DEVICE_ACCOUNTS_FULL,
  MAX_DEVICE_ACCOUNTS,
  isDeviceAccountCookie,
} from "./cookies";

/**
 * Several accounts in one browser ("Mudar de conta"), on top of Better
 * Auth's multi-session plugin.
 *
 * The plugin keeps one signed cookie per account the browser has signed in
 * to (`<session cookie>_multi-<token>`), adds it whenever an endpoint creates
 * a session, keeps one per account, and signs every one of them out on
 * /sign-out. Its own HTTP endpoints answer with session tokens and take them
 * in the body, so they are turned off (`MULTI_SESSION_HTTP_PATHS`): a page
 * script, or one injected into it, would have had the bearer token of every
 * account in the browser. What the browser gets instead is this plugin's
 * server-only endpoints, called by `src/server/auth/device-accounts.ts`,
 * which name an account by its session id (the handle) and keep the tokens
 * on the server.
 *
 * Its hook fixes what the plugin leaves to chance:
 *
 * - The plugin writes an account's cookie only when that session is created,
 *   so a session from before it was installed has none, and the first
 *   account added would push it out of the browser. The account a response
 *   moves away from (a sign-in, a switch, a sign-in waiting for its code) is
 *   written first.
 * - The cookie is written once with the session's 30 days and never
 *   refreshed, while the session is extended as it is used. Every time the
 *   main cookie is written again for a session the browser lists, its cookie
 *   is written again with it.
 * - Over the limit the plugin skips the cookie without a word, after the new
 *   session is already the active one, and it counts dead cookies (a session
 *   revoked elsewhere) towards the limit. Dead cookies are expired here and
 *   the count is made again on the live ones; a sign-in that would still be
 *   one too many is refused (`DEVICE_ACCOUNTS_FULL`), its session deleted,
 *   and the browser keeps the account it had.
 *
 * Switching never creates a session, so it never makes one count as a
 * recent sign-in, and it always takes the target's second factor and
 * passkey mark away: the code is asked again on the next protected page, and
 * staff work that needs a passkey session needs a new passkey sign-in.
 */

/** The plugin's HTTP endpoints, each of which hands a session token over. */
export const MULTI_SESSION_HTTP_PATHS = [
  "/multi-session/list-device-sessions",
  "/multi-session/set-active",
  "/multi-session/revoke",
] as const;

/** The cookie the multi-session plugin keeps for a session in this browser. */
export function deviceCookieName(sessionCookieName: string, token: string) {
  return `${sessionCookieName}_multi-${token.toLowerCase()}`;
}

type Found = {
  session: Session & Record<string, unknown>;
  user: User & Record<string, unknown>;
};
type Device = Found & { key: string; token: string };

/** What the browser sent, checked against the sessions that exist now. */
type Browser = {
  /** The signed main cookie's token, whether or not its session lives. */
  activeToken: string | null;
  active: Found | null;
  /** One live session per account, in the order they joined the browser. */
  devices: Device[];
  /** Every device cookie sent, with the token its signature vouches for. */
  sent: { key: string; token: string | null }[];
  /** Cookies to expire: no valid signature, no live session, or a duplicate. */
  dead: string[];
};

const time = (value: unknown) => new Date(value as string | Date).getTime();

async function readBrowser(ctx: GenericEndpointContext): Promise<Browser> {
  const secret = ctx.context.secret;
  const sessionCookie = ctx.context.authCookies.sessionToken;
  const cookies = parseCookies(ctx.headers?.get("cookie") ?? "");
  const activeToken =
    (await ctx.getSignedCookie(sessionCookie.name, secret)) || null;
  const sent = await Promise.all(
    [...cookies.keys()].filter(isDeviceAccountCookie).map(async (key) => ({
      key,
      token: (await ctx.getSignedCookie(key, secret)) || null,
    })),
  );
  const tokens = [
    ...new Set(
      [activeToken, ...sent.map((entry) => entry.token)].filter(
        (token): token is string => !!token,
      ),
    ),
  ];
  const alive = new Map<string, Found>();
  if (tokens.length)
    for (const found of (await ctx.context.internalAdapter.findSessions(
      tokens,
      { onlyActiveSessions: true },
    )) as Found[])
      if (found?.user && time(found.session.expiresAt) > Date.now())
        alive.set(found.session.token, found);

  const byUser = new Map<string, Device>();
  const dead: string[] = [];
  for (const { key, token } of sent) {
    const found = token ? alive.get(token) : undefined;
    if (!token || !found) {
      dead.push(key);
      continue;
    }
    const entry: Device = { ...found, key, token };
    const held = byUser.get(found.user.id);
    if (!held) {
      byUser.set(found.user.id, entry);
      continue;
    }
    // Two cookies for one account, which the plugin does not write: the
    // active one stays, otherwise the one used last.
    const keep =
      held.token === activeToken
        ? held
        : entry.token === activeToken ||
            time(entry.session.updatedAt) > time(held.session.updatedAt)
          ? entry
          : held;
    dead.push(keep === held ? key : held.key);
    byUser.set(found.user.id, keep);
  }
  return {
    activeToken,
    active: activeToken ? (alive.get(activeToken) ?? null) : null,
    devices: [...byUser.values()].sort(
      (a, b) => time(a.session.createdAt) - time(b.session.createdAt),
    ),
    sent,
    dead,
  };
}

/** Written exactly as the plugin writes it, so the plugin reads it back. */
async function writeDeviceCookie(ctx: GenericEndpointContext, token: string) {
  const sessionCookie = ctx.context.authCookies.sessionToken;
  await ctx.setSignedCookie(
    deviceCookieName(sessionCookie.name, token),
    token,
    ctx.context.secret,
    sessionCookie.attributes,
  );
}

function expireDeviceCookie(ctx: GenericEndpointContext, key: string) {
  expireCookie(ctx, {
    name: key,
    attributes: ctx.context.authCookies.sessionToken.attributes,
  });
}

/** Whether switching into the account asks for its second factor. */
function asksSecondFactor(user: Found["user"]) {
  return user.twoFactorEnabled === true || user.legacyMfaReenrollment === true;
}

function twoFactorCookie(ctx: GenericEndpointContext) {
  return ctx.context.createAuthCookie("two_factor");
}

/**
 * A sign-in waiting for its code is given up: the account it was adding is
 * not added, and the ones already in the browser stay.
 */
function abandonPendingSignIn(ctx: GenericEndpointContext) {
  const pending = twoFactorCookie(ctx);
  if (ctx.getCookie(pending.name)) expireCookie(ctx, pending);
}

export type ActivatedDeviceAccount = {
  handle: string;
  userId: string;
  /** The account has a second factor, which this session now owes. */
  secondFactorOwed: boolean;
};

/**
 * Makes a device account the active one. Its session keeps its own age, so
 * this never counts as signing in recently (account deletion and clearing
 * data still ask), and it loses whatever it had proved: the second factor,
 * which the proxy then asks for before any protected page and the database
 * before any write, and the passkey mark, which staff work needs a new
 * passkey sign-in to get back. A trusted-device cookie has no say here: it
 * is only read by a password sign-in.
 */
async function activate(
  ctx: GenericEndpointContext,
  target: Found,
): Promise<ActivatedDeviceAccount | null> {
  // updatedAt too: "the account used last" is what leaving picks next.
  const updated = await ctx.context.internalAdapter.updateSession(
    target.session.token,
    { mfaVerified: false, passkeyVerified: false, updatedAt: new Date() },
  );
  if (!updated) return null;
  await setSessionCookie(ctx, {
    session: {
      ...target.session,
      ...updated,
      mfaVerified: false,
      passkeyVerified: false,
    },
    user: target.user,
  });
  abandonPendingSignIn(ctx);
  return {
    handle: target.session.id,
    userId: target.user.id,
    secondFactorOwed: asksSecondFactor(target.user),
  };
}

export type DeviceAccountEntry = {
  /** The session id: what the browser may name an account by. */
  handle: string;
  userId: string;
  active: boolean;
  secondFactor: boolean;
  /** As the session stands now, for reading the account as itself. */
  mfaVerified: boolean;
  passkeyVerified: boolean;
};

export type DeviceAccountsListing = {
  accounts: DeviceAccountEntry[];
  active: string | null;
  /** A password sign-in is waiting for its code in this browser. */
  pending: boolean;
};

export type SwitchOutcome =
  | { status: "switched" | "unchanged"; account: ActivatedDeviceAccount }
  | { status: "unknown_account" };

export type LeaveOutcome =
  | {
      status: "left";
      left: { handle: string | null; userId: string | null };
      active: ActivatedDeviceAccount | null;
    }
  | { status: "nothing" | "unknown_account"; active: null };

function entryOf(found: Found, activeToken: string | null) {
  return {
    handle: found.session.id,
    userId: found.user.id,
    active: found.session.token === activeToken,
    secondFactor: asksSecondFactor(found.user),
    mfaVerified: found.session.mfaVerified === true,
    passkeyVerified: found.session.passkeyVerified === true,
  } satisfies DeviceAccountEntry;
}

/** Drops cookies an earlier step of this response had set. */
function dropPendingCookies(headers: Headers | undefined, names: string[]) {
  if (!headers) return;
  const all = headers.getSetCookie();
  const kept = all.filter(
    (line) =>
      !names.some(
        (name) => line.startsWith(`${name}=`) || line.startsWith(`${name}.`),
      ),
  );
  if (kept.length === all.length) return;
  headers.delete("set-cookie");
  for (const line of kept) headers.append("set-cookie", line);
}

/**
 * The login page, in the language the refused sign-in was going back to, for
 * a sign-in that ends in a redirect.
 */
function fullBrowserPage(ctx: GenericEndpointContext, location: string | null) {
  const origin = new URL(ctx.context.baseURL).origin;
  let lang = "pt-BR";
  try {
    lang =
      /^\/(pt-BR|en|es)(?:\/|$)/.exec(
        new URL(location ?? "", origin).pathname,
      )?.[1] ?? lang;
  } catch {
    // Not a URL: the default language.
  }
  return `${origin}/${lang}/login?error=${DEVICE_ACCOUNTS_FULL.toLowerCase()}`;
}

const switchBody = z.object({ handle: z.string().min(1).max(128) });
const leaveBody = z.object({
  handle: z.string().min(1).max(128).optional(),
  then: z.enum(["next", "none"]),
});

export function deviceAccounts() {
  return {
    id: "uloggd-device-accounts",
    endpoints: {
      /**
       * The accounts in this browser, without a token. Writes the active
       * session's device cookie (for a session from before the plugin, or to
       * give it the life its session has now) and expires the dead ones.
       */
      listDeviceAccounts: createAuthEndpoint.serverOnly(
        { method: "GET", requireHeaders: true },
        async (ctx): Promise<DeviceAccountsListing> => {
          const browser = await readBrowser(ctx);
          for (const key of browser.dead) expireDeviceCookie(ctx, key);
          const accounts: Found[] = [...browser.devices];
          const active = browser.active;
          if (active) {
            const listed = browser.devices.some(
              (device) => device.token === active.session.token,
            );
            const others = browser.devices.filter(
              (device) => device.user.id !== active.user.id,
            );
            if (listed || others.length < MAX_DEVICE_ACCOUNTS) {
              // An older session of the same account in the list gives its
              // place to the one in use.
              for (const stale of browser.devices)
                if (
                  stale.user.id === active.user.id &&
                  stale.token !== active.session.token
                ) {
                  expireDeviceCookie(ctx, stale.key);
                  accounts.splice(accounts.indexOf(stale), 1);
                }
              await writeDeviceCookie(ctx, active.session.token);
            }
            if (!listed) accounts.push(active);
          }
          return ctx.json({
            accounts: accounts.map((found) =>
              entryOf(found, browser.activeToken),
            ),
            active: active?.session.id ?? null,
            pending: !!ctx.getCookie(twoFactorCookie(ctx).name),
          });
        },
      ),
      /** Makes another of this browser's accounts the active one. */
      switchDeviceAccount: createAuthEndpoint.serverOnly(
        { method: "POST", body: switchBody, requireHeaders: true },
        async (ctx): Promise<SwitchOutcome> => {
          const browser = await readBrowser(ctx);
          const active = browser.active;
          if (active?.session.id === ctx.body.handle)
            return ctx.json({
              status: "unchanged",
              account: {
                handle: active.session.id,
                userId: active.user.id,
                secondFactorOwed:
                  asksSecondFactor(active.user) &&
                  active.session.mfaVerified !== true,
              },
            });
          // Only a session this browser holds a signed cookie for: a handle
          // seen anywhere else names nothing here.
          const target = browser.devices.find(
            (device) => device.session.id === ctx.body.handle,
          );
          const account = target ? await activate(ctx, target) : null;
          return ctx.json(
            account
              ? { status: "switched", account }
              : { status: "unknown_account" },
          );
        },
      ),
      /**
       * Signs one account out of this browser: its session is deleted and
       * its cookie expired, and nothing else is touched. When it was the
       * active one, the next account (the one used last) becomes active, or
       * none. With no account named and none active, a sign-in waiting for
       * its code is given up.
       */
      leaveDeviceAccount: createAuthEndpoint.serverOnly(
        { method: "POST", body: leaveBody, requireHeaders: true },
        async (ctx): Promise<LeaveOutcome> => {
          const browser = await readBrowser(ctx);
          const { handle, then } = ctx.body;
          let token: string | null = null;
          let left: { handle: string | null; userId: string | null } = {
            handle: null,
            userId: null,
          };
          if (handle) {
            const named =
              browser.devices.find((device) => device.session.id === handle) ??
              (browser.active?.session.id === handle ? browser.active : null);
            if (!named)
              return ctx.json({ status: "unknown_account", active: null });
            token = named.session.token;
            left = { handle: named.session.id, userId: named.user.id };
          } else if (browser.activeToken) {
            // The active cookie, whether or not its session still exists: a
            // deleted account leaves this way.
            token = browser.activeToken;
            if (browser.active)
              left = {
                handle: browser.active.session.id,
                userId: browser.active.user.id,
              };
          } else {
            abandonPendingSignIn(ctx);
            return ctx.json({ status: "nothing", active: null });
          }
          await ctx.context.internalAdapter.deleteSession(token);
          for (const entry of browser.sent)
            if (entry.token === token) expireDeviceCookie(ctx, entry.key);
          if (token !== browser.activeToken)
            return ctx.json({
              status: "left",
              left,
              active: browser.active
                ? {
                    handle: browser.active.session.id,
                    userId: browser.active.user.id,
                    secondFactorOwed:
                      asksSecondFactor(browser.active.user) &&
                      browser.active.session.mfaVerified !== true,
                  }
                : null,
            });
          if (then === "next") {
            const next = browser.devices
              .filter((device) => device.token !== token)
              .sort(
                (a, b) => time(b.session.updatedAt) - time(a.session.updatedAt),
              )[0];
            const account = next ? await activate(ctx, next) : null;
            if (account)
              return ctx.json({ status: "left", left, active: account });
          }
          deleteSessionCookie(ctx);
          return ctx.json({ status: "left", left, active: null });
        },
      ),
    },
    hooks: {
      after: [
        {
          // /sign-out is every account, which the plugin's own hook handles.
          matcher: (context) => context.path !== "/sign-out",
          handler: createAuthMiddleware(async (ctx) => {
            const responseHeaders = ctx.context.responseHeaders;
            const setCookie = responseHeaders?.get("set-cookie");
            if (!setCookie) return;
            const sessionCookie = ctx.context.authCookies.sessionToken;
            const pending = parseSetCookieHeader(setCookie);
            const main = pending.get(sessionCookie.name);
            // The main cookie is not changing: nothing to keep in step.
            if (!main) return;
            const expired = (key: string) => {
              const change = pending.get(key);
              return !!change && (!change.value || change["max-age"] === 0);
            };
            // The session the main cookie now points at, when it is being
            // set rather than expired.
            const incoming =
              main.value && main["max-age"] !== 0
                ? ctx.context.newSession
                : null;
            const browser = await readBrowser(ctx);
            for (const key of browser.dead)
              if (!pending.has(key)) expireDeviceCookie(ctx, key);
            const live = browser.devices.filter(
              (device) => !expired(device.key),
            );
            // The accounts the browser keeps besides the incoming one. The
            // plugin has already expired that account's older cookies; one
            // left over would be replaced, not counted.
            const kept = new Set(
              live
                .filter((device) => device.user.id !== incoming?.user.id)
                .map((device) => device.user.id),
            );

            // The account this response moves away from, when its session
            // lives on and the browser has no cookie for it.
            const previous = browser.active;
            if (
              previous &&
              previous.user.id !== incoming?.user.id &&
              !kept.has(previous.user.id) &&
              kept.size < MAX_DEVICE_ACCOUNTS
            ) {
              await writeDeviceCookie(ctx, previous.session.token);
              kept.add(previous.user.id);
            }
            if (!incoming) return;

            const token = incoming.session.token;
            const name = deviceCookieName(sessionCookie.name, token);
            for (const device of live)
              if (
                device.user.id === incoming.user.id &&
                device.token !== token
              ) {
                expireDeviceCookie(ctx, device.key);
                await ctx.context.internalAdapter.deleteSession(device.token);
              }
            if (live.some((device) => device.token === token)) {
              // The main cookie was written again for an account the browser
              // lists (a refresh, a switch): its cookie keeps the same life.
              await writeDeviceCookie(ctx, token);
              return;
            }
            const added = pending.get(name);
            const plugin = !!added?.value && added["max-age"] !== 0;
            if (kept.size < MAX_DEVICE_ACCOUNTS) {
              // The plugin counted dead cookies and left it out: it fits.
              if (!plugin) await writeDeviceCookie(ctx, token);
              return;
            }
            // One account too many. The new session goes, and the browser
            // keeps the account it had.
            await ctx.context.internalAdapter.deleteSession(token);
            dropPendingCookies(responseHeaders, [
              sessionCookie.name,
              ctx.context.authCookies.sessionData.name,
              ctx.context.authCookies.dontRememberToken.name,
              name,
            ]);
            ctx.context.setNewSession(null);
            const returned = ctx.context.returned;
            if (
              isAPIError(returned) &&
              (returned.status === "FOUND" || returned.statusCode === 302)
            )
              throw ctx.redirect(
                fullBrowserPage(ctx, responseHeaders?.get("location") ?? null),
              );
            throw new APIError("FORBIDDEN", {
              code: DEVICE_ACCOUNTS_FULL,
              message: `This browser already holds ${MAX_DEVICE_ACCOUNTS} accounts. Sign out of one to add another.`,
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

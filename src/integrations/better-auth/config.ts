import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import {
  captcha,
  twoFactor,
  lastLoginMethod,
  multiSession,
} from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { canonicalAuthOrigin } from "./origin";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq, and, like, sql } from "drizzle-orm";
import * as schema from "@/server/db/schema/auth";
import type {
  AuthenticationMailer,
  AuthEmail,
} from "@/server/auth/email-contract";
import { passwordSchema } from "@/features/auth/auth-validation";
import {
  RECENT_SIGN_IN_MESSAGE,
  signedInRecently,
} from "@/server/api/presence-rules";
import { hashPassword, verifyPassword, needsPasswordRehash } from "./password";
import { MAX_DEVICE_ACCOUNTS } from "./cookies";
import { deviceAccounts, MULTI_SESSION_HTTP_PATHS } from "./device-accounts";
import { staleViewerPlugin } from "./stale-viewer";
import { AsyncLocalStorage } from "node:async_hooks";

type Environment = Record<string, string | undefined>;

function required(environment: Environment, name: string) {
  const value = environment[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function emailLocale(request?: Request): AuthEmail["locale"] {
  const referer = request?.headers.get("referer");
  if (!referer) return "pt-BR";
  try {
    const locale = new URL(referer).pathname.split("/")[1];
    return locale === "en" || locale === "es" ? locale : "pt-BR";
  } catch {
    return "pt-BR";
  }
}

const verificationPaths = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);
const sensitivePaths = new Set([
  "/change-email",
  "/change-password",
  "/set-password",
  "/link-social",
  "/unlink-account",
  "/delete-user",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  // The authenticator's secret, which Better Auth hands an account with no
  // password without asking for anything: on a session still owing its
  // second factor (an OAuth sign-in), it would be that second factor.
  "/two-factor/get-totp-uri",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
]);

/**
 * What Better Auth tells a browser about an account, or lets it change,
 * outside signing in and the second factor: the email, the other sessions
 * and where they are, the linked providers and their access tokens, the
 * passkeys, the name, a password check. A session that still owes its code
 * (a switch into a two-factor account clears it every time) is refused all of
 * it over HTTP, as the site's own API refuses it (`secondFactorOwed` in
 * `src/features/auth/mfa-challenge.ts`): whoever is at the browser has not
 * shown they are that account yet. Only over HTTP, because the server reads
 * `/get-session` through `auth.api` to learn that the session owes its code
 * at all, and the presence check reads accounts and passwords the same way
 * behind its own gate.
 */
export const owedCodePaths = new Set([
  "/get-session",
  "/list-sessions",
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
  "/passkey/list-user-passkeys",
  "/update-user",
  "/verify-password",
]);

/**
 * What hands a session something that outlives it: a session dated now, a
 * second factor, or a way to sign in. Turning two-factor on (when the code is
 * verified) or off rotates to a fresh session; the secret and recovery codes
 * answer the presence check's code; a passkey signs in fresh whenever it
 * likes. For an account without a password, a recent sign-in is the presence
 * proof (`src/server/api/presence-rules.ts`), so an old session doing any of
 * this could then clear the data or delete the account as if it had just
 * signed in: it is refused, and signs in again first. Linking a provider is
 * not here: finishing it needs that provider's account with the same verified
 * email, which signs in to this account on its own anyway.
 */
export const recentSignInPaths = new Set([
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  // Only while enrolling. With two-factor on, a code is a sign-in step or the
  // presence check itself, and that has to keep working on an old session.
  "/two-factor/verify-totp",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
]);

/**
 * Runs after the official 2FA plugin; pending password challenges have no
 * newSession.
 *
 * It also records how a session signed in. A passkey sign-in ends at
 * /passkey/verify-authentication, which creates the session it answers with
 * (`newSession`), and only that session is marked: a passkey ceremony run
 * while another session is open never upgrades the open one. The mark then
 * stays with that session row for its life. An account with two-factor still
 * owes its code afterwards (`mfaChallengeRequired`), and /two-factor/verify-totp
 * on a signed-in session answers with the same session rather than a new one,
 * so the code keeps the mark. Every session Better Auth creates anywhere else
 * starts unmarked: a password sign-in finished with a code is a new session
 * made by the two-factor plugin, and finishing a two-factor enrolment or
 * turning two-factor off rotates to a new session, each from the field's
 * default.
 */
export function assurancePlugin(
  database: NodePgDatabase<typeof schema>,
): BetterAuthPlugin {
  return {
    id: "uloggd-session-assurance",
    hooks: {
      before: [
        {
          matcher: (context) => sensitivePaths.has(context.path ?? ""),
          handler: createAuthMiddleware(async (context) => {
            const current = await getSessionFromCtx(context);
            if (!current) return; // The official endpoint applies its authentication requirement.
            if (
              current.user.twoFactorEnabled &&
              current.session.mfaVerified !== true
            ) {
              throw new APIError("FORBIDDEN", {
                code: "MFA_REQUIRED",
                message: "Complete two-factor verification to continue.",
              });
            }
          }),
        },
        {
          matcher: (context) => owedCodePaths.has(context.path ?? ""),
          handler: createAuthMiddleware(async (context) => {
            if (!context.request) return; // The server's own `auth.api` reads.
            const current = await getSessionFromCtx(context);
            if (
              current?.user.twoFactorEnabled &&
              current.session.mfaVerified !== true
            )
              throw new APIError("FORBIDDEN", {
                code: "MFA_REQUIRED",
                message: "Complete two-factor verification to continue.",
              });
          }),
        },
        {
          matcher: (context) => recentSignInPaths.has(context.path ?? ""),
          handler: createAuthMiddleware(async (context) => {
            const current = await getSessionFromCtx(context);
            // No session is a pending sign-in or nobody: the endpoint decides.
            if (!current || signedInRecently(current.session.createdAt)) return;
            if (
              context.path === "/two-factor/verify-totp" &&
              current.user.twoFactorEnabled === true
            )
              return;
            // An account with a password proves it is here with the password,
            // so a fresh session gives it nothing; these endpoints keep their
            // own rules for it (the two-factor ones ask for the password).
            // "Has a password" is read the way Better Auth reads it to decide
            // whether to ask (shouldRequirePassword), so the two cannot differ.
            const credential =
              await context.context.internalAdapter.findCredentialAccount(
                current.user.id,
              );
            if (credential?.password) return;
            throw new APIError("FORBIDDEN", {
              code: "RECENT_SIGN_IN_REQUIRED",
              message: RECENT_SIGN_IN_MESSAGE,
            });
          }),
        },
      ],
      after: [
        {
          matcher: (context) =>
            verificationPaths.has(context.path ?? "") ||
            context.path === "/sign-in/email" ||
            context.path === "/two-factor/enable" ||
            context.path === "/two-factor/disable" ||
            context.path === "/passkey/verify-registration" ||
            context.path === "/passkey/verify-authentication",
          handler: createAuthMiddleware(async (context) => {
            if (isAPIError(context.context.returned)) return;
            if (context.path === "/passkey/verify-authentication") {
              // Only the session this sign-in created, never the one the
              // request may have arrived with.
              const signedIn = context.context.newSession;
              if (!signedIn) return;
              await database
                .update(schema.session)
                .set({ passkeyVerified: true })
                .where(
                  and(
                    eq(schema.session.id, signedIn.session.id),
                    eq(schema.session.userId, signedIn.user.id),
                  ),
                );
              return;
            }
            const current =
              context.context.newSession ?? context.context.session;
            if (!current) return;
            if (context.path === "/passkey/verify-registration") {
              await database
                .update(schema.user)
                .set({ legacyPasskeyReenrollment: false })
                .where(eq(schema.user.id, current.user.id));
              return;
            }
            if (
              context.path === "/two-factor/enable" ||
              context.path === "/two-factor/disable"
            ) {
              await database.transaction(async (transaction) => {
                await transaction
                  .update(schema.session)
                  .set({ mfaVerified: false })
                  .where(eq(schema.session.userId, current.user.id));
                await transaction
                  .delete(schema.verification)
                  .where(
                    and(
                      eq(schema.verification.value, current.user.id),
                      like(schema.verification.identifier, "trust-device-%"),
                    ),
                  );
              });
              return;
            }
            const verified =
              verificationPaths.has(context.path) ||
              (context.path === "/sign-in/email" &&
                current.user.twoFactorEnabled === true &&
                context.context.newSession != null);
            if (verified) {
              await database.transaction(async (transaction) => {
                await transaction
                  .update(schema.session)
                  .set({ mfaVerified: true })
                  .where(
                    and(
                      eq(schema.session.id, current.session.id),
                      eq(schema.session.userId, current.user.id),
                    ),
                  );
                await transaction
                  .update(schema.user)
                  .set({ legacyMfaReenrollment: false })
                  .where(eq(schema.user.id, current.user.id));
              });
            }
          }),
        },
      ],
    },
  };
}

export function createUloggdAuth(
  database: NodePgDatabase<typeof schema>,
  mailer: AuthenticationMailer,
  environment: Environment = process.env,
) {
  // Native validation receives the verified provider profile. Request-bound
  // metadata never comes from the browser and never changes a public profile.
  const providerMetadata = new WeakMap<
    object,
    { providerId: string; email: string; username: string | null }
  >();
  const secret = required(environment, "BETTER_AUTH_SECRET");
  if (secret.length < 32)
    throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters");
  const origin = canonicalAuthOrigin(environment);
  const verifiedHashes = new AsyncLocalStorage<Set<string>>();
  const passwordPromotion: BetterAuthPlugin = {
    id: "uloggd-password-promotion",
    hooks: {
      after: [
        {
          matcher: (context) => context.path === "/sign-in/email",
          handler: createAuthMiddleware(async (context) => {
            if (
              isAPIError(context.context.returned) ||
              typeof context.body?.email !== "string" ||
              typeof context.body?.password !== "string"
            )
              return;
            if (
              ![...(verifiedHashes.getStore() ?? [])].some(needsPasswordRehash)
            )
              return;
            try {
              const credential = (
                await database
                  .select({
                    id: schema.account.id,
                    password: schema.account.password,
                  })
                  .from(schema.account)
                  .innerJoin(
                    schema.user,
                    eq(schema.user.id, schema.account.userId),
                  )
                  .where(
                    and(
                      eq(schema.user.email, context.body.email.toLowerCase()),
                      eq(schema.user.emailVerified, true),
                      eq(schema.account.providerId, "credential"),
                      eq(
                        schema.account.accountId,
                        sql`${schema.account.userId}::text`,
                      ),
                    ),
                  )
                  .limit(1)
              )[0];
              if (
                !credential?.password ||
                !verifiedHashes.getStore()?.has(credential.password) ||
                !needsPasswordRehash(credential.password)
              )
                return;
              const promoted = await hashPassword(context.body.password);
              await database
                .update(schema.account)
                .set({ password: promoted, updatedAt: new Date() })
                .where(
                  and(
                    eq(schema.account.id, credential.id),
                    eq(schema.account.providerId, "credential"),
                    eq(schema.account.password, credential.password),
                  ),
                );
            } catch {
              // Valid credentials still authenticate if an opportunistic upgrade fails.
              console.warn("[auth] password promotion deferred");
            }
          }),
        },
      ],
    },
  };
  const auth = betterAuth({
    appName: "uloggd",
    secret,
    baseURL: origin,
    basePath: "/api/auth",
    trustedOrigins: [origin],
    // The multi-session plugin's own endpoints take and return session
    // tokens, every device account's at once. The browser reaches its
    // accounts through the site's token-free routes instead
    // (`src/server/auth/device-accounts.ts`); `auth.api` still has them.
    disabledPaths: [...MULTI_SESSION_HTTP_PATHS],
    logger: {
      level: "warn",
      log: (level) => {
        if (level === "warn" || level === "error")
          console.warn("[auth]", level, "authentication operation failed");
      },
    },
    database: drizzleAdapter(database, {
      provider: "pg",
      schemaName: "uloggd_auth",
      transaction: true,
    }),
    advanced: { database: { generateId: "uuid" }, cookiePrefix: "uloggd" },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 72,
      password: {
        hash: hashPassword,
        verify: async (values) => {
          const valid = await verifyPassword(values);
          if (valid) verifiedHashes.getStore()?.add(values.hash);
          return valid;
        },
      },
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }, request) =>
        mailer.send({
          to: user.email,
          url,
          kind: "reset-password",
          locale: emailLocale(request),
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }, request) =>
        mailer.send({
          to: user.email,
          url,
          kind: "verify-email",
          locale: emailLocale(request),
        }),
    },
    user: {
      validateUserInfo: async ({ user, source }, context) => {
        if (source.method !== "oauth" || !source.oauth) return;
        if (user.emailVerified !== true || typeof user.email !== "string")
          return {
            error: "PROVIDER_EMAIL_NOT_VERIFIED",
            errorDescription: "Verify your provider email before signing in.",
          };
        const profile = source.oauth.profile;
        const username =
          profile?.preferred_username ?? profile?.username ?? profile?.login;
        providerMetadata.set(context.context, {
          providerId: source.oauth.providerId,
          email: user.email,
          username: typeof username === "string" ? username : null,
        });
      },
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ user, url }, request) =>
          mailer.send({
            to: user.email,
            url,
            kind: "confirm-email-change",
            locale: emailLocale(request),
          }),
      },
      additionalFields: {
        legacyMfaReenrollment: {
          type: "boolean",
          input: false,
          defaultValue: false,
        },
        legacyPasskeyReenrollment: {
          type: "boolean",
          input: false,
          defaultValue: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      cookieCache: { enabled: false },
      additionalFields: {
        mfaVerified: { type: "boolean", input: false, defaultValue: false },
        // Set only by the assurance plugin after a passkey sign-in.
        passkeyVerified: {
          type: "boolean",
          input: false,
          defaultValue: false,
        },
      },
    },
    account: {
      additionalFields: {
        providerEmail: { type: "string", required: false, input: false },
        providerUsername: { type: "string", required: false, input: false },
        lastSignInAt: { type: "date", required: false, input: false },
      },
      accountLinking: {
        enabled: true,
        allowDifferentEmails: false,
        allowUnlinkingAll: false,
        updateUserInfoOnLink: false,
      },
    },
    socialProviders: {
      google: {
        clientId: required(environment, "GOOGLE_CLIENT_ID"),
        clientSecret: required(environment, "GOOGLE_CLIENT_SECRET"),
      },
      discord: {
        clientId: required(environment, "DISCORD_CLIENT_ID"),
        clientSecret: required(environment, "DISCORD_CLIENT_SECRET"),
      },
      twitch: {
        clientId: required(environment, "TWITCH_CLIENT_ID"),
        clientSecret: required(environment, "TWITCH_CLIENT_SECRET"),
      },
    },
    databaseHooks: {
      account: {
        create: {
          before: async (account, context) => {
            const provider = context && providerMetadata.get(context.context);
            return {
              data: {
                ...account,
                ...(provider?.providerId === account.providerId
                  ? {
                      providerEmail: provider.email,
                      providerUsername: provider.username,
                      lastSignInAt: new Date(),
                    }
                  : {}),
              },
            };
          },
        },
        update: {
          before: async (account, context) => {
            const provider = context && providerMetadata.get(context.context);
            return {
              data: {
                ...account,
                ...(provider
                  ? {
                      providerEmail: provider.email,
                      providerUsername: provider.username,
                      lastSignInAt: new Date(),
                    }
                  : {}),
              },
            };
          },
        },
      },
      session: {
        create: {
          after: async (session, context) => {
            const provider = context && providerMetadata.get(context.context);
            const providerId =
              provider?.providerId ??
              (context?.path === "/sign-in/email" ? "credential" : null);
            if (providerId)
              await database
                .update(schema.account)
                .set({ lastSignInAt: new Date() })
                .where(
                  and(
                    eq(schema.account.userId, session.userId),
                    eq(schema.account.providerId, providerId),
                  ),
                );
          },
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 5 },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        const password =
          context.path === "/sign-up/email"
            ? context.body?.password
            : ["/change-password", "/reset-password", "/set-password"].includes(
                  context.path,
                )
              ? context.body?.newPassword
              : undefined;
        if (
          password !== undefined &&
          (!passwordSchema.safeParse(password).success ||
            Buffer.byteLength(password, "utf8") > 72)
        ) {
          throw new APIError("BAD_REQUEST", {
            code: "INVALID_PASSWORD",
            message:
              "Choose a password with letters and numbers, between 8 and 72 bytes.",
          });
        }
      }),
    },
    plugins: [
      passkey({ rpName: "uloggd", rpID: new URL(origin).hostname, origin }),
      twoFactor({ issuer: "uloggd", allowPasswordless: true }),
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: required(environment, "TURNSTILE_SECRET_KEY"),
        endpoints: [
          "/sign-up/email",
          "/sign-in/email",
          "/request-password-reset",
          "/send-verification-email",
          // The passkey sign-in is checked where it creates the session. The
          // client's signIn.passkey sends its fetchOptions (and with them
          // x-captcha-response) only to this call, never to
          // /passkey/generate-authenticate-options, so guarding that one
          // refused every passkey sign-in with MISSING_RESPONSE.
          "/passkey/verify-authentication",
        ],
      }),
      // Before the assurance gates: a tab left on another account is told to
      // reload, not to give a code or sign in again.
      staleViewerPlugin(),
      assurancePlugin(database),
      passwordPromotion,
      lastLoginMethod({ cookieName: "uloggd.last_used_login_method" }),
      // After two-factor, so a password sign-in still owing its code (which
      // has no session yet) is never added to the browser's accounts; then
      // deviceAccounts, whose hook reads what the plugin wrote; nextCookies
      // last, as Better Auth asks, so the cookies both write reach Next.
      multiSession({ maximumSessions: MAX_DEVICE_ACCOUNTS }),
      deviceAccounts(),
      nextCookies(),
    ],
  });
  const handler = auth.handler;
  const scopedHandler: typeof auth.handler = (request) =>
    verifiedHashes.run(new Set(), async () => {
      try {
        return await handler(request);
      } finally {
        verifiedHashes.getStore()?.clear();
      }
    });
  const signIn = auth.api.signInEmail;
  return {
    ...auth,
    handler: scopedHandler,
    fetch: scopedHandler,
    api: {
      ...auth.api,
      // With the endpoint's path and options, as every other member of `api`
      // has them: a test reads the endpoints production serves from here
      // (stale-viewer.test.mts), and would otherwise not see this one.
      signInEmail: Object.assign(
        (...args: Parameters<typeof signIn>) =>
          verifiedHashes.run(new Set(), async () => {
            try {
              return await signIn(...args);
            } finally {
              verifiedHashes.getStore()?.clear();
            }
          }),
        { path: signIn.path, options: signIn.options },
      ) as typeof signIn,
    },
  };
}

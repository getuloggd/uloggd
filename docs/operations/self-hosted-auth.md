# Authentication and PostgreSQL operations

uloggd owns its authentication with Better Auth and the official Drizzle
PostgreSQL adapter. Private credentials, sessions, verification tokens, passkeys
and second factors live in `uloggd_auth`. Public profiles retain their UUIDs.
The PostgreSQL host can be changed without replacing authentication.

## Required environment

| Variable                                                 | Purpose                                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `DATABASE_URL`                                           | Runtime PostgreSQL connection; pool defaults to four connections per web process |
| `DIRECT_URL`                                             | Offline migrations, backup and database tests                                    |
| `BETTER_AUTH_URL`                                        | Exact HTTPS site origin, without a path                                          |
| `BETTER_AUTH_SECRET`                                     | Stable random secret, at least 32 characters                                     |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`               | Google OAuth                                                                     |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`             | Discord OAuth                                                                    |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`               | Twitch OAuth                                                                     |
| `RESEND_API_KEY`, `AUTH_FROM_EMAIL`                      | Mail API key and verified sender                                                 |
| `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | CAPTCHA                                                                          |
| `REDIS_URL`, optional `REDIS_CA_CERT`                    | IGDB cache                                                                       |

Retain the existing Square Blob, IGDB and push variables in `.env.example`.
The authentication secret must match across workers and remain stable across
deployments. Changing it invalidates signed cookies and can invalidate encrypted
second factor data. Never copy secrets into a dump report, Git commit or chat.

Register the exact provider callbacks:

```text
https://uloggd.com/api/auth/callback/google
https://uloggd.com/api/auth/callback/discord
https://uloggd.com/api/auth/callback/twitch
```

## New installations

With an empty PostgreSQL 17 database, `npm run db:apply` installs
`db/baseline/0200_postgresql_baseline.sql`. It contains native authentication,
domain constraints, indexes, RLS, functions and own roles. A checksummed ledger
records all included migrations. A repeated application makes no changes.
Applied SQL files are immutable; subsequent changes require a new migration.

The migration login needs permission to create schemas, extensions and roles.
The runtime pool immediately assumes `uloggd_backend`, a role without login,
superuser or RLS bypass. Domain transactions further assume `uloggd_anon` or
`uloggd_authenticated`, with transaction local verified identity and MFA state.
Neither client input nor an old provider JWT can establish this context.

## Existing installation cutover

1. Create a full custom archive with `scripts/db/backup-database.mts`. Verify its
   checksum, archive contents and an actual isolated restore. Private artifacts
   default to `.migration-artifacts`, outside Playwright's cleaned output.
2. Inventory the existing database with `scripts/db/inventory-supabase.ts`.
   Check email collisions, orphan profiles and identity ownership.
3. Prepare only `db/drizzle` with `tsx scripts/auth/prepare-native-auth.ts`. Run
   `scripts/auth/migrate-supabase-users.ts` in dry run mode, then with `--apply`.
   It preserves UUIDs, verified emails, timestamps and compatible bcrypt hashes.
   It uses keyset batches and never exports OAuth access or refresh tokens.
4. Stop writes from the old application for final synchronization. Recheck source
   counts and hashes before applying `db/migrations`. The account migration does
   not overwrite a password changed in the new system on a repeated run.
5. Apply the domain migrations and deploy the matching native application during
   the same maintenance window. Old application workers must remain stopped while
   profile ownership and permission helpers switch to the native schema.
6. Verify login, email verification/reset, provider callbacks, MFA, passkeys,
   sensitive settings, public reads, ownership denial, cache and push delivery.
   Existing browser sessions must sign in again.
7. Keep the legacy `auth` schema offline for a documented rollback window. Drop
   the obsolete SQL IGDB cache only after Redis hydration and production checks.

The account migration is offline tooling. Its references to legacy tables do
not belong to the application runtime. Historical `supabase/migrations` remain
unchanged for audit purposes.

## Recovery and account security

All password creation and replacement flows use Argon2id v19, 64 MiB,
three iterations, one lane and a 32-byte output. Compatible bcrypt `$2a`,
`$2b` and `$2y` credentials remain usable. Only a verified successful credential
login promotes a legacy or weaker hash, with a conditional update against the
original account ID, provider and password. Failed logins and OAuth accounts
cannot promote it. A concurrent password change wins over the promotion.
Hash work has a bounded queue and at most two active operations per process.
The existing 72-byte password limit remains compatible with legacy bcrypt.

Remote PostgreSQL connections use verified TLS. Set `DATABASE_CA_CERT` and,
when required, the paired `DATABASE_CLIENT_CERT`/`DATABASE_CLIENT_KEY` for
mTLS. Direct tooling inherits these certificates. `SOURCE_DATABASE_*` and `CATALOG_DATABASE_*`
are independent. URL SSL options never override verification. Never disable
certificate validation to resolve a connection error.

Square sources its generated environment through a shell. When setting PEM
fields through its API, preserve surrounding shell quotes and literal `\n`
escapes so spaces in `BEGIN CERTIFICATE` and `BEGIN PRIVATE KEY` are retained.
Read back the representation before restarting, and require the runtime TLS
probe to pass. The launcher validates and normalizes these representations
before forwarding them to Next, notifications and catalog workers. This does
not change certificate verification or trust settings.

Password login requires verified email. Password reset tokens are one use and
revoke existing sessions. Email changes confirm both the previous and new
addresses. OAuth linking requires verified ownership and matching email; an
unverified provider cannot claim an existing email. Provider names and images
never automatically populate a new public profile.

TOTP, one use recovery codes and trusted devices use the native implementation.
An OAuth or passkey login does not bypass the MFA requirement on sensitive
actions. Old passkeys and encrypted MFA secrets require reenrollment because
their format and relying party binding cannot be assumed compatible. The
interface displays reenrollment status without importing unverified secrets.

The two actions that cannot be undone, clearing data (`DELETE
/api/v1/account/data`) and deleting the account (`DELETE /api/account`), also
ask for proof that the owner is present, on top of the MFA gate. An account
with a password sends it, every time. An account without one (OAuth or passkey
only) passes if its session was created in the last 15 minutes. After that it
signs in again, or, with two-factor on, sends a TOTP or recovery code. The
rule is `src/server/api/presence-rules.ts`. The check is
`src/server/api/presence.ts`, which runs through Better Auth's own
`verifyPassword`, `verifyTOTP` and `verifyBackupCode` on the request's
session. Those server calls bypass Better Auth's HTTP rate limiter, and a
signed-in session skips the two-factor lockout, so every proof that is sent
spends one of 10 tries per account per 15 minutes. The tries are counted by
`claim_api_rate_limit` under the bucket `presence`, keyed on the profile id,
under a per-account transaction lock
(`pg_advisory_xact_lock(hashtextextended('presence:' || id, 0))`) taken first,
because the function's own lock is on an `api_keys` row that a profile id
never matches. A refusal names what is missing (`password_required`,
`password_incorrect`, `reauthentication_required` with `second_factor`,
`code_incorrect`, `too_many_attempts`), so the settings dialogs ask for exactly
that.

Turning two-factor off and making new recovery codes take a code and, for an
account with a password, the password. Better Auth's endpoints for them
(`/two-factor/disable`, `/two-factor/generate-backup-codes`) read only
`{ password }`: the code is checked by settings itself, before it calls them,
through `/two-factor/verify-totp` or `/two-factor/verify-backup-code`, and
that check is what writes a recovery code off. The password was only checked
after it, by the endpoint, so a mistyped password used to cost a recovery code
and fail anyway. Settings therefore sends the password alone to
`POST /api/account/presence` first, a same-origin site route (not `/api/v1`)
that runs the presence check with nothing after it. It refuses a session that still owes its second factor (`mfa_required`)
before anything else, reads only `password` (a code in the body is ignored,
so it can never spend one), spends one of the same tries, and answers
`{ confirmed: true }`, or the refusal as `{ error: <reason>, ... }` with 403,
or 429 for `too_many_attempts` with `retry_after`. Only after a yes does the
dialog check the code and send the action, and Better Auth still checks the
password on both. Neither endpoint asks for a code itself: the code check
is the dialog's. An account without a password is answered by the recent
sign-in rule alone; settings does not call the route for it, since
`mustSignInFirst` in `presence-proof.tsx` already decides before a code is
spent.

A recent sign-in is only proof if an old session cannot make itself recent.
For an account without a password, the assurance plugin
(`src/integrations/better-auth/config.ts`) refuses a session older than 15
minutes with 403 `RECENT_SIGN_IN_REQUIRED` on `/two-factor/enable`,
`/two-factor/disable`, `/two-factor/generate-backup-codes`,
`/two-factor/get-totp-uri`, `/two-factor/verify-totp` while enrolling,
`/passkey/generate-register-options` and `/passkey/verify-registration`: each
rotates to a session dated now, hands over a code, or registers a way to sign
in. Setting a first password (`POST /api/account/password`, the site's route
around Better Auth's server-only `setPassword`) is refused the same way, as
`reauthentication_required`, because the password would then be the proof.
Linking a provider is left open: finishing it needs the provider account
itself, which can sign in on its own. `/two-factor/get-totp-uri` also requires
the second factor first (`MFA_REQUIRED`). Settings answers every one of these
refusals, and Better Auth's own `SESSION_NOT_FRESH` on a new passkey, with the
presence check's "Entrar de novo" step (`SignInAgainStep` in
`src/features/settings/components/presence-proof.tsx`), which signs this
account (and no other) out of the browser and comes back to `?tab=security`.

## Several accounts in one browser

A browser holds up to 4 accounts at once (`MAX_DEVICE_ACCOUNTS` in
`src/integrations/better-auth/cookies.ts`), and "Mudar de conta" switches
between them. Nothing on the server links them: the list is the browser's
own cookies.

- **Plugins.** Better Auth's `multiSession` (`maximumSessions: 4`) runs after
  `twoFactor`, so a password sign-in still owing its code is never added, and
  before `nextCookies`. Next to it, `deviceAccounts`
  (`src/integrations/better-auth/device-accounts.ts`) adds three server-only
  endpoints and a hook. There is no client plugin.
- **Cookies.** One signed cookie per account,
  `__Secure-uloggd.session_token_multi-<session token in lower case>`, with
  the session cookie's attributes, beside the active
  `__Secure-uloggd.session_token`. The hook writes the cookie of an account
  the active cookie moves away from when it has none (a session from before
  the plugin, or one whose cookie ran out), writes it again with a full life
  whenever the session cookie is written for it (a refresh, a switch),
  expires cookies whose session is gone, and refuses a sign-in that would be
  a fifth account (403 `DEVICE_ACCOUNTS_FULL`; a provider callback goes to
  `/<lang>/login?error=device_accounts_full`). The refused session is deleted
  and the browser keeps the account it had.
- **No tokens in the browser.** The plugin's own HTTP endpoints
  (`/multi-session/list-device-sessions`, `/set-active`, `/revoke`) answer
  with or take session tokens, every account's at once, so they are in
  `disabledPaths` and answer 404. The site's routes instead are
  `GET /api/account/accounts`, `POST /api/account/accounts/switch` and
  `POST /api/account/accounts/leave` (`src/server/auth/device-accounts.ts`):
  same-origin, cookies only (a request with an `Authorization` header is
  refused), `Cache-Control: no-store`. An account is named by its handle, the
  id of its session, which only answers in a browser that holds that
  session's signed cookie. Answers carry avatar, name, handle, `suspended`
  and `second_factor`; never a token, never an email. Each account in the
  list is read in a transaction of its own as that account
  ([database](../architecture/database.md), "Authorization boundary").
- **Switching** makes another account's existing session the active one.
  It never creates a session, so it is never a recent sign-in (clearing data
  and deleting the account still ask), and it always clears the target
  session's `mfaVerified` and `passkeyVerified`: an account with two-factor
  owes its code again (TOTP or a recovery code, at `/auth/mfa`), and staff
  work that needs a passkey session needs a new passkey sign-in. Until the
  code is given, the session is nobody (`secondFactorOwed` in
  `src/features/auth/mfa-challenge.ts`): the proxy sends every page but
  `/auth/*` and `/login?add=1` to `/auth/mfa`, Arcade's live player
  included; `getAuthUser` answers null; `apiRoute` answers a public read as
  to anybody (and lets the browser keep no copy) and refuses the rest with
  403 `forbidden`, `reason: "mfa_required"`, after the stale-tab check; and
  Better Auth refuses it `/get-session`, the session and provider lists, the
  provider tokens, the passkey list, `/update-user` and `/verify-password`
  over HTTP (`owedCodePaths` in `src/integrations/better-auth/config.ts`;
  the server's own `auth.api` reads still see it). The same holds for a
  passkey or provider sign-in into a two-factor account before its code. An
  account only marked for re-enrolment has no code to give there and keeps
  the narrower gate (`mfaChallengeRequired`). "Confiar neste dispositivo"
  plays no part: it is only read by a password sign-in, and Better Auth
  keeps one trusted account per browser (signing another account in with its
  code and the box ticked replaces it). An account without two-factor
  switches straight in. Suspended and staff accounts are listed and switch
  like any other; a suspended one lands on `/suspended`. A pending password
  sign-in for another account is given up by a switch. Switches into one
  account are limited to 30 per 10 minutes
  (`claim_api_rate_limit`, bucket `account_switch`, keyed on that account
  under `pg_advisory_xact_lock(hashtextextended('account_switch:' || id, 0))`),
  answered 429 with `Retry-After`.
- **Signing out.** `POST /[lang]/auth/signout` is every account in the
  browser (the plugin's `/sign-out` hook deletes each session), as it always
  was. `POST /api/account/accounts/leave` `{ handle?, then }` is one account:
  its session deleted and its cookie expired; when it was the active one,
  `then: "next"` makes the account used last active (owing its code if it has
  two-factor) and `then: "none"` leaves none active. Without a handle and with
  nothing active it gives up a sign-in waiting for its code. With
  `X-Uloggd-Viewer` (`src/shared/api/viewer-header.ts`) naming an account
  that is no longer the active one, it does nothing and answers 409
  `account_changed`. Who uses which:
  - deleting the account (`DELETE /api/account`): the deleted account, then
    `next`;
  - the code step's way out, "Entrar de novo" in settings and in the Arcade:
    the current account, then `none`, so the sign-in that follows is that
    account's and the others stay. The code step names it for what it does:
    "Sair da conta" when a session owes the code (a switch, a passkey or
    provider sign-in), which it signs out of the browser, and "Entrar com
    outra conta" for a password sign-in still waiting for it, which it only
    gives up;
  - the suspension page and the onboarding form (`LeaveAccountForm` in
    `src/features/auth/components/leave-account-form.tsx`):
    `/[lang]/auth/signout?scope=current`, the current account, then `next`.
- **Expiries through Next.** A route that sends Better Auth's cookies on in
  its own answer passes them through `lastingSetCookies`, and expires its
  own with `expiredCookie` (`src/server/auth/route-cookies.ts`).
  `nextCookies` writes the same cookies into Next's store, and Next's merge
  of that store rewrites the answer's lines without `Max-Age=0`: the expiry
  arrived as an empty cookie the browser kept, so "Sair" left an empty
  session cookie, device cookie and the proxy's two behind. A past `Expires`
  survives the merge. The ways out
  (`leaveDeviceAccount`, `useSignOut`) also wait for a list read still on its
  way (`listReadsSettled`), whose answer writes the active account's device
  cookie again and would otherwise land after the sign-out.
- **Adding an account.** `/<lang>/login?add=1` (`addAccountPath` in
  `src/features/auth/add-account.ts`) is the one way a signed-in visitor
  reaches the sign-in form: the proxy lets it through while the request
  carries fewer than 4 device cookies (counted raw, as the plugin counts
  them). Every other redirect away from `/login` stays, and so do the
  suspension and onboarding redirects that run before it. The count only
  decides whether the form opens; the sign-in is what refuses a fifth
  account.
- **Stale tabs.** The locale layout writes the active session's profile id
  (also while it owes its code) into `<meta name="uloggd-viewer">`, and
  every write the browser sends names it as `X-Uloggd-Viewer`: the site's
  API client (`src/shared/api/api-client.ts`) on v1; `viewerFetch` and
  `viewerHeaders` (`src/shared/api/viewer-fetch.ts`) on the site's other
  routes (the uploads, their `XMLHttpRequest`s included, the moderation
  console, the account's own routes, the Backloggd import, view history, the
  Arcade player); and Better Auth's client
  (`src/integrations/better-auth/client.ts`, its `fetchOptions.onRequest`)
  on every call to `/api/auth` that is not a GET, and on the GET that starts
  adding a passkey. A switch reloads the tab it happens in, so the meta
  always names the account the page shows. No header is no check (the
  previous build, the sign-out forms, a provider's callback), nor is no
  session (the endpoint decides); reads are not checked, save that one, and
  API keys never are. The browser reads every refusal as the reload prompt
  (`viewerFetch`, the API client, and the auth client's `onError`). Unit
  tests read every such route, every browser `fetch` write and every
  `authClient` call, and run the auth client's calls and Better Auth's
  endpoints for real; the list of Better Auth's endpoints left unchecked is
  compared against production's own auth (`createUloggdAuth`, every plugin
  it installs). A session write whose header names another
  account than the active session's is refused before anything runs, in
  three places:
  - `apiRoute` (v1): 409 `conflict`, `reason: "account_changed"`
    (`isAccountChanged` reads it in the browser);
  - the site's routes outside v1 that read the session themselves: 409
    `{ error: "account_changed" }`, right after reading it (`staleViewer` in
    `src/server/api/stale-viewer.ts`);
  - Better Auth's endpoints: the same 409 `{ error: "account_changed" }`,
    with Better Auth's `code: "ACCOUNT_CHANGED"` and a `message` beside it,
    from a before hook (`staleViewerPlugin` in
    `src/integrations/better-auth/stale-viewer.ts`) installed ahead of the
    second-factor and recent sign-in gates, so a stale tab is told to
    reload rather than to give a code. It checks every write there (other
    sessions signed out, the email, the password, the profile, passkeys
    added, renamed or removed, two-factor on or off, recovery codes,
    providers linked or unlinked, the account deleted) and any endpoint an
    upgrade adds, except those of signing in or changing accounts, which a
    page sends while another account or none is active and which act on a
    new session, a code the active session owes, an address or a link's
    token: `/sign-in/*`, `/sign-up/*`, the providers' `/callback/*`, the
    code step (`/two-factor/verify-totp`, `/two-factor/verify-backup-code`,
    `/two-factor/verify-otp`, `/two-factor/send-otp`), the passkey sign-in
    (`/passkey/verify-authentication`), `/sign-out` (every account),
    `/send-verification-email`, `/request-password-reset`,
    `/reset-password`, and `/get-session` taken as POST. Only over HTTP:
    the server's own `auth.api` calls come from site routes that make the
    check first. The passkey registration's options
    (`/passkey/generate-register-options`) are a GET but are checked as a
    write (`ceremonyStartPaths`): they open the device's passkey dialog for
    whichever account is active, and a stale tab that got that far left a
    passkey on the device that the server then refused to store. Refused
    there, no challenge is made and the dialog never opens.
- **The menus.** "Mudar de conta" sits in every account menu (the sidebar's,
  the phone drawer's and the developer portal's;
  `src/components/layout/account-switcher.tsx`): a submenu where there is
  room beside the menu, a sheet on a phone. The list is read when a menu
  opens, never with the page, and shows avatar, name, @username, a check on
  the active account and a "Suspensa" mark. "Adicionar conta" is disabled at
  4 with the reason under it. "Gerenciar contas" is a dialog with a "Sair"
  per account and "Sair de todas as contas". In the menu, "Sair da conta"
  leaves the account the page shows and moves to the next one, and "Sair de
  todas as contas" sits beside it whenever the browser holds more than one.
  A switch loads the same address again with `location.replace`, or the
  section's root for a page only its owner has (an application in the
  developer portal, a staff review play; `switchDestination` in
  `src/features/auth/account-switch.ts`), through `/auth/mfa` first when the
  account owes its code. The code page and the login page (when accounts are
  held but none is active) offer "Continuar como @a", a switch back with no
  password. The account to go back to is remembered in the tab's
  `sessionStorage`; a handle never goes in an address.
- **Other tabs follow.** Every page load writes the account it was rendered
  for to `localStorage` `uloggd:account` (`src/shared/api/account-change.ts`;
  `AccountWatch` in the locale layout). Another tab still showing a
  different account hears the `storage` event, or finds out when it is next
  seen, and reloads; the Arcade player instead ends a running play and says
  why. A page only ever writes the account it was rendered for, so tabs never
  correct each other in a loop. The code step with nobody on it (a password
  sign-in waiting for its code) writes nothing (`announcesViewer`): no
  account has changed hands yet, so the other tabs follow once the code makes
  the new account active, and not at all when the person goes back to the
  account they had. A tab reloads on its own at most once in 10 seconds
  before it asks instead ("Outra conta está ativa agora", reload or not). A
  write refused with 409 `account_changed`, from anywhere on the page, brings
  up the same question, and only then does it say nothing was saved: the API
  client and `viewerFetch` fire `uloggd:account-stale`.
- **Review drafts.** The text of a review not yet sent waits in
  `localStorage` under `uloggd:review-draft:<profile id>:<game id>`, so
  another account in the browser never opens on it. The earlier game-only
  key is taken over once by the first account to open that game's composer.
- **Browser caches.** The `private` answers `apiRoute` lets a browser keep
  (anonymous public reads, and the routes with `browserCache`, which hold
  nothing of the reader's) say `Vary: Cookie, Authorization`, so a copy is
  reused only for the credentials it was asked with and a switch never reads
  another identity's answer back. An answer carrying the reader's like marks
  is never kept for a signed-in reader at all
  (`docs/architecture/public-api.md`).
- **Push.** A browser's push endpoint stays registered to the account that
  turned notifications on there (`UNIQUE (endpoint)`), whichever account is
  active, so every push names its recipient on a line under its sentence
  ("para @ana"; `pushMessage`). Leaving for good forgets the browser:
  "Sair" and "Gerenciar contas" call `leaveDeviceAccount` with
  `forgetPush: true`, and "Sair de todas as contas" (`useSignOut`) posts
  the endpoint as the `push_endpoint` form field; the server deletes the
  leaving accounts' row for that endpoint, one transaction per account as
  that account (`forgetBrowserPush`). "Sair" on the suspension page and in
  onboarding (`LeaveAccountForm`) is a plain form that, once the page's
  script runs, looks the endpoint up first and sends it in the same field;
  posted before the script has loaded it sends none, and the account keeps
  its notifications here. "Entrar de novo" sends nothing on purpose: the
  same account signs straight back in. No migration.
- **Steam and Twitch.** The connect state cookie is `nonce:lang:profile id`
  (`src/features/connections/connect-state.ts`). The callback refuses a
  state started by another account than the one signed in now with
  `?steam=account_changed` or `?twitch=account_changed`, before Steam's
  signature check or Twitch's code exchange, and a state without an account
  with `failed`.
- **Rolling out and back.** No migration: the plugin has no schema. A
  replica still on the previous build ignores the device cookies, sends
  `/login?add=1` home, and its sign-out leaves the other accounts' sessions
  alive (listed in each account's Sessões) until they expire. It also
  ignores `X-Uloggd-Viewer` (no stale-tab check), keeps no `Vary` on its
  cached answers, ignores the `push_endpoint` of a sign-out, and sends
  pushes without the recipient's line. Its `/api/account/accounts` routes
  answer 404 with its own page, so the menus offer "Tentar de novo" instead
  of the list, and "Sair da conta" falls back to the sign-out route (on that
  replica it signs out the active account alone) only on that answer
  (`unavailable` in `device-accounts-client.ts`) and when the list was read
  and holds no other account (`leaveBySigningOut`): on a replica already on
  this build the same route signs out every account, so a list never read,
  a network error or a 500 is reported instead. A Steam or
  Twitch connect started on the previous build and finished on the new one
  fails once (its state names no account), and a Steam connect going the
  other way lands on the settings page in Portuguese; connecting again
  works. Rolling back leaves the device cookies unread and their sessions to
  expire within 30 days.

## Rollback

Before reopening writes after a physical host migration, the previous artifact
and untouched source are a coordinated rollback. Once users write to Square,
Square is authoritative: freeze it and capture its latest data before any
reversal. The previous bcrypt-only artifact cannot verify newly created
Argon2id passwords. Do not switch blindly to that artifact or the old source
after release. Prefer a compatible forward fix, or reconcile the latest data
with an application that supports both hash formats.

Keep the full backup, provider environment and previous deployment available.
Rollback requires stopping writes, restoring the verified archive to a clean
database, switching both database and application back together and checking
counts and permissions. It discards writes made after the backup unless those
are separately reconciled. Do not run an old application against a partly
migrated database or restore a backup over a live database.

## Move the database tomorrow

1. Quiesce writes and dump the application database with `pg_dump --format=custom
--no-owner --no-acl`. Save the own role and grant definitions from the baseline.
2. Prepare a clean PostgreSQL 17 target with `pgcrypto` and `pg_trgm`; create the
   three own roles and their membership before restoring. Restore schema and
   data with `pg_restore --no-owner --no-acl`, then restore own grants.
3. Grant the target runtime login membership in `uloggd_backend`. Keep its
   privileges bounded; the migration login is an offline operations credential.
4. Change `DATABASE_URL` and `DIRECT_URL`, restart the application and run the
   database, native auth and public API checks. Provider callbacks and the
   authentication secret stay tied to the site origin, not the database host.
5. Check row counts, native user/profile ownership, RLS, sessions, push leases,
   indexes and Redis hits before reopening writes.

Redis holds IGDB data only. It does not hold the authoritative account or
domain records and does not need copying when moving PostgreSQL. The managed
cache may deny Redis `CONFIG`; the application enforces a shared memory budget
and reserves headroom, but server configuration remains the provider's concern.

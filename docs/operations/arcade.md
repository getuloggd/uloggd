# Arcade operations

How Arcade is run in production: its secrets, the Cloudflare rules it needs,
the phase 0 browser checks, the background work, the kill switch and the
takedown runbook, and how reviewers and mystery shoppers work. The design and
its reasons are in `docs/architecture/arcade.md`; the section numbers below
refer to it.

Everything here that changes production (a secret, a Cloudflare rule, a
flag, a suspension) is done by the owner or by staff in the console. Agents
prepare and diagnose; they never set secrets, change replicas or act on an
app.

## Configuration

| Variable                                             | Where                       | Purpose                                                                                            |
| ---------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------- |
| `ARCADE_ID_KEYS`                                     | Every replica's environment | Signs identity and data event tokens (5.3). Without it both are off: `identity_unavailable`        |
| `ARCADE_DISPATCH_SECRET`                             | Every replica's environment | Guards `/api/arcade/recheck` and `/api/arcade/deliver-event`. Without it the worker does not start |
| `REDIS_URL`                                          | Already set                 | Arcade's caches share the catalogue's Redis; without it every read goes to PostgreSQL              |
| `ARCADE_E2E_ORIGINS`, `ARCADE_E2E_HEARTBEAT_SECONDS` | Test runs only              | Ignored unless `ULOGGD_E2E=1`, which `check-production-env.mjs` refuses                            |

Both secrets are `required: false` in `scripts/deploy/production-env.mjs`:
the site runs without them, with Arcade's identity, data events and re-checks
off. Both are runtime variables, read when the process starts, so a change
takes effect when the replica restarts (the next deploy restarts it).

**Never put either in `.env.local`.** That file holds production credentials
for local scripts; the test guard withholds both (`WITHHELD_CREDENTIALS`), and
local runs generate ephemeral values instead. Set them on **both** replicas,
with the same values, in the Square Cloud dashboard (or in the canonical
environment file, `ULOGGD_RUNTIME_ENV_FILE`, which the deploy merges into
every replica), then confirm they agree without printing them:

```powershell
npm run deploy:replicas -- env-check     # read-only: configured, missing, differs, invalid
```

### Identity keys

```powershell
npm run arcade:key -- --out C:\path\outside\the\repository\arc-2026-10.json
```

`scripts/arcade/generate-identity-key.mjs` writes the private P-256 key as one
JSON object to the file named, refuses any path inside a git work tree and
any existing file, and prints only the `kid` and the public coordinates.
`ARCADE_ID_KEYS` is a JSON array of those objects, each with a `state`:

```json
[{ "kid": "arc-2026-10", "d": "...", "x": "...", "y": "...", "state": "sign" }]
```

Exactly one key is `sign`; any others are `verify`. `GET /api/v1/arcade/jwks`
lists every key, `sign` and `verify`, without `d`. Keep the private files
offline (a password manager attachment); the replicas' environment is the
only place they are used.

Paste the array as it is, without quotes of your own. Square Cloud keeps it
between single quotes (`'[...]'`, because it holds double quotes) and its API
returns it so, which is expected: the replica and the deploy's env check
both take one layer of quotes off, and refuse a value quoted twice.

**Rotation, every 6 months** (put the dates in the developer docs'
rotation calendar when publishing the new public key):

1. Generate the new key and add it as `verify` beside the current `sign` key,
   on both replicas. Deploy.
2. After 48 h (every verifier has fetched the JWKS with the new key), make the
   new key `sign` and the old one `verify`. Deploy. Publish the new public key
   in the developer docs.
3. After 24 h more, remove the old key. Deploy. Identity tokens live 5
   minutes; a data event token is signed when it is delivered (5.5), so a
   developer who verifies on receipt never sees the old key again.

**Compromise of a private key:**

1. Remove the key from `ARCADE_ID_KEYS` on both replicas at once. If it was
   the `sign` key, generate a new one and make it `sign` in the same change.
   Restart both replicas (a deploy of the running commit does it).
2. Purge `https://uloggd.com/api/v1/arcade/jwks` in Cloudflare.
3. Email every Arcade developer: which `kid`, from when, and that sessions
   their servers opened with tokens from that key should be ended.

Exposure lasts as long as a verifier's JWKS cache: at most 5 minutes for the
SDK's `./server`, 10 minutes for verifiers that follow the docs. A verifier
that pinned the published keys keeps trusting the removed key until its
operator updates it.

### Dispatch secret

At least 32 random characters, the same on both replicas (the environment
check expects agreement; each replica's worker only ever calls its own
routes). Generate it in a password manager rather than on a shared terminal.

Rotate it by changing it on both replicas and restarting them. A replica
reads it once at start, for its worker and its web workers together, so
there is no window in which a replica's worker and routes disagree. If it
leaks, rotate it: on its own it lets a caller hand the routes a claim id and
token, which only do something for a claim that is live in the database.

## Cloudflare (owner, phase 0)

The rules live in the Cloudflare dashboard for `uloggd.com`. Record each one
here when it is created.

| Rule                                 | What                                                                                                                                                                                                  | Done |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| JWKS reachable by servers            | A WAF custom rule with the Skip action (managed rules and bot protection) for exactly `GET /api/v1/arcade/jwks`; nothing else is exempted. Confirm the plan's bot protection can be skipped by a rule |      |
| Player documents bypass the cache    | Cache rule, bypass, on `/(pt-BR\|en\|es)/arcade/*/play`, `/(pt-BR\|en\|es)/moderation/arcade/play/*` and `/(pt-BR\|en\|es)/developers/applications/*/arcade/test/*`                                   |      |
| No content injection on player paths | The same three paths: Rocket Loader, Email Obfuscation, JavaScript Detections, Web Analytics (automatic setup) and Zaraz off                                                                          |      |
| HSTS                                 | Confirm HSTS is on with `includeSubDomains` for `uloggd.com`                                                                                                                                          |      |

Verify the JWKS rule from a server outside the workstation (Cloudflare
challenges scripted requests from unknown clients, which is the point):

```bash
curl -sS -D - https://uloggd.com/api/v1/arcade/jwks -o /dev/null   # expect 200, application/json
```

The developer docs warn never to fetch keys from a `*.squareweb.app` address:
another Square Cloud tenant could claim a released name and serve its own.

Phase 0 also diffs the headers and body of a player document served through
Cloudflare and Square Cloud's edge against the replica's own response
(`<app>.squareweb.app`): exactly one `Content-Security-Policy` header, with
`frame-src` equal to the game's origin, and no injected script.

## Phase 0 browser matrix

Run on the E2E fixture (`http://localhost:3100` with
`http://arcade-fixture.localhost:3201` and `http://arcade-evil.localhost:3202`,
see the `local-test-stack` skill) and on a staging play in production before
the first external release. Write the browser version with each result.

| Check                                                                                  | Chromium | Firefox | Safari | Notes |
| -------------------------------------------------------------------------------------- | -------- | ------- | ------ | ----- |
| The parent's `frame-src` blocks a navigation the frame starts itself to another origin |          |         |        |       |
| The parent's `frame-src` blocks a 3xx redirect of the frame to another origin          |          |         |        |       |
| Where the `securitypolicyviolation` event lands (parent document or frame)             |          |         |        |       |
| Whether a blocked frame fires `load` on the iframe element                             |          |         |        |       |
| `MessagePort` `close` event support                                                    |          |         |        |       |
| `next.config` and proxy headers on a player document: exactly one CSP header           |          |         |        |       |
| Local Network Access from the frame is denied                                          |          |         |        |       |
| External protocol launches from the frame (`mailto:`, custom schemes)                  |          |         |        |       |
| `history.back()` from the sandboxed frame: does it traverse the top-level history      |          |         |        |       |
| Sandboxed downloads are blocked                                                        |          |         |        |       |
| Picture-in-picture from the frame is blocked                                           |          |         |        |       |
| Third-party cookies the game sets: sent, partitioned or blocked                        |          |         |        |       |
| `localhost:3100` session cookies never reach `arcade-fixture.localhost`                |          |         |        |       |

**iOS, by hand** (Safari on an iPhone, and the installed web app):

- [ ] the bar stays visible; "fullscreen" falls back to `100dvh`
- [ ] audio starts after the first tap in the game
- [ ] a hidden tab unmounts the game after 5 minutes
- [ ] the orientation hint shows for a game locked to the other orientation
- [ ] the cookie notice never covers the bar
- [ ] Fechar ends the play and returns to the store page

## Background work

`src/server/runtime/arcade-worker.js`, started by the launcher on every
replica unless `ULOGGD_MAINTENANCE=1`, and only with `DATABASE_URL` and
`ARCADE_DISPATCH_SECRET`. Its own one-connection pool acts as
`uloggd_backend`. Every 60 s:

1. it claims due re-checks (`private.claim_arcade_rechecks(4)`) and posts each
   `{id, token}` to its own replica's `POST /api/arcade/recheck`, which runs the
   check and completes it;
2. when `ARCADE_ID_KEYS` is set, it claims data events
   (`private.claim_arcade_data_events(10)`) and posts each to
   `/api/arcade/deliver-event`, which signs and sends it;
3. hourly, it runs `private.prune_arcade()`.

Every claim has a lease and a token in PostgreSQL, so the replicas share the
work, and a claim lost with a dying replica is taken again when its lease
ends. Its log lines, each written once per outage rather than per try:

| Line                                                                | Meaning                                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `[arcade] background work paused; claims will be retried`           | The database refused a claim or the prune (outage, or the Arcade migrations not applied yet)     |
| `[arcade] a route did not finish a claimed job; it will be retried` | A route answered other than 204, 202 or 409, or did not answer within 75 s                       |
| `[arcade] Redis unavailable; reading the database`                  | A web worker could not reach Redis; Arcade reads PostgreSQL until it can (at most once a minute) |

### Re-checks

Each listed app is re-checked daily, with up to 3 h of jitter, and within the
hour after a report (at most once an hour per app). A check runs from the
replica: the proof file, the entry with no redirect, framing, the network
fingerprint and the signals (3.3).

- **Two failures of proof, redirect or framing at least an hour apart** hide
  the app (`invariant`). The next passing check lists it again.
- **A provider change together with a TLS key (SPKI) change** hides the app
  (`provider_change`) until a re-review passes.
- **A changed entry hash** only shows "Alterado desde a revisão": a site can
  serve the checker the bytes that were reviewed, so a hash is a signal.

To see what the checker saw, open the app in the console's Publicados tab.
For aggregates, from an operations connection (never print the URLs to a
shared place):

```sql
SELECT date_trunc('day', completed_at) AS day, passed, count(*)
FROM public.arcade_url_checks
WHERE completed_at > now() - interval '7 days'
GROUP BY 1, 2 ORDER BY 1;

SELECT error, count(*) FROM public.arcade_url_checks
WHERE completed_at > now() - interval '1 day' AND NOT passed
GROUP BY 1 ORDER BY 2 DESC;
```

Errors are codes, never hosts: `dns_failed`, `address_refused` (the name
resolved to a private, reserved or IPv4-embedding address), `timeout`,
`tls_failed`, `too_large`, `connection_failed`, `url_invalid`, `url_denied`,
and for the proof `proof_status`, `proof_invalid`, `proof_too_large`,
`proof_app_missing`.

### Data events

The portal shows each app's pending and failed counts; Publicados lists the
apps with failures, and the owner of an app gets at most one email a day
while failures exist. Retries run after 1 min, 5 min, 30 min, 2 h and 6 h,
then every 12 h for 7 days, then the event is failed (5.5). A developer whose
endpoint keeps failing is contacted by staff; failed events are not resent
automatically.

### Redis

`arcade:frame:live:<slug>` (30 s), `arcade:state:<app id>` (30 s),
`arcade:global` (30 s) and `arcade:play:<instance id>` (10 min) are caches
(`src/features/arcade/server/arcade-cache.ts`). Every change to an app's
playability deletes its keys; with Redis down every read goes to PostgreSQL,
and an invalidation that could not reach Redis is bounded by the 30 s TTL.

## Kill switch

| Scope       | Who                        | Where                                        | Passkey                        |
| ----------- | -------------------------- | -------------------------------------------- | ------------------------------ |
| One app     | Staff (MODERATOR or ADMIN) | Console, Arcade, Publicados: Suspender       | Not to suspend; yes to restore |
| Every app   | ADMIN                      | Console, Arcade, Publicados: the global kill | Not to set; yes to clear       |
| A developer | Moderation, site ban       | The account panel's ban, as for any account  | As for any ban                 |

One transaction sets the status or flag, writes the audit and the
notification; the request then deletes the Redis keys. From then on:

- launches and identity tokens are refused at once;
- new player documents get `frame-src 'none'`;
- running frames close with 4010 within 60 s, unless the game blocks the
  page's main thread (Safari, Firefox for Android and Chrome for Android can
  share it with a cross-site frame).

A site ban also adds the exact hosts of the developer's releases to the
denylist. Their site keeps existing; uloggd stops framing it.

Restrictive actions never wait for a passkey: suspend, set a flag, reject,
schedule a re-review, add a denylist entry. Undoing them does.

## Takedown runbook

| Report reason                            | Target                                                 |
| ---------------------------------------- | ------------------------------------------------------ |
| `CHILD_SAFETY`                           | Suspend immediately; within 1 h while staff are online |
| `SCAM` (phishing, ClickFix, fake prizes) | Suspend the same day                                   |
| Everything else                          | Decide within 2 business days                          |

1. **Suspend first** when the report is credible: a suspension is reversible,
   and the kill reaches running frames within 60 s.
2. **Preserve evidence**: the case, the latest `arcade_url_checks` rows of
   the app (they hold the hash, addresses, provider and signals) and the app's
   timeline. All of it stays 180 days, removed apps included. **Never
   download, screenshot or collect abusive images.**
3. **CSAM**: report to SaferNet Brasil's hotline and to the Polícia
   Federal, with the URL and the time seen, and nothing else. Do not keep
   copies.
4. **Copyright**: notices arrive at the contact address. Unlicensed IP is a
   refusal reason (`unlicensed_ip`); suspend while it is settled when the
   notice is credible.
5. **The terms**: cloaking (serving reviewers or the checker something else),
   behaviour switches and abuse of minors end the developer's account: a
   site ban, which also denylists their hosts.
6. Decide the case in the console with the canned reason; the developer is
   notified without the reviewer's name.

## Reviewers

Named reviewers only, and nobody reviews their own app. An ADMIN adds a
reviewer in the console (Arcade, Acesso); a reviewer must be a MODERATOR or
ADMIN.

Before the first review, each reviewer:

- enrols a passkey and signs in with it for every review session: claims and
  decisions refuse a session that did not sign in with a passkey while
  `require_staff_passkey` is on (the default);
- reviews on desktop Chromium, which keeps a cross-site frame out of the
  staff page's process; the review page warns on other browsers;
- opens a fresh guest or incognito window for each review, so no earlier
  service worker or storage applies;
- connects through a VPN with rotating exits, never from home.

Each claim plays as a fresh persona: a generated nickname and a new pairwise
id, never the staff account. Approval needs 3 minutes of that persona's play
in the claim and a fresh passing check. Any credential, two-factor or payment
prompt inside a pending game means rejection and a flag. The checklist and
the canned reasons are in 10.2.

## Mystery shopper

Weekly, a staff member plays a sample of listed games from an ordinary
account (not staff, not a reviewer) on an ordinary network (a phone on
mobile data, a home connection), without a VPN, on a phone and on a desktop.
The point is to see what players see, which a site can serve differently
from what reviewers and the checker see.

- Pick the most played games of the week plus any with "Alterado desde a
  revisão" or a recent report.
- Play each for a few minutes; look for anything the review would refuse:
  sign-in or payment forms, instructions to run commands, ads, chat.
- When something differs from the review, schedule a re-review (Publicados,
  Agendar re-revisão), with a staff note of what was seen, when and from
  which network; suspend if it is a `SCAM` or `CHILD_SAFETY` matter.

## Rolling deploy

Migrations 0125 to 0128 go first (`npm run db:apply`, when the owner asks),
then the phase 1 build. While the build rolls:

- a replica still on the previous build answers 404 on the Arcade paths and
  has no Arcade worker; the new replica's worker does all the claiming;
- a new replica against a database without the Arcade migrations logs
  `[arcade] background work paused` once and retries every minute; nothing
  else is affected.

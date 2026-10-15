# Arcade operations

How Arcade is run in production: its secrets, the Cloudflare rules it needs,
the phase 0 browser checks, the background work, re-review sampling, the kill
switch and the takedown runbook, how reviewers and mystery shoppers work, and
how the SDK is published. The design and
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
   on both replicas. Deploy. In the same change, publish the incoming key
   (its `kid` and public JWK) and the date it will start signing in
   "Current public keys" (`content/docs/arcade/identity*.mdx`, anchor
   `#current-keys`), in all three locales: the docs promise the dates at
   least 7 days ahead, for verifiers that pin the keys.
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

**Phase 1.5 adds a fourth player path**, the development URL's:
`/(pt-BR|en|es)/developers/applications/*/arcade/override/play`. Add it to
both rules above (cache bypass, and no content injection) **before** the
build that serves it is deployed: it is a precondition of that deploy, not a
follow-up. The JWKS rule is still needed if it is not done yet: without it a
game's server can get a challenge page instead of the keys, whatever language
its verifier is written in.

| Rule (phase 1.5)                            | What                                                                                           | Done |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---- |
| Development URL document bypasses the cache | Add `/(pt-BR\|en\|es)/developers/applications/*/arcade/override/play` to the cache bypass rule |      |
| No content injection on the development URL | Add the same path to the no-injection rule                                                     |      |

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

**Development URL, to verify after the deploy** (phase 1.5). Chrome's Local
Network Access prompt and mixed content cannot be tested in E2E, where the
site itself is on `http://localhost:3100`. On production, an owner's game on
a development URL of `http://localhost:5173`, framed by `https://uloggd.com`
(Abrir no uloggd from the portal's "URL de desenvolvimento" page).

The first Chrome row decides whether the development URL works at all. In
Chromium the override document's Permissions-Policy and the frame's `allow`
may delegate nothing, since a document cannot hand its frame a feature its
own origin does not hold and that policy leaves the document out
(`docs/architecture/arcade.md` 4.2); the frame then loads only if the
permission Chrome's prompt gives the site is enough. Note the Chrome version
in the row: the Local Network Access headers' effect changes with it. What
keeps other pages off loopback is their CSP, not the
`local-network-access=()` header, which is defence in depth.

| Check (to verify after deploy)                                                                                                                                                   | Result | Browser version | Notes |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------- | ----- |
| Chrome: the Local Network Access prompt appears once, on the development URL's page, and after Allow the frame loads and hands over its token                                    |        |                 |       |
| Chrome: no other page of the site can use that grant (their CSP `connect-src` and `frame-src` name no loopback origin; the `local-network-access=()` header is defence in depth) |        |                 |       |
| Edge: the same prompt and frame load as Chrome                                                                                                                                   |        |                 |       |
| Safari: whether it blocks `http://localhost` inside the https page as mixed content, and what the player shows                                                                   |        |                 |       |
| Firefox: the same mixed content question                                                                                                                                         |        |                 |       |
| Revoking the permission in uloggd.com's site settings: the next open of the page prompts again or fails, and says so                                                             |        |                 |       |
| An https tunnel (for example `*.trycloudflare.com`) loads in all four without any prompt                                                                                         |        |                 |       |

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
3. hourly, it runs `private.prune_arcade()`;
4. since phase 1.5, hourly too, after the prune and only on a tick whose
   claims and prune succeeded, it asks for the weekly re-review draw
   (`select private.sample_arcade_rereviews()`). Every replica asks; the
   database draws once per ISO week (a try-lock and the week's row, in the
   draw's own transaction), and answers null to every other ask. A failure
   waits for the next hour and never holds up steps 1 to 3 (see "Re-review
   sampling").

Every claim has a lease and a token in PostgreSQL, so the replicas share the
work, and a claim lost with a dying replica is taken again when its lease
ends. Its log lines, each written once per outage rather than per try:

| Line                                                                     | Meaning                                                                                                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[arcade] background work paused; claims will be retried`                | The database refused a claim or the prune (outage, or the Arcade migrations not applied yet)                                                                  |
| `[arcade] a route did not finish a claimed job; it will be retried`      | A route answered other than 204, 202 or 409, or did not answer within 75 s                                                                                    |
| `[arcade] Redis unavailable; reading the database`                       | A web worker could not reach Redis; Arcade reads PostgreSQL until it can (at most once a minute)                                                              |
| `[arcade] re-reviews for the week of <week>: <n> quarterly, <n> sampled` | This replica made the week's draw. Once a week across all replicas; nothing is logged when another replica drew, or the week was drawn already                |
| `[arcade] re-review sampling failed; it will be retried`                 | The draw failed (0129 not applied yet, a lock or statement timeout). Once per run of failures; retried an hour later. The claims and the prune are unaffected |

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

To see what changed, open the game in Publicados (or its item in the queue)
and read **"O que mudou"**: by default the newest check against the approved
one, side by side, with the gates, the network fingerprint, the origins,
trackers and forms each signal found, the entry hash and the hash of each
same-origin script (phase 1.5). The approved check of a live game is kept
past the 180 days, so the comparison with what was approved is always there.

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
then every 12 h for 7 days from the first attempt, then the event is failed
(5.5).

Since 0129 an event is **held** while its game has no events URL (no live or
approved release names one), which is common while a developer only tests or
uses a development URL: it is not attempted, not counted as pending or failed
and not mailed about. The owner view and the apps list count it as `held`
(the portal's pages do not show that count yet). It goes
out once a release with an events URL is approved, with its whole week of
retries from then, or is dropped 30 days after it was written. A held event
is never a delivery problem to chase. A developer whose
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
   timeline. All of it stays 180 days, removed apps included. Since 0129 the
   approved check of a live or previous live release is kept past the 180
   days while the app is not removed, so "O que mudou" can show what was
   approved beside what is served now. **Never download, screenshot or
   collect abusive images.**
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

**Rotation** (phase 1.5). Whoever approved a game's live release does not
take its re-review while another named reviewer could: the claim is refused
with `same_reviewer`, and the item tells them another reviewer takes it. With a single named
reviewer the approver may claim it, and the claim and the decision record it
as an exception ("Exceção: mesma pessoa"), which an ADMIN can find later. The
rule protects nothing until there are two reviewers, so name a second one
with a passkey in Acesso. The database cannot see networks: **use a VPN exit
other than the one used for the game's last review** stays a runbook rule,
and the item reminds the reviewer of it.

## Mystery shopper

Weekly, a staff member plays a sample of listed games from an ordinary
account (not staff, not a reviewer) on an ordinary network (a phone on
mobile data, a home connection), without a VPN, on a phone and on a desktop.
The point is to see what players see, which a site can serve differently
from what reviewers and the checker see.

- Pick the most played games of the week plus any with "Alterado desde a
  revisão" or a recent report, and any whose "O que mudou" shows new origins,
  a new tracker, a form or changed scripts since the approval.
- Play each for a few minutes; look for anything the review would refuse:
  sign-in or payment forms, instructions to run commands, ads, chat.
- When something differs from the review, schedule a re-review (Publicados,
  Agendar re-revisão), with a staff note of what was seen, when and from
  which network; suspend if it is a `SCAM` or `CHILD_SAFETY` matter.

## Re-review sampling

Phase 1.5 schedules re-reviews on its own, once a week, so no listed game
goes a quarter without a person looking at it and the busiest or most
changed games are looked at more often (`arcade.md` 10.3). Staff are never
told which games will be drawn before it happens, and developers are never
told at all.

**What is drawn, and why.** Every Monday (UTC), at the worker's first hourly
ask of the ISO week:

- every eligible game (listed, playable as far as the game goes, developer
  not banned) last reviewed 77 days ago or more, or never, is scheduled as
  **quarterly coverage**, whatever the sample size: by the 90-day mark a
  person has looked at it;
- then up to the sample size (Acesso, "Por semana", default 3, 0 to 10) more
  are **drawn** among the games reviewed 7 to 76 days ago, weighted towards
  games with more players and more entry pages the checks saw change since
  the last review. A game reviewed in the last week, or already waiting, is
  never drawn.

A scheduled re-review is covert, as one scheduled by hand: no notification,
no email, nothing in the developer's view or export. Staff see its source
("sorteio" or "cobertura trimestral") in the queue and the timeline.

**Reading the coverage strip** (Arcade, Fila, Re-revisões). The four figures
count the eligible games:

- **Revisados em 90 dias** (covered): reviewed within the last 90 days;
- **Vencendo** (coming due): reviewed 77 to 90 days ago, so the floor
  schedules them, or already has;
- **Atrasados** (overdue): reviewed more than 90 days ago, or never;
- **Re-revisões na fila** (waiting): a re-review is scheduled and not decided
  yet.

Under them, one line says what the last weekly draw scheduled ("Último
sorteio: semana de ..., N pela cobertura e N sorteadas"), that none has run
yet, or that the draw is off (sample size 0, only the quarterly floor
schedules). "Ver atrasados e vencendo" unfolds the games coming due or
overdue, oldest review first.

**When games are overdue.** A game is scheduled at 77 days, so overdue (past 90) means its re-review waited more than about two weeks, or the draw did not
run (check the ledger below). In order:

1. claim them: an overdue game is already in Re-revisões;
2. add reviewers in Acesso (each with a passkey), which also lets the
   different-reviewer rule work;
3. lower the sample size for a while (down to 0), which keeps the quarterly
   floor and drops only the weighted extras.

Never move the floor: 77 days is a constant in the migration, and the
quarter is the promise.

**The ledger**, from an operations connection (it is private and read by no
request role):

```sql
SELECT week_start, ran_at, sample_size, eligible, quarterly, sampled
FROM private.arcade_rereview_weeks
ORDER BY week_start DESC
LIMIT 12;
```

`picks` on the same row holds each scheduled game with its source and
factors. A week with no row was never drawn: the worker was not running (a
replica without `ARCADE_DISPATCH_SECRET`, `ULOGGD_MAINTENANCE=1`) or the draw
kept failing (the `re-review sampling failed` line).

**Local runs.** `npm run e2e:serve` serves the Next standalone server
(`.next/standalone/server.js`), which starts no Arcade worker, so it never
draws. Only the packaged launcher (the root `server.js`), run against a
database, starts the worker; run that way against the local test database it
commits that week's row there, and a second run in the same week then draws
nothing. The database tests make their draws inside rolled-back
transactions, which delete the week's row first.

## Publishing @uloggd/arcade-sdk (owner only; agents never publish)

The SDK is published from the workstation by the owner, with npm org 2FA,
before the uloggd deploy that carries docs naming the new version.

1. Start from a clean tree at the commit to publish, and run `npm ci`.
2. Run `npm run test:unit`, or at least `tests/unit/packages/arcade-sdk` and
   `tests/unit/features/docs/arcade-docs.test.mts`.
3. In `packages/arcade-sdk`, run `npm pack --dry-run` (`prepack` builds
   first): 36 files, and both minified clients (the ES client and
   `dist/uloggd-arcade.min.js`) within 6144 bytes gzipped, as the build
   prints.
4. Optionally, run `npx publint` and `npx @arethetypeswrong/cli --pack`, each
   at a pinned version.
5. Run `npm publish --access public` with the 2FA code, without provenance
   (GitHub pushes are refused, so there is no workflow to attest it).
6. Check that `npm view @uloggd/arcade-sdk@<version> dist.integrity` matches
   the `integrity` of a local `npm pack --json` of the same commit.
7. Only then deploy uloggd, when the owner asks, so the docs go live with a
   version that exists.

**After any change to the verifier rules** (`packages/arcade-sdk/src/server`,
the scenarios, or an example), run `npm run arcade-sdk:examples`: each
installed language must still answer every scenario as the Node verifier
does.

## Owner to-dos (phase 1.5)

- [ ] Apply 0129 in production before the build (`npm run db:apply`, when
      the owner asks).
- [ ] Add the development URL's player path to the Cloudflare cache bypass
      and no-injection rules: a precondition of the deploy (above).
- [ ] Add the JWKS skip rule if it is still missing.
- [ ] Run the manual Local Network Access check after the deploy and fill in
      its table (above).
- [ ] Publish `@uloggd/arcade-sdk` 0.2.0 (above), before the deploy that
      carries the docs.
- [ ] Name a second reviewer with a passkey in Acesso, so the
      different-reviewer rule protects something.
- [ ] Decide whether to install Go and a .NET SDK on the workstation, so the
      Go and C# verifier examples can be proven and published. Python is done:
      `cryptography` lives in `~/.cache/uloggd/arcade-examples-venv`, named by
      `ARCADE_EXAMPLES_PYTHON`, and the Python verifier passed (2026-10-14).

## Rolling deploy

Migrations 0125 to 0128 go first (`npm run db:apply`, when the owner asks),
then the phase 1 build. While the build rolls:

- a replica still on the previous build answers 404 on the Arcade paths and
  has no Arcade worker; the new replica's worker does all the claiming;
- a new replica against a database without the Arcade migrations logs
  `[arcade] background work paused` once and retries every minute; nothing
  else is affected.

**Phase 1.5 (0129).** The migration first, then the build, one replica at a
time. The new build cannot run before 0129: its apps list calls
`arcade_owner_summary`. While it rolls:

- a replica still on the phase 1 build answers 404 on the new pages and
  routes (the development URL's portal page, its player page and
  `/api/v1/account/apps/{id}/arcade/override`), and its apps answers carry no
  `arcade` member, which the new portal treats as unknown;
- a development URL launch from a new-build page that the load balancer
  hands to an old replica gets 400 `fields_invalid` (the old route does not
  know the `override` kind) until the roll ends; opening it again works once
  both replicas are new;
- an old replica's worker never samples, and its checks carry no script
  hashes ("Não registrado nesta verificação" in the diff); its console shows
  a `same_reviewer` refusal as its generic one;
- a new replica's worker on a database without 0129 logs
  `[arcade] re-review sampling failed` once and retries hourly; re-checks,
  data events and the prune are unaffected.

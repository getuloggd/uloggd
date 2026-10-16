# Arcade operations

How Arcade is run in production: its secrets, the Cloudflare rules it needs,
the phase 0 browser checks, the background work, re-review sampling, the kill
switch and the takedown runbook, how reviewers and mystery shoppers work, how
the SDK is published, and since phase 2b the publishing controls: what each
setting means, the checklist before a switch goes on, the Public Suffix
List, the network denylist, network lookups and report holds. The design and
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

Phase 2b adds no variable: its switches and values live in
`private.arcade_settings` and change in the console (Arcade, Acesso), and the
Public Suffix List is part of the build.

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
2. since phase 2b, it settles the report holds that are due
   (`select * from private.settle_arcade_report_holds(10)`), every tick. A
   try-lock inside the function makes another replica's call at the same
   moment answer nothing, and games another transaction holds are skipped
   until the next minute, so it never waits and is safe on every replica.
   Its failures are its own, as the draw's (see "Report holds");
3. when `ARCADE_ID_KEYS` is set, it claims data events
   (`private.claim_arcade_data_events(10)`) and posts each to
   `/api/arcade/deliver-event`, which signs and sends it;
4. hourly, it runs `private.prune_arcade()`;
5. since phase 1.5, hourly too, after the prune and only on a tick whose
   claims and prune succeeded, it asks for the weekly re-review draw
   (`select private.sample_arcade_rereviews()`). Every replica asks; the
   database draws once per ISO week (a try-lock and the week's row, in the
   draw's own transaction), and answers null to every other ask. A failure
   waits for the next hour and never holds up steps 1 to 4 (see "Re-review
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
| `[arcade] report holds hid N game(s)`                                    | This replica's settle hid N games for reports (phase 2b). Never names a game; read Publicados, filtered to "Escondidos por denúncias"                         |
| `[arcade] report holds paused; they will be retried`                     | The settle failed (0132 not applied yet, a timeout). Once per run of failures; asked again the next minute. Everything else in the tick is unaffected         |
| `[arcade] network facts unavailable; checks record none`                 | A web worker could not read the network facts cache (phase 2b), so its checks record no facts. At most once a minute; never a host or an address              |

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
`proof_app_missing`. Since phase 2b every check also records its host's
registrable domain and, with `network_lookups` on, the network facts; those
never fail a check, and their errors live in the facts, not in `error` (see
"Network lookups").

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
Since phase 2b, adding or lifting a host denylist entry forgets the keys of
the live games it covers, and releasing a report hold forgets its game's. A
game the worker hides for reports keeps its keys until they expire (the
worker has no Redis client), so for up to 30 s after a hold applies a launch
may still start and a running frame keep beating; then the frame closes with
4010 at its next heartbeat.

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
denylist and, since phase 2b, their registrable domains (`*.` and the
domain), unless another account keeps a game under one (an origin claimed by
a game it has not removed, or a release of such a game approved or live);
that domain is withheld and the other accounts' live games under it are sent
to a covert re-review (source `domain_withheld`; claim and decide them as any
other). A removed game or a bare submission of another account withholds
nothing. While the ban lasts, every queue row under a withheld domain shows
"Rede a conferir", and its network card counts the banned account: a second
account of the same person, or a newcomer on a subdomain, is looked at
rather than trusted. If the domain should go whole, add `*.domain` by hand.
Their site keeps existing; uloggd stops framing it. The `banned` line on each
game's timeline lists `domains_denied` and `domains_withheld`.

Restrictive actions never wait for a passkey: suspend, set a flag, reject,
schedule a re-review, add a denylist entry, and since phase 2b block a
publisher, add a network denylist entry and turn a switch off. Undoing them
does, and so does releasing a report hold.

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

## Publishing controls (phase 2b)

Migrations 0130 to 0132 (`arcade.md` 2.2, 3.1, 3.3, 8.1, 10.4). Everything
here is changed in the console, Arcade, Acesso, by an ADMIN, and every
change writes an `ARCADE_ACCESS_CHANGED` audit line.

### What each setting means

| Setting                              | Default | Range                        | What it does                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | ------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open_publishing`                    | off     | on, off                      | Accounts need no invitation to publish. Refused (`terms_not_ready`) until the terms counsel approved for it are published by the 2i migration; the console shows it locked until then. Off again, an account that is not invited keeps its games, live ones included, and may save and check drafts, but submits and makes live nothing more (`not_allowlisted`), as one whose invitation was withdrawn |
| `open_publisher_app_limit`           | 3       | 1 to 10                      | How many Arcade games that are not removed an account that is not invited may hold. Lowering it never touches games already enabled. Only acts with open publishing on                                                                                                                                                                                                                                  |
| `allow_idn`                          | off     | on, off                      | Releases may name internationalized (`xn--`) hosts that pass the IDN label rules. Off refuses saving, submitting and going live with one; it hides no game already live                                                                                                                                                                                                                                 |
| `network_lookups`                    | off     | on, off                      | Checks ask RDAP about the domain and RIPEstat about the addresses, and keep what they learn. Off: no outbound lookup at all, and no network denial or domain age can refuse anything                                                                                                                                                                                                                    |
| `min_domain_age_days`                | 0       | 0 to 90                      | For accounts that are not invited, submitting, approving and going live refuse a domain registered more recently (`domain_too_new`). 0 is no minimum. Acts only with `network_lookups` on, and only when the age is known                                                                                                                                                                               |
| `report_hold_mode`                   | `off`   | `off`, `child_safety`, `all` | Whether reports can take a game off the air until a person looks: never, on one trusted child safety report, or also on enough weighted reports                                                                                                                                                                                                                                                         |
| `report_hold_threshold`              | 3.0     | 2 to 20, one decimal         | The weighted reports a volume hold needs (from two people at least)                                                                                                                                                                                                                                                                                                                                     |
| `report_hold_window_hours`           | 24      | 1 to 168                     | How far back reports count                                                                                                                                                                                                                                                                                                                                                                              |
| `report_hold_daily_cap`              | 5       | 0 to 50                      | Volume holds over a rolling 24 hours, across all games; past it, holds stop, the game's timeline says so and the cap shows as full (Report holds, "What fills a cap")                                                                                                                                                                                                                                   |
| `report_hold_child_safety_daily_cap` | 5       | 0 to 50                      | The same for child safety holds, counted apart                                                                                                                                                                                                                                                                                                                                                          |

Turning `open_publishing`, `allow_idn` or `network_lookups` off, or
`report_hold_mode` to `off`, works on any ADMIN session, without a passkey,
so a lost passkey never keeps a switch on. Anything else (turning one on,
changing a number, lowering a cap) needs an ADMIN signed in with a passkey;
the console then offers to sign in again. The terms version, the consent
version and `open_publishing_min_terms` are not settings: each changes only
with its text, in a release and a migration.

### Opening checklist

Every switch defaults off, and the 2b build changes nothing players or
developers see until one goes on. Before turning one on, all of its row must
be true. The legal texts are in `docs/legal/arcade-phase-2-drafts.md`; they
move into the site only in the counsel revision (2i).

| Switch                    | Its legal text live                                                                                                                   | Also before                                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allow_idn`               | Developer Terms section 1, the IDN paragraph                                                                                          | the 2b build on both replicas (an older replica's routes refuse every `xn--` host)                                                                                                                                                                                                                                                                  |
| `network_lookups`         | Developer Terms section 3 (the checks) and the Privacy Policy paragraph on lookups; the RIPD, LIA and record of processing cover them | RIPEstat's terms of use and IANA's RDAP bootstrap terms read, and the email to `stat@ripe.net` sent (2026-10-15, ticket STAT-359), by the owner (Network lookups, "Before turning it on"); the endpoints and the fields the code reads were checked against the live documentation on 2026-10-15                                                    |
| `min_domain_age_days` > 0 | as `network_lookups`                                                                                                                  | `network_lookups` on: the age comes from RDAP                                                                                                                                                                                                                                                                                                       |
| `report_hold_mode`        | Developer Terms section 8 (report holds), the Terms of Use line on reports and the Privacy Policy paragraph on report weight          | the 2b build on both replicas (only its worker settles holds); a reviewer reachable to decide holds within a day; `child_safety` before `all`; the threshold and both caps chosen knowing what fills them (at the defaults, five accounts fill the child safety cap, one hold each a day, and two the volume cap: Report holds, "What fills a cap") |
| `open_publishing`         | Developer Terms section 2 with a new version, published by the 2i migration (`open_publishing_min_terms`)                             | the ECA Digital opinion and the other legal gates (`arcade.md` 14); a second named reviewer with a passkey; `report_hold_mode` at least `child_safety`; preferably `network_lookups` on with a domain age, so accounts that are not invited are judged on their domain                                                                              |

Publisher blocks, the whole-domain denial on a ban and the terms
re-acceptance flow have no switch: they work as soon as the 2b build is
deployed, on the general texts (Terms of Use section 4, Developer Terms
section 8). Whether that is enough is question 7 for counsel.

### Public Suffix List

`registrableDomain` reads a copy of the Public Suffix List committed in
`src/server/net/public-suffix-data.ts` (both sections, every rule as
A-labels). Replicas never download it. The first copy is list version
`2026-10-07_07-28-19_UTC`, downloaded 2026-10-15.

Refresh it a few times a year, and whenever a hosting provider a game uses
appears upstream as a public suffix (a provider missing from the copy reads
as one ordinary domain, so a ban could deny all its customers' games, see
"Decided, phase 2b"):

1. On the workstation, `npm run psl:update` (it downloads
   `https://publicsuffix.org/list/public_suffix_list.dat`, refuses a short or
   oversized download or a rule it cannot read, and writes the module only
   when all is well).
2. `node --import tsx --test tests/unit/server/net/registrable-domain.test.mts tests/unit/server/net/public-suffix-data.test.mts`.
3. Commit the module alone, and ship it with the next deploy. The file keeps
   the list's MPL 2.0 notice.

A refresh changes which domain a ban or a whole-domain entry denies from
then on; entries already on the denylist stay as they were written. If a
refresh shows that a denied `*.domain` is really a shared hosting suffix,
an ADMIN lifts that entry in Acesso.

**Spotting one without a refresh.** A ban's entries are in Acesso, "Hosts
recusados", with the reason "Conta do desenvolvedor suspensa", and the
`banned` line on the banned account's games lists them as `domains_denied`.
A `*.domain` entry there is a shared host caught by mistake when its domain
is a service that gives its customers subdomains (its own site says so, or
unrelated accounts had games under it), or when a developer writes that a
game on such a service is refused with "Este domínio não é aceito no
Arcade" (`url_denied` with no `detail`). An ADMIN on a passkey session lifts
it with "Tirar" (the banned account's exact hosts stay listed on their own
entries), then checks whether the provider is in the upstream list yet
(`npm run psl:update`).

### Publisher blocks

Any staff member blocks an account in Acesso, by name, with a reason staff
alone read (the console offers it to ADMINs). From then on the account
cannot enable a game, save, check, submit or make live a release or a store
page, or use the development URL (`publisher_blocked`); it can still
withdraw a submission and remove a game, and its games stay live. To take a
game down as well, suspend it. Lifting a block is an ADMIN's, on a passkey
session. A developer who asks for a review writes to the About page's
contact.

### Network denylist

An autonomous system (its number, without "AS") or a registrar (its name as
the review's "Rede e domínio" card shows it; case does not matter), to
**deny** or to **flag**:

- **deny** refuses submitting, approving and making live a release whose
  host's network or registrar matches (`url_denied` with `detail` `network`).
  Use it for a network or registrar that has carried abuse more than once.
  The review says "Rede recusada".
- **flag** refuses nothing: the review says "Rede marcada", for the
  reviewer to weigh. Start there.

The queue row says "Rede a conferir" for either, and for a host under a
domain a banned account proved (see the ban above): the row cannot tell
them apart, the review's "Rede e domínio" card does.

Any staff member adds an entry or makes a flag a denial; an ADMIN on a
passkey session lifts one or makes a denial a flag (add it again with the
other action). Entries act only on checks that looked the network up, so
nothing happens while `network_lookups` is off, and a game already live is
not hidden by a new entry (see "Decided, phase 2b"): suspend it if it must
go.

### Network lookups

With `network_lookups` on, each check makes at most one RDAP request about
its domain and asks RIPEstat about up to four addresses, each at most 3 s,
and only for facts older than 7 days (a failure is tried again after an
hour). Answers are shared by every replica through the database. The
requests leave each replica for `data.iana.org` (once a day per process),
the registries' RDAP servers and `stat.ripe.net`, with the User-Agent
`uloggd-arcade-check/1` and RIPEstat's `sourceapp=uloggd-arcade`. What is
sent: the domain to RDAP, the server's addresses to RIPEstat, the ASN to its
overview. Never the registrant's name or contacts back.

**Before turning it on**, the owner introduces uloggd to RIPEstat, as its
Data API documentation (`stat.ripe.net/docs/data-api`) asks of regular
users: an email to `stat@ripe.net` with the `sourceapp` identifier
(`uloggd-arcade`) and a contact address. The same documentation asks users
making more than about 1000 requests a day to register, and limits each IP
address to 8 concurrent requests. One check sends at most four requests at
once (one per address, then one per autonomous system found); checks
running at the same moment on one replica are not limited together, so a
burst of them can pass 8 from that replica's address. What RIPEstat refuses
is recorded as an error (`rate_limited` for a 429) and asked again after an
hour; the queries below show how often.

The email was sent on 2026-10-15 and RIPE NCC acknowledged it as ticket
STAT-359. If their answer asks for a registration or a change (another
`sourceapp`, a lower rate), it comes before turning the switch on.

The endpoints the code calls were checked against the live documentation on
2026-10-15: `https://stat.ripe.net/data/network-info/data.json?resource=<ip>`
(its `asns` and `prefix`),
`https://stat.ripe.net/data/as-overview/data.json?resource=AS<n>` (its
`holder`), and IANA's DNS bootstrap file
`https://data.iana.org/rdap/dns.json`. Some of that file's entries give
`http://` servers. The lookup is https only: an entry with no `https://`
server is skipped, and a domain under it records `no_service`, so its age
stays unknown.

**When a provider is down** (IANA, a registry's RDAP, RIPEstat), checks go on
and pass or fail on their own gates. The facts record an error code
(`bootstrap_failed`, `no_service`, `not_found`, `rate_limited`, `timeout`,
`status`, ...), or keep the last answer that did not fail, which the next
check retries. Nothing is logged for a provider failure; the
`network facts unavailable` line means the database's cache could not be
read. A domain whose registry lacks RDAP, or one under a private suffix
(`me.github.io`), keeps recording `no_service` or `not_found` (asked again at
most once an hour): its age stays unknown and `min_domain_age_days` never
refuses it. To see how lookups fare,
from an operations connection:

```sql
SELECT error, count(*) FROM private.arcade_domain_facts
WHERE fetched_at > now() - interval '1 day' GROUP BY 1 ORDER BY 2 DESC;

SELECT error, count(*) FROM private.arcade_address_facts
WHERE fetched_at > now() - interval '1 day' GROUP BY 1 ORDER BY 2 DESC;
```

To stop all lookups at once (a provider asks, or the terms change), turn
`network_lookups` off: no passkey needed, and the next check makes no
request. Facts already kept stay with their checks and are pruned on
schedule.

### Report holds

With `report_hold_mode` on, a game whose reports reach a hold is hidden a few
minutes later by the worker (the "Escondido por denúncias" pill in
Publicados, and the `report holds hid` log line), and the developer gets the
"hidden" notice in the inbox and as a push, not by email. A hold that is
only due shows "Ocultação pendente"; the developer is not told.

Every hold is decided by a person, within the takedown runbook's target for
its reason (child safety within the hour while staff are online, scams the
same day, the rest within two business days):

1. Open the game in Publicados (filter "Escondidos por denúncias") or its
   `ARCADE_APP` case. The sentence under the pill says how many people
   reported it, over how many hours, and the reason most gave.
2. Play it and read the reports, as for any report.
3. **The reports hold up**: suspend the game (Suspender) with the canned
   reason; the hold no longer matters. For `CHILD_SAFETY`, follow the CSAM
   steps of the takedown runbook.
4. **They do not**: "Devolver ao ar" (passkey). With "Descartar todas as
   denúncias abertas do jogo" ticked, every open report of the game is
   dismissed with it, not only those the hold counted, and each dismissal
   weighs against its reporter in later holds. The box starts ticked in the
   game's case, which lists those reports, and empty in Publicados, which
   does not: read them in the case before ticking it there. The game is
   listed again and re-checked within the minute, the developer is told it
   is back, and for 7 days volume reports cannot hold it again (a child
   safety report still can).
5. A due hold that should not apply: "Cancelar ocultação" (passkey) drops it
   before it does.

When a cap stops a hold, the game stays up and its timeline gets
"report_hold_capped". Publicados (a pill at the end of the toolbar's filter row, details in a popover) and Acesso (a
box at the top of "Ocultação por denúncias") also say it, so nobody has to
open a game to learn that auto-hide stopped: for each kind the mode has on,
while its cap is full ("Limite cheio", or "Limite em 0", which only changing
the setting opens) or it left reported games up in the last 24 hours ("Com
vaga" once it has room again), when it has room again, and how many games it
left up and when the latest was. Nothing shows otherwise. Outside the
console the same answer is `SELECT private.arcade_report_hold_caps();`
(`report_holds`: holds used and the cap, whether it is full, when the next
hold fits again, how many games a full cap stopped and when it last did).

**What fills a cap.** A cap counts holds across all games, and nothing
limits how many games one account reports, so a cap is cheap to fill on
purpose. With the defaults:

- **Child safety (cap 5)**: one `CHILD_SAFETY` report holds a game when its
  reporter is at least 7 days old, has a verified email, has no poor record
  (a new account has none) and played the game for 30 active seconds in the
  week before. Each reporter starts at most one child safety hold in 24
  hours (0132), so five such accounts, each playing a game for 30 seconds
  and reporting it, fill the cap: those five games go off the air until
  staff look, and for the rest of the 24 hours a real child safety report
  hides nothing. A record turns poor only after staff dismiss three of its
  reports.
- **Volume (threshold 3.0, cap 5)**: a `SCAM` or `CHILD_SAFETY` report after
  play weighs 1.5 (1 for the play, 1 for a clean record, 1.5 for the
  reason), so two such accounts reach the threshold on a game, and the same
  two fill the cap with five games.

So when a cap is full: open the games it stopped by hand first (the
child safety ones within the hour), then read the reports behind the day's
holds. Many reports from young accounts, each against several games, is a
brigade: dismiss them, which makes their records weigh nothing, and release
the holds. Raise a cap only after that, or the brigade fills the larger one
too. Accounts younger than 7 days or without a verified email weigh
nothing, and the 7 days after staff put a game back protect it from volume
holds.

## Open decisions, phase 2b

Behaviour as built, which the owner has not confirmed. Each is a scope
question, not a bug; changing one is a later migration. The others were
decided on 2026-10-15 (below).

- **A withheld domain stays open.** Only its exact hosts are denied; a new
  subdomain under it is marked "Rede a conferir" in the queue while the ban
  lasts, and nothing marks it once the ban ends. A second account that keeps
  a draft game there withholds the domain as a stranger's would; denying the
  domain whole is then an admin's `*.domain` entry.
- **Open publishing off** takes submitting and going live back to the
  invited accounts (0130's publisher gate), not only enabling: accounts that
  are not invited keep their games and drafts, and so does an account whose
  invitation is withdrawn, which until 0130 could still submit.
- **Report holds as designed**: caps over a rolling 24 hours, not a calendar
  day; a hold on a game hidden for failing checks replaces that reason, and
  releasing it relists the game and re-checks it at once; the 7-day shield
  comes only from a release, not from a restore after a suspension; a child
  safety hold has no shield; "Cancelar ocultação", which drops a due hold,
  is the console's choice. What "Devolver ao ar" dismisses is decided
  (below).

## Decided, phase 2b

The owner decided these on 2026-10-15. Each says what stays as it is (or
what was built) and why; reopening one is a new decision, and changing it a
later migration.

- **Live games stay live.** Turning `allow_idn` off, adding a network
  denial, raising `min_domain_age_days` or blocking a publisher refuses new
  submissions and go-lives, but hides no game already live: re-checks and
  checks do not consult them. Staff suspend a game that must go. Why:
  re-review sampling and staff's actions (Suspender, the kill switch) already
  reach a live game, and hiding on a list change would let one entry take
  many games down with nobody reviewing them.
- **A ban can catch a shared host.** A ban's whole-domain denial (`*.domain`)
  is decided with the vendored Public Suffix List. A shared hosting domain
  missing from it reads as one customer's domain, so a ban can deny every
  later account's games under it until an admin lifts the entry (another
  account with a game there that it has not removed withholds it). Why: an
  ADMIN lifts such an entry from Acesso, and "Public Suffix List" above says
  how to spot one and keep the list fresh.
- **The top-level label** is exempt from the whole-script look-alike rule,
  never from the uloggd rule. Why: Cyrillic top-level domains such as `.рус`
  and `.ком` are words made of Latin look-alikes, so the rule would refuse
  every host under them.
- **No email when a hold hides a game**: the developer gets the inbox notice
  and a push. Releasing a hold mails "back on Arcade", with staff's reason as
  the note. Why: the inbox and the push already tell the developer, and an
  email would say less than the notice.
- **The worker forgets no cache** for a game it hides, so the game may launch
  and beat for up to 30 s more. Why: the Redis keys expire within 30 s, and
  the first heartbeat after that reads the game closed and ends its plays. A
  route the worker posts to, which settles and forgets, would close the gap
  if it ever matters.
- **"Devolver ao ar" dismisses every open report of the game**, not only
  those the hold counted, when "Descartar todas as denúncias abertas do
  jogo" is ticked: the label says so, and the box starts ticked in the
  game's case, which lists the reports, and unticked in Publicados, which
  does not. Why: narrowing it to the counted reports needs the hold to
  record them, which can come later.
- **Domains under a private suffix** (`me.github.io`) record `not_found` (or
  `no_service`) from RDAP, so their age is never known and
  `min_domain_age_days` never refuses them; no ICANN-only registrable domain
  is built for RDAP. Why: the age RDAP could give is the provider's
  (`github.io`), which says nothing about its customer's subdomain.
- **Network lookups fall back to the last good answer**: a failed lookup
  keeps the older answer that did not fail, and the next check retries. Why:
  a denied registrar or network cannot dodge the verdict by making its
  lookup fail.
- **One child safety hold per reporter in 24 hours**, built in 0132. Before
  it, one account could fill the child safety cap alone (Report holds, "What
  fills a cap"). Why: one account should not take several games off the air
  and leave the rest of the day without auto-hide, while a first child
  safety report from a reporter who qualifies still holds the game.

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
- [ ] Run the manual Chrome Local Network Access check on the development
      URL's page after the deploy, and fill in its table (Phase 0 browser
      matrix, "Development URL, to verify after the deploy").
- [ ] Publish `@uloggd/arcade-sdk` 0.2.0 (above), before the deploy that
      carries the docs.
- [ ] Name a second reviewer with a passkey in Acesso, so the
      different-reviewer rule protects something.
- [ ] Decide whether to install Go and a .NET SDK on the workstation, so the
      Go and C# verifier examples can be proven and published. Python is done:
      `cryptography` lives in `~/.cache/uloggd/arcade-examples-venv`, named by
      `ARCADE_EXAMPLES_PYTHON`, and the Python verifier passed (2026-10-14).

## Owner to-dos (phase 2b)

- [x] Apply 0130, 0131 and 0132 in production before the build
      (`npm run db:apply`, when the owner asks). Replica health enforces it
      (below). Applied on 2026-10-15.
- [x] Email `stat@ripe.net` with the `sourceapp` (`uloggd-arcade`) and a
      contact address, before turning `network_lookups` on ("Network
      lookups"). Sent on 2026-10-15; RIPE NCC acknowledged it as ticket
      STAT-359, and their answer is awaited in the owner's mailbox.
- [ ] Read RIPEstat's and IANA's terms of use before turning
      `network_lookups` on. The endpoint names were checked on 2026-10-15.
- [ ] Send `docs/legal/arcade-phase-2-drafts.md` to counsel; each switch
      waits for its text.
- [ ] Decide the decisions still open ("Open decisions, phase 2b"), or
      confirm them. The rest were decided on 2026-10-15 ("Decided, phase
      2b").
- [ ] Refresh the Public Suffix List when needed (`npm run psl:update`, then
      commit); the copy in the build is from 2026-10-15.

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

**Phase 2b (0130 to 0132).** The three migrations first, in order, then the
build, one replica at a time. The build calls what they create, and replica
health checks it: `PRODUCT_SCHEMA` in `src/server/health/health-probes.ts`
names one object of each, so a replica on the 2b build against a database
without them answers `down` (HTTP 503, `checks.databaseSchema: false`). The
deploy then prints `waiting: down: the database lacks a migration this build
needs (db:apply)` and goes on by itself if the migrations are applied within
its 15 minutes; otherwise it stops with the other replicas untouched, and
the first one stays on the new build, failing what calls the missing
functions until they exist (`docs/operations/local-ci-and-deploy.md`). While
the build rolls:

- a replica still on the previous build reports no `databaseSchema` key,
  which the deploy reads as no verdict; its worker never settles holds (none
  is scheduled while `report_hold_mode` is off), its checks store no
  registrable domain, and a ban it handles denies exact hosts only;
- its console sends only the old settings keys and does not know the new
  actions, so change the 2b settings, blocks and network entries once the
  roll has finished;
- its routes refuse every `xn--` host before the database, which changes
  nothing while `allow_idn` is off;
- nothing a player sees changes, since every switch is off.

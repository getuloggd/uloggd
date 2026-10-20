# Uloggd Arcade

Status: phase 1 design, revision 4 (developer-hosted games), built from commit `d095a46a` (latest migration then `0124_moderation_cases.sql`) and live since 2026-10-14 (`bb15233c`, migrations 0125 to 0128). Phase 1.5 is built on `18361abc` with migration 0129 (section 13). Phase 2b, hardening and publishing controls, is built on the `work/arcade-2b` branch with migrations 0130 to 0132; every switch it adds defaults off (0.2, 13). The contracts between the database, the routes, the platform modules, the SDK and the interface are in [`arcade-contract.md`](arcade-contract.md). The product is called "Arcade" in pt-BR, en and es.

## 0. Decisions and scope

### 0.1 Owner decisions (binding)

1. **One domain.** Everything uloggd serves stays on `uloggd.com`: `/[lang]/arcade`, the player pages and the API. There is no content domain.
2. **Developer-hosted, like Discord.** uloggd never hosts, proxies or serves game files. The developer hosts the game on their own HTTPS origin and registers its URL; uloggd frames that URL. What follows from it:
   - the game runs on the developer's origin, a different registrable domain, so it is cross-origin and cross-site to uloggd.com;
   - that is safe for uloggd's cookies only while uloggd never serves or proxies game code under uloggd.com or any subdomain, and never accepts a developer URL there;
   - the site behind the URL can change after review, its networking is unrestricted, and its server sees players' IP addresses.
3. **"Oficial" is phase 2**: the IGDB association verified by moderators, the badge, and "Jogar no Arcade" on the catalogue game page, as Spawnd has.
4. **Publishers**: an invite-only allowlist during the preview; later, accounts with two-factor, a verified email, at least 30 days of age and the accepted terms. Every listing change and every URL change is reviewed. Since phase 2b the later mode exists behind the `open_publishing` switch (0130), off; the database refuses to turn it on (`terms_not_ready`) until the terms counsel approved for open publishing are published, which only the counsel revision's migration records (`open_publishing_min_terms`, sub-phase 2i). Until then publishing stays invite-only, whatever the console says.
5. **Carried over from revision 2**:
   - sign-in is required to play;
   - minimal player data: a per-app pairwise id and an editable nickname; handle and avatar only under the optional `profile` scope (phase 2);
   - no monetization in v1;
   - ClassInd self-rating L to 16 in the beta, enforced at launch;
   - named reviewers with a minimum play time;
   - staff passkeys;
   - Arcade apps count toward the 10 developer apps;
   - `@uloggd/arcade-sdk` under MIT in `packages/arcade-sdk`, published only by the owner with npm org 2FA, never by an agent.

### 0.2 Decisions this design takes (the owner can overrule each)

- **Passkeys gate review from the first external release.** Reviewers are the only audience of unreviewed sites, so the definer functions refuse review claims and every decision that makes content playable from a session that did not sign in with a passkey (10.2).
- **Arcade player age floor**: a database setting, default 16 during the preview, until counsel answers on the ECA Digital (5.7). The owner can lower it to 12, the site minimum.
- **Publishers must be 18 or older**, for contract capacity (5.6).
- **Session only.** Every Arcade route that reads or changes a developer's or a player's Arcade state refuses API keys in phase 1.
- **Phase 1.5** took the owner URL override and tunnels, the Python, Go and C# verification examples, the CJS and IIFE builds, weighted random re-reviews and the origin-diff view, so phase 1 fitted about five weeks. Phase 1.5 is built in one release with migration 0129:
  - the development URL (owner override), its own player document and portal page (7);
  - weekly re-review sampling with a quarterly floor, and the rule that the approver of a live release does not re-review it (10.2, 10.3);
  - "O que mudou", the check diff in the console, with per-script hashes recorded by the checker (3.3, 10.1);
  - SDK 0.2.0 with CommonJS and the script-tag IIFE (6.1);
  - Python, Go and C# verifier examples with a conformance harness (6.4): Python proven and published, Go and C# waiting for their toolchains (13);
  - the developer surfaces: the footer links, the `/developers` landing presenting Arcade beside the API, corrected Arcade docs with stable anchors, and a portal that shows each app's Arcade status and next step (2.2, 11).
- **Phase 2b ships its controls off** (0130 to 0132). The switches in `private.arcade_settings` default to their safe values: `open_publishing`, `allow_idn` and `network_lookups` false, `report_hold_mode` `off`, `min_domain_age_days` 0. So the 2b build changes nothing a player or a developer sees until an ADMIN turns something on, and each switch also waits for its legal text (`docs/legal/arcade-phase-2-drafts.md`) and its owner to-dos (`docs/operations/arcade.md`). The other values have defaults to start from: 3 games for an account that is not invited, a hold threshold of 3.0 weighted reports over 24 hours, and 5 holds of each kind a day.
- **Turning a switch off never waits for a passkey.** A settings change that only moves switches to their safe values (`private.arcade_settings_restrictive`, `ARCADE_SETTINGS_SAFE` in `contracts.ts`) needs an ADMIN but no passkey session, so a lost passkey never keeps one on. Anything else (turning one on, changing a number, lowering a cap) needs an ADMIN on a passkey session, as every settings change did before.
- **Live in phase 2b without a switch**: publisher blocks (2.2), the whole-domain denial on a site ban (8.1), the terms re-acceptance flow (2.2), which changes nothing until the terms version moves, the registrable domain on every check (3.3), and the ceiling on the development URL's host lookups (8.2).

### 0.3 What is guaranteed, and what is not

Guaranteed by the browser or the database:

- Game code never runs with a uloggd origin or on a uloggd site, and no uloggd credential enters the frame. The only uloggd-issued secret a game ever sees is a five-minute identity token bound to its own app.
- The game frame can only hold the approved origin. Each player document carries a `frame-src` naming exactly that origin, and the frame stays covered until that origin completes a handshake. One document is the exception, and only for one person: the development URL's player document (7) pins an origin nobody proved or reviewed, the owner's own, for the owner alone and for at most 24 hours.
- Launches, identity tokens and new player documents are refused within seconds of a suspension or kill. Running frames close within 60 s, unless the game blocks the main thread (4.5).

Not guaranteed, and said so to players, developers and staff:

- That a reviewed site behaves the same tomorrow. Review certifies a moment; daily re-checks, re-reviews, reports and the kill switch are the controls.
- Players' IP privacy toward the developer and the third parties the game loads.
- That the game cannot recognise the browser across sites: Chrome still sends unpartitioned third-party cookies.
- What frames nested inside the game show: they follow the developer's own CSP, not uloggd's.

### 0.4 Facts checked in the repository

- **`next.config.ts`**: one static CSP on `/:lang(pt-BR|en|es)/:path*`, with no `frame-src` and no `default-src`; `/api/*` has no `frame-ancestors`. Next applies `next.config` headers before the proxy runs.
- **`src/proxy.ts`**:
  - It runs on Node. Its matcher is `/((?!api|_next|favicon.ico|.*\..*).*)` plus `/api/:path*`, so a page path containing a dot never reaches it.
  - It returns early before its auth checks: in E2E without a session cookie, and on signout. Its API reads fail open through `checked()`.
- **API plumbing**:
  - `apiReader` and `sendApi` always prefix `/api/v1`; `reachApi` takes any path.
  - `apiRoute` skips the scope check when a route sets no scope. `sessionOnly: true` refuses keys, and the existing app routes use it.
  - `identifyRequest` tries a bearer key first, then `sameOrigin()` plus the session.
- **`developer_apps` (0114)**:
  - The owner has direct `UPDATE (name, description, icon_url)` and `DELETE`, exposed by `PATCH` and `DELETE /api/v1/account/apps/{id}`.
  - `developer_apps.profile_id` cascades from `profiles`, so account deletion deletes developer apps.
- **Notifications**:
  - `notifications.actor_id` is NOT NULL, with `recipient_id <> actor_id`. Moderation notices use the moderator as the actor.
  - `GET /api/v1/notifications` returns the actor's username, display name and avatar for every kind.
  - `push-delivery.ts` uses the actor's avatar as the push icon for every kind. Moderators are therefore identifiable to the people they act on today; 9.4 fixes it.
- **Moderation and reports**:
  - `moderation_actions.moderator_id` is NOT NULL, so system events cannot be logged there.
  - `reports.content_type` is `varchar(40)` without a CHECK. The reports route requires a `username` and inserts as the reporter. One-open-report unique indexes exist per kind.
- **Better Auth**:
  - Passkey sign-in ends at `/passkey/verify-authentication`.
  - Sessions record `mfaVerified` but not how they signed in.
  - `mfaChallengeRequired` asks a two-factor account for a code even after a passkey sign-in.
- **The site's service worker**: `public/sw.js` passes navigation responses through with their headers intact, and never sees the game frame's requests, which are another origin's.
- **Layouts and route groups**:
  - The root `[lang]/layout.tsx` renders `CookieConsent`, `SiteContextMenu`, `InstallPrompt`, `ServiceWorkerManager`, `StaffProvider` and the gallery upload tray (`GalleryUploadTray`, shown only while uploads are queued) on every page. `(editor)/layout.tsx` reserves `--bottom-notice`.
  - Route groups already share URL prefixes (`(platform)/developers` beside `developers/(portal)`), so `(player)` pages can sit beside `(platform)` ones.
- **Media**:
  - `OWN_MEDIA_PREFIX` is `avatars|banners|screenshots|journal|layout`, and `removeImage` silently skips other prefixes.
  - Developer app icons use the `avatars` kind (0114).
- **Dependencies**: there is no Public Suffix List library. `jose` is only transitive. `node:crypto` signs ES256 with `dsaEncoding: "ieee-p1363"`. Since phase 2b a vendored copy of the Public Suffix List answers registrable domains, still without a library: `src/server/net/public-suffix-data.ts`, generated by `npm run psl:update` (`scripts/maintenance/update-public-suffix-list.mjs`) from `https://publicsuffix.org/list/public_suffix_list.dat`, both the ICANN and the PRIVATE sections, every rule as A-labels, and committed. The first copy is list version `2026-10-07_07-28-19_UTC`, downloaded 2026-10-15, 10336 rules; the file carries the list's MPL 2.0 notice, which covers that file only. `registrableDomain` in `src/server/net/registrable-domain.ts` reads it. Replicas never download the list, so every replica answers alike; a suffix added upstream reads as an ordinary domain until the next refresh, which is a commit.
- **Precedents to copy**:
  - the `push-worker.js` and `/api/push/dispatch` pair: a lease token, `timingSafeEqual` on the secret, a 512-byte body cap;
  - `WITHHELD_CREDENTIALS` in the test guard;
  - `required: false` in `production-env.mjs`;
  - `check-production-env.mjs`, which refuses `ULOGGD_E2E`.
- **Legal documents**: `legalLocales` is pt-BR and en, and `LegalDocument` is a closed union of four. ClassInd minimum ages live in `age-ratings.ts`. `APP_LIMIT = 10`.
- **Cloudflare** challenges scripted requests to uloggd.com (the `deploy-production` skill).
- **Discord**: its URL override frames a developer URL directly, for testing. In production Discord proxies traffic, which hides players' IPs; Arcade cannot do that.

## 1. The model

The frame holds a live third-party site. Three properties carry the design.

1. **Cross-site isolation.**
   - The game's origin is never uloggd.com, a subdomain, or a host whose name imitates uloggd (3.1).
   - uloggd cookies are `SameSite=Lax` and never sent to it. uloggd storage, `sameOrigin()` and Better Auth `trustedOrigins` are out of its reach.
   - `allow-same-origin` only keeps the game's own origin. That is what gives the game storage, and gives the host an origin to verify.
2. **Browser-enforced pinning.**
   - Each player document is built for one origin: its CSP `frame-src` names exactly that origin, so the browser refuses any navigation or redirect of the frame anywhere else.
   - The page reveals the frame only after a handshake from that origin.
   - `frame-src` never includes `'self'`, so the frame can never hold a uloggd page.
3. **Detection and revocation instead of immutability.** The bytes are not frozen. Review, proof of control of the origin, daily re-checks, re-reviews, player reports and a 60-second kill switch take their place.

The limits of these properties, which the developer docs and runbooks state:

- Pinning covers the frame's own navigations, not frames nested inside the game.
- A page that never finishes loading never fires a second `load`. Only the liveness cover, after 2 s of silence, bounds that case.
- A service worker the game installs in uloggd's storage partition can serve different content to returning players with no server change, and re-checks cannot see it.
- Some browsers lack full site isolation: Safari, Firefox for Android and Chrome for Android. There a cross-site frame can share the host's main thread, so a busy loop freezes the host's timers and buttons until it yields.

## 2. Product

### 2.1 Players

- **Sidebar**: an "Arcade" item (`Gamepad2`, `requiresAuth: false`) after Search. `arcade` joins `publicSegments` in `src/proxy.ts`.
- **`/[lang]/arcade`**: a grid of listed games, newest approval first, with name search and a `loading.tsx` skeleton.
- **`/[lang]/arcade/[slug]`**: the store page. It is rendered only from the approved listing snapshot, never from `developer_apps`.
  - **The game**: icon, cover, screenshots, name, tagline, description (plain text with line breaks), tags, ClassInd rating, orientation and platforms.
  - **Who is responsible**:
    - the controller's name and country, and the privacy contact;
    - the privacy policy, terms and support links: https only, host shown in ASCII, `rel="noopener noreferrer nofollow ugc"`;
    - "Hospedado por {host}";
    - "Ao jogar, seu navegador se conecta ao servidor do desenvolvedor, que recebe seu endereço IP."
  - **"O que este jogo pode pedir"**: scopes and capabilities in plain words, and the last review date.
  - **Denunciar**: the report dialog when signed in. Signed-out visitors get the contact address.
- **Jogar**: a plain anchor, built by `arcadePlayHref`, to `/[lang]/arcade/[slug]/play`. Signed-out visitors see "Entrar para jogar".
- **Settings, Arcade section**: each game with its scopes and its nickname, which is editable.
  - **Revogar** keeps the player's id for that game.
  - **Esquecer este jogo** gives a new id next time. Its copy: "Na próxima vez, o jogo receberá um novo identificador. O jogo ainda pode reconhecer este navegador pelos dados que ele mesmo guardou."

### 2.2 Developers

The portal section is `/[lang]/developers/applications/[id]/arcade/*`. `/developers/applications/*/arcade` joins `mfaProtected` in `src/proxy.ts`.

- **Eligibility**, all checked in the database by `enable_arcade_app`:
  - the account is on the preview allowlist (`private.arcade_publishers`);
  - two-factor is on (`two_factor_enabled OR legacy_mfa_reenrollment`) and the session is MFA-verified (`private.current_mfa_verified()`);
  - the email is verified, and the account is at least 30 days old;
  - the person is 18 or older by `profiles.birth_date`;
  - the current Arcade developer terms are accepted; the version and the text hash are stored;
  - no site ban (`profile_moderation_state`);
  - since 0130, no publisher block (`private.arcade_publisher_blocks`, `publisher_blocked`);
  - since 0130, with `open_publishing` on, the allowlist is no longer required, and an account that is not on it holds at most `open_publisher_app_limit` Arcade games that are not removed (`arcade_app_limit`, default 3, 1 to 10). The count is read under the lock of the caller's profile, so two requests cannot both take the last place; lowering the limit never touches games already enabled. Invited accounts keep only `APP_LIMIT`. Turning the switch off again, the emergency move that needs no passkey, takes submitting a listing or a release and making one live back to the invited accounts (`not_allowlisted` from the publisher gate): an account that is not invited keeps its games, live ones included, and may still save and check drafts. An account whose invitation is withdrawn is in the same place.

  Enabling reserves the slug. An Arcade app is a developer app, so it already counts toward `APP_LIMIT = 10`.

- **Publisher blocks** (0130, live without a switch). Any staff member can block an account from publishing, invited or not, with a reason; lifting a block is an ADMIN's, on a passkey session. A blocked account keeps its games and can still withdraw a submission and remove a game, but enables, edits, checks, submits, makes live and sets a development URL nothing: every owner write that builds towards publishing starts with the publisher gate (`private.arcade_publisher_gate`). A block alone hides nothing already live (decided 2026-10-15; `docs/operations/arcade.md`, "Decided, phase 2b"). The portal shows the block's notice at the top of the overview and disables enabling; the reason is a staff note, never shown, and the export says only since when.
- **Terms re-acceptance** (0130). When the terms version moves (only with a new text, its build constant and a migration, 2i), an account whose newest accepted version is older keeps editing drafts, checking URLs, using the development URL, withdrawing and removing, but submitting a listing or a release and making one live answer `terms_required` until it accepts again. The portal's overview shows a banner and a dialog that sends `POST /api/v1/account/arcade/terms`, and a submission or go-live refused with `terms_required` on the releases or store page offers the same dialog under the refusal (`ArcadeTermsAgain`, beside it as the sign-in step stands beside its refusals) with the build's version (`ARCADE_DEVELOPER_TERMS_VERSION`, now in `src/features/legal/legal-versions.ts`, re-exported by `legal-content.ts` so client pages name it without the legal text); the route hashes the text itself. It and enabling Arcade refuse a version other than the build's before the database, so while the 2i deploy rolls (the migration moves the database's version first), a replica still on the previous build never records its old text under the new version. When the dialog's version is no longer the current one it says to reload instead of the generic refusal. Games already live stay live.
- **Open publishing in the portal** (0130, behind the switch). While it is on, the overview shows "Jogos no Arcade: {used} de {limit}" for an account that is not invited, and hides the invite-only guide link. Until 2i nothing of this shows.
- **A report hold** (0132) reads on the overview as "O jogo saiu do ar enquanto a moderação analisa denúncias. Toda ocultação automática é revisada por uma pessoa.", and in the portal's home row as "Fora do ar enquanto a moderação analisa denúncias." (`arcadeNextStep`'s `hidden_reports`, a state with no next-step card). A hold that is only due is never shown.

- **Página da loja**: one draft revision at a time, submitted for review. Players keep seeing the approved snapshot until a moderator approves the next one. Only a rating increase takes effect at submission. The fields are in 9.2.
- **Lançamentos (releases)** are what a moderator reviews.
  - Each holds the entry URL, capabilities, scopes, orientation, platforms, the declared third parties with their purpose, the data events URL (required with `identify`, 5.5) and notes.
  - Actions: Verificar URL, Testar, Enviar para revisão, Retirar, Tornar ao vivo, and rollback to the previous live release (3.4).
- **Remover do Arcade**:
  - the app becomes `removed`;
  - the evidence stays for 180 days;
  - nobody else ever reuses the slug or the origin.

  Deleting the developer app from the portal is refused while it has an Arcade app that is not removed: "Remova do Arcade primeiro".

- **Sensitive actions** are submitting a release, making one live, rolling back, submitting the listing and removing the app. Each needs an MFA-verified session that signed in recently (`signedInRecently`), is refused to keys, and emails the developer through Resend.
- **Dados dos jogadores**: pending and failing deliveries to the data events URL, and since 0129 the events held while no release names an events URL (5.5).
- **URL de desenvolvimento** (phase 1.5): the fifth Arcade page of the portal, `/[lang]/developers/applications/[id]/arcade/override`, where the owner saves, renews and clears the development URL and opens it on uloggd (7).
- **Every Arcade page links its guide** ("Guia"), through `arcadeGuideHref` in `src/features/docs/docs-links.ts`, and a failed gate of a check links how to fix it.
- **The apps list knows Arcade** (phase 1.5). `GET /api/v1/account/apps` and `/{id}` carry an additive `arcade` member, `ArcadeOwnerSummary` from `public.arcade_owner_summary`, which never raises. The portal's home lists "Seus jogos no Arcade" and the apps grid badges each game, both with the next step from one pure function (`arcadeNextStep` in `src/features/arcade/components/portal/next-step.ts`). The delete dialog reads the same member, read again when the dialog opens: while the game is not removed it says so before any attempt ("Remova o jogo do Arcade primeiro e depois exclua o aplicativo"), keeps "Excluir para sempre" disabled and links the Arcade page's removal section (`#arcade-remove`). Any other refusal of the delete is named by its cause, with the answer's code.

**The public pages** (phase 1.5):

- The `/developers` landing presents Arcade beside the API: a two-card chooser, the API sections, then an Arcade section, a tile for each Arcade docs page and three facts. Its claims mirror `content/docs/arcade`: publishing is invite-only during the preview, players are 16 or older, games self-rate ClassInd L to 16, and the development URL tests a game before review. The 16+ figure is coupled to `private.arcade_settings.min_player_age`: lowering the floor means changing the landing, the docs and the terms in the same release.
- The footer links Arcade (Produto, `/[lang]/arcade`), the Arcade docs (Recursos, beside "Documentação da API") and the Arcade Developer Terms (Políticas, `/[lang]/legal/arcade-developer-terms`). The terms are linked while still a draft and stay out of the sitemap until counsel approves them.

### 2.3 Golden path

1. **Start from the template** in `packages/arcade-sdk/template`: Vite, the SDK, `public/.well-known/uloggd-arcade.json`, and a small Node server that verifies identity tokens and receives data events.
2. **`npm run dev`** runs on the mock SDK, offline.
3. **Deploy** to any HTTPS host:
   - one origin per game, which in practice means a subdomain;
   - with `frame-ancestors https://uloggd.com` plus the developer's own origin.
4. **In the portal**: create a release with the URL, Verificar URL, Testar, and Enviar para revisão. After approval, Tornar ao vivo.

## 3. URLs and releases

### 3.1 URL rules

`src/features/arcade/url-rules.ts` holds the static rules, with no dependencies and no I/O. It runs:

- in the routes;
- again at every launch, so tightened rules reach live apps;
- in the check;
- in the phase 2 CLI.

The denylist lives in the database, and the definer functions check it.

| Rule                | Release entry URL                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parse               | WHATWG `URL`; at most 512 characters; no whitespace, control characters, backslashes or `%00`. Refused when parsing changes the host or the path (percent-decoding, case, IDNA mapping), so `https://uloggd.com%2Eevil.com` is refused. The canonical `href` is stored                                                                                                                                                                                                          |
| Scheme              | `https:` only                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Credentials         | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Host grammar        | Lowercase LDH labels only, each `^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`. At least two labels, at most 253 characters, no trailing dot. This alone refuses `*`, `;`, `,`, quotes, braces, `_`, and every other character a WHATWG host may carry that would change a CSP source                                                                                                                                                                                                 |
| IP literals         | refused in every form; numeric IPv4 forms (`0x7f.1`, `2130706433`) are canonicalised by the parser first                                                                                                                                                                                                                                                                                                                                                                        |
| Special names       | `localhost`, `*.localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`, `.test`, `.example`, `.invalid` and `.onion` are refused                                                                                                                                                                                                                                                                                                                                               |
| uloggd              | Refused: `uloggd.com`, `*.uloggd.com`, `blob.squarecloud.dev`, `*.squareweb.app`, and any host whose skeleton contains `uloggd`. The skeleton applies NFKC and case folding, removes hyphens, then maps `0` to `o`; `1`, `i` and `\|` to `l`; and `9` and `q` to `g`                                                                                                                                                                                                            |
| IDN                 | Phase 1 refused any `xn--` label. Since 0130 an `xn--` label must pass the IDN label rules below (`url_denied` with `detail` `idn_invalid`, `idn_script` or `idn_confusable`), and a release may name one only while `allow_idn` is on (`url_denied`, `detail` `idn`, from the database). Always shown in ASCII                                                                                                                                                                 |
| Port                | 443 only                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Path                | normalised; at most 256 characters; no `..`, `//`, `%2e`, `%2f` or `%5c`                                                                                                                                                                                                                                                                                                                                                                                                        |
| Query, fragment     | none: uloggd owns the query                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Denylist (database) | `private.arcade_host_denylist`, holding exact hosts and `*.suffix` entries. It is seeded with URL shorteners and with hosts where unrelated games share an origin: `html-classic.itch.zone`, `*.hwcdn.net`, `raw.githubusercontent.com`, `cdn.jsdelivr.net`, `unpkg.com`, `codepen.io`, `storage.googleapis.com` and `s3.amazonaws.com`. Since 0131 staff may deny a host's whole registrable domain (`*.` and the domain), and a site ban denies the developer's domains (8.1) |

- **The data events URL** follows the same rules, except that its path and origin need not match the entry's.
- **A database CHECK on `arcade_releases.entry_origin`** repeats the grammar: an `https://` LDH host with no `uloggd` substring and no port.
  - The only `http://` form the CHECK admits is a loopback host with a port (the E2E fixture origins).
  - The TypeScript rules refuse loopback outside E2E: `ARCADE_E2E_ORIGINS` is honoured only when `ULOGGD_E2E=1`, which `check-production-env.mjs` refuses in production.
- **Why port 443 only**:
  - no hosting provider needs another port;
  - a non-default port often fronts a different service than the reviewed site;
  - networks often block non-default ports;
  - the origin in the player bar would look wrong.
- **Why one origin per release**:
  - `frame-src` holds exactly the entry origin.
  - The game's assets and APIs are governed by the game's own CSP, so they need no list.
  - Extra navigation origins would be useless, because any navigation unmounts the frame (4.4).

**Internationalized names** (phase 2b, 0130). Three layers hold an `xn--` label, each only as wide as it must be:

- **The label rules**, `idnLabelVerdict` in `src/shared/security/idn.ts`, run by `parseArcadeUrl` in the routes, at every launch and in the check, and by the CSP builder before it pins an origin. Every rule is about the label as a reader sees it:
  - it decodes (RFC 3492) and survives the WHATWG round trip: the A-label the browser would write for what it decodes to is the one given (no uppercase, nothing IDNA maps, NFC);
  - the decoded label holds only letters, combining marks, decimal digits and inner hyphens: no emoji, symbols, punctuation or invisible characters; no hyphen first, last, or in the third and fourth places; no leading or repeated mark (`idn_invalid`);
  - its digits come from one decimal system, its scripts are UAX #31 recommended ones, and it uses one script, or one of the UTS #39 Highly Restrictive mixes with Han (Latin with Han and kana, Han with Bopomofo, Han with Hangul), with Script_Extensions (`idn_script`);
  - it is not written wholly in another script out of letters that pass for Latin (`аррӏе`), except as the top-level label, which its registry chose (`.рус`, `.ком`); and it does not read as uloggd once folded (`idn_confusable`). The fold is uloggd's (`foldConfusables`, which mirrors `private.arcade_fold`).

  Since 0130 the look-alike skeleton (`uloggdSkeleton`) also reads the decoded labels, so a host that spells uloggd only once decoded is refused, and the page signal finds Cyrillic, Greek and Armenian look-alikes of the name; the signal folds the page in slices so the work stays linear. A decision on the top-level exemption is the owner's to confirm (14).

- **The database's CHECK**, `private.arcade_host_valid`, only widens: an `xn--` label that decodes to plain text not reading as uloggd. It never narrows, so every stored row stays valid; the route's rules are the stricter ones. PostgreSQL's `lower()` in `private.arcade_fold` follows the database's ctype outside ASCII (the local test database is `C`), so 0127's "independent of the collation" holds for the skeleton and `names_uloggd`, but not for the fold of non-ASCII capitals outside its table; `tests/db/arcade-idn` compares the fold only where case does not depend on it.
- **The switch**, `allow_idn` (off): while it is off, saving, submitting and making live a release that names an `xn--` host (entry, data events URL or a third party) is `url_denied` with DETAIL `idn` and the input in HINT. A release saved while it was on goes further only while it still is. Checks and approvals do not read the switch, and turning it off hides no game already live (decided 2026-10-15; `docs/operations/arcade.md`, "Decided, phase 2b").

A development URL never takes an internationalized host, on loopback or not: `parseOverrideUrl` refuses it (`url_invalid`), `set_arcade_dev_override` refuses it (`url_denied`, DETAIL `idn`), and `pinnableOverrideOrigin` never pins one.

Hosts are shown in ASCII everywhere a player or a developer looks: the bar, the store page, the notice, the portal. Only the staff review's "Rede e domínio" card shows the decoded form, as escaped code points (`\u{430}`) beside the ASCII host, and never decodes in the browser (`ArcadeReviewNetwork.host_unicode`); `tests/unit/features/arcade/ascii-display.test.mts` allows no other Arcade component to import a decoder. The API accepts printable ASCII only, so a client sends the A-labels. The portal converts what the developer types (the entry URL, the data events URL, a third party's origin) into the form the WHATWG parser writes (`xn--` labels, a percent-encoded path, a third party as its origin) before sending, and shows "Será salvo como {url}" under the input; text with control characters, or that does not parse, is sent as typed and refused.

**The development URL** (phase 1.5, 7) has rules of its own: `parseOverrideUrl` in `url-rules.ts`, run by the save route and again at every launch; `private.arcade_override_origin_valid`, a CHECK on the table and in the definers; and `pinnableOverrideOrigin` in the CSP builder, run by the proxy and the bridge. They differ from a release's only where the table says:

| Rule                | Development URL                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parse, path, query  | as a release's: at most 512 characters, no credentials, query, fragment, backslash or `%00`, a parse that changes nothing, a clean path                                                                                                                                                                                                                                                         |
| Loopback            | `http` or `https` on `localhost`, a name under `.localhost`, or `127.0.0.1` written exactly so, on any port. Never looked up, never fetched                                                                                                                                                                                                                                                     |
| Public hosts        | `https` only, on any port, LDH host grammar as a release's. At save time the route resolves the name and refuses one that resolves to a private, reserved or IPv4-embedding address (`url_denied`); the URL itself is never fetched                                                                                                                                                             |
| Refused             | `[::1]` and every other IP literal; `http` on a public host; uloggd, its look-alikes and the Square hosts; any hostname the request reached uloggd on, on any port (cookies are not isolated by port)                                                                                                                                                                                           |
| Denylist (database) | every entry except the six ephemeral tunnels 0127 seeded (`*.trycloudflare.com`, `*.ngrok.io`, `*.ngrok.app`, `*.ngrok-free.app`, `*.loca.lt`, `*.serveo.net`) as it seeded them (no `added_by`, reason `ephemeral tunnel`), which stay refused for releases. A condition in `private.arcade_override_host_denied`, not a column: an entry staff add, or a seed lifted and added again, applies |
| Origins             | never claimed; an origin another account's game holds is `origin_in_use`                                                                                                                                                                                                                                                                                                                        |
| E2E                 | `ARCADE_E2E_ORIGINS` plays no part; under E2E the site itself is `http://localhost:3100`, so `http://localhost:<port>` is `url_denied` and the fixture uses `http://arcade-dev.localhost:3203`                                                                                                                                                                                                  |

### 3.2 One app per origin

Two apps on one origin would share localStorage, IndexedDB, cookies and service workers inside uloggd's storage partition. One could read the other's tokens and pairwise ids, and approving one would re-admit whatever the other was suspended for. So each origin belongs to one app.

- **Claims**: `private.arcade_origins (origin PRIMARY KEY, app_id, profile_id)`. An app claims an origin the first time a check of one of its releases passes the proof of control, so nobody can squat an origin they do not control. Releases of the same app share their origin freely.
- **Refusals**: a release whose origin another app holds is refused with `origin_in_use`.
- **Hand-over**: the holder may give the origin to another app of the same owner, but only while it has no submitted, approved or live release on it.
- **Removed apps**: their origins stay reserved to their owner, and to nobody once the owner's account is deleted.
- **The docs** require one subdomain per game. The proof file's array exists only for the hand-over between apps of one developer.
- **A development URL never claims an origin** (7). It may use an origin another game of the same owner holds, never one another account's game holds (`origin_in_use`).

### 3.3 The server-side check

The check runs from the replicas on Verificar URL, before submission, before approval, before make-live, daily, and after a report.

**The fetcher** is `src/server/net/public-fetch.ts`: `node:https` with a custom `lookup`, and no new dependency.

- **Address rules**: it refuses when any resolved address is in one of these:
  - loopback, private, link-local, CGNAT, multicast, reserved or unspecified;
  - ULA or `fe80::/10`;
  - an IPv4-mapped form of any of those;
  - an IPv6 form that embeds IPv4: NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), 6to4 (`2002::/16`) or Teredo (`2001::/32`).

  The lookup handles `all: true`, which Node's `autoSelectFamily` uses.

- **DNS rebinding**: it connects to the address it checked, with SNI and `Host` set to the name.
- **Request limits**:
  - GET, or POST for data events, on port 443;
  - no cookies, and no redirects followed;
  - a 5 s timeout and 512 KiB per response;
  - a fixed `uloggd-arcade-check/1` User-Agent.
- **Tests**: `ARCADE_E2E_ORIGINS` exempts exactly those origins from the scheme, host, port and address rules, only when `ULOGGD_E2E=1`.

**What is recorded** in `arcade_url_checks`, one row per check, kept 180 days (since 0129 the approved check of a live or previous live release is kept longer, 5.6):

1. **Proof of control.** `https://{origin}/.well-known/uloggd-arcade.json` must be at most 4 KiB and parse to `{"apps": [...]}` containing the app id. Only whoever controls the origin root can publish that file, which also excludes hosts where tenants share an origin.
2. **No redirect.** The entry answers 200 with `text/html`. A 3xx is refused, and its `Location` recorded.
3. **Framing allowed.** No `X-Frame-Options`, and any `frame-ancestors` admits the site origin: `https://uloggd.com`, or the test origin in E2E.
4. **Network fingerprint**: the resolved addresses, the CNAME chain, the TLS leaf issuer and SPKI sha256, and HSTS.
5. **Signals for reviewers, never verdicts.** They are extracted with linear-time scanning (no backtracking regex over 512 KiB) from the entry document and from up to 8 same-origin scripts (1 MiB each, 4 MiB in all):
   - the entry document's sha256, and the `sdk_version` the page declares when visible;
   - since phase 1.5, `script_hashes`: each same-origin script the checker attempted, at most 8, sorted by URL, with its URL (at most 300 characters), HTTP status (null when the fetch failed), byte count, the sha256 of the bytes read (only for a 200) and whether the read stopped at the allowance, in which case the hash covers only the start. A script's allowance is what the scripts before it in the page left (1 MiB each, 4 MiB in all), never what answered first, so an unchanged site gives the same list on every check; one the 4 MiB left nothing for is listed but never requested, with no status or hash and `truncated` set. In the diff a script without a hash or with a cut read, on either side, reads "Não lido nesta verificação", never unchanged or changed. A check made before phase 1.5 has no `script_hashes` and reads "Não registrado nesta verificação" in the diff;
   - the origins in `script`, `iframe`, `form action`, `preconnect`/`dns-prefetch` and meta refresh;
   - password and payment-looking fields;
   - "ClickFix" strings: `Win+R`, `powershell`, `mshta`, `cmd /c`, and `Ctrl+V` near "Enter";
   - known tracker and ad origins from a small bundled list, beside the declared third parties;
   - resemblance to uloggd: a title or text naming uloggd, or its sign-in strings.

   Everything renders in the console as escaped, capped text.

6. **The host's registrable domain** (phase 2b, 0131), on every check: `registrableDomain(host)` from the vendored Public Suffix List (0.4), in memory, with no request made. Null for a host that has none: a public suffix itself, or an address. Both sections of the list count, so a host under a private suffix is its own domain (`me.github.io`, never `github.io`), which keeps a whole-domain denial off every other customer of that host. The owner reads it in `UrlCheck.network.registrable_domain`; the database keeps it only when it is the check's host or a domain over it, and keeps a claimed origin's in `private.arcade_origin_domains`.
7. **Network facts** (phase 2b, 0131), only while `network_lookups` is on, through `gatherNetworkFacts` (`src/features/arcade/server/network-facts.ts`), which every check path passes to the checker (Verificar URL, submit, make-live, staff checks and the worker's re-checks):
   - **What is asked, and of whom.** The registrable domain goes to its registry's RDAP server (`src/server/net/rdap.ts`): `<https base>domain/<domain>`, `Accept: application/rdap+json`, 128 KiB, 3 s, no redirect followed. The server comes from IANA's bootstrap file, `https://data.iana.org/rdap/dns.json` (256 KiB, 5 s), kept 24 h in each process's memory, asked again 5 minutes after a failed read while a stale copy keeps answering, one read shared by concurrent lookups and never cut short by one check's budget. Up to four of the host's addresses (two public IPv4 and two public IPv6, in sorted order) go to RIPEstat's `network-info`, and each ASN found once to `as-overview` (`src/server/net/asn.ts`), both with `sourceapp=uloggd-arcade`, 64 KiB, 3 s; the first announcing ASN is taken. Everything goes through `publicFetch`, with the `uloggd-arcade-check/1` User-Agent. This is what the legal drafts say is sent: the domain to RDAP, the addresses to RIPEstat, the ASN to `as-overview`.
   - **What is kept.** Of RDAP only the top-level registrar entity's name and IANA Registrar ID, the registration, expiration and last-changed events, up to 20 statuses and up to 20 name servers: the registrant and every contact, remark and link are never read, so never kept. Of RIPEstat the ASN, its holder and the announced prefix holding the address. A system found without its holder keeps its ASN and prefix, with the holder's error.
   - **Cache and budget.** Facts are cached in PostgreSQL per registrable domain and per address for every replica (`private.arcade_domain_facts`, `private.arcade_address_facts`, read through `private.arcade_cached_network_facts` on the backend connection): an answer is fresh for 7 days, a failure for 1 hour. A fresh entry is sent back unchanged; a stale or missing one is looked up. The registration lookup starts with the check, the address lookups once the proof and entry fetches have resolved, each phase within 3 s, so a check waits at most about 3 s past its own fetches. A failed lookup sends the older cached answer when that one did not fail (so a denied registrar or network cannot dodge the verdict by making its lookup fail; the lookup is tried again next check), else its error code: `bootstrap_failed`, `no_service`, `not_found`, `rate_limited`, `redirect`, `status`, `too_large`, `invalid`, or the fetcher's `invalid_url`, `dns_failed`, `address_refused`, `timeout`, `tls_failed`, `connection_failed`. A domain under a private suffix gets `not_found` from its registry, recorded as an error, not a fact.
   - **What they decide.** Nothing about a check's gates: a lookup that fails or finds nothing never fails a check, and the facts are never a verdict of the check itself. The database reads them when a step is taken (8.1): submitting, approving and making live are refused on a network or registrar staff denied (`url_denied`, `detail` `network`), and, for an account that is not invited, on a registration younger than `min_domain_age_days` (`domain_too_new`). With lookups off nothing is known, so neither rule refuses anything, and `min_domain_age_days` acts only with lookups on.
   - **Who sees them.** Staff, in the review's "Rede e domínio" card (registrar, registration date and age, the ASNs with their holders, the denylist entries matched, and how many other accounts, and how many banned ones, hold something under the same domain), and the developer, only in the account's data export, which carries each check's columns. The owner view never shows them.
   - **Quiet.** No request is made while `network_lookups` is off, and the end-to-end fixture's hosts (`ARCADE_E2E_ORIGINS` under `ULOGGD_E2E=1`) are never looked up and their cache never read. Logs carry at most one line a minute, `[arcade] network facts unavailable; checks record none`, never a host or an address.

- A failure of check 1, 2 or 3 blocks submission, approval and make-live.
- Results describe what the checker saw. A site can serve the checker different bytes, so the console labels the hash "inalterado para o verificador" (10.3).

### 3.4 Releases, changes and going live

- **Draft releases are editable; a submitted release never changes.** A new URL, scope, capability, third party or data events URL means a new release and a new review. The live release keeps serving meanwhile.
- **Approval records** the passing check (`approved_check_id`), the entry hash it saw, and the network fingerprint.
- **Making a release live**, the first time or as a rollback, requires all of:
  - a synchronous check that passes proof, redirect and framing;
  - the same provider as at approval: the last two labels of the final CNAME target, or the TLS issuer organisation when there is no CNAME;
  - an approval at most 90 days old;
  - for a rollback, the immediately previous live release. Anything older goes back through review: the portal offers "Reenviar como novo lançamento".

  A refusal names its reason.

- **What may change behind the same URL without a new release**: fixes and content updates within the reviewed description, rating, scopes and declared third parties. A rating change goes through the listing (the store page).
- **What needs a new release**: new data collection, a new third party, monetization, login flows, or user-to-user communication; these are judged against the terms' prohibitions (5.7), which forbid some of them outright.
- **What ends the account**: cloaking and behaviour switches.
- **Immutable deployment URLs**, one per build as Vercel, Netlify and Cloudflare Pages give, are recommended. Changes then stay visible, and rollback means something.

### 3.5 Launch parameters

The host appends:

`?frame_id={22 base64url characters}&instance_id={uuid}&platform=desktop|mobile&locale=pt-BR|en|es&mode=live|test&protocol=1`

- Nothing in it identifies the player, so the developer's logs and analytics may keep it.
- Reviewers launch with `mode=live`.
- Phase 2 adds `custom_id`.

## 4. The player on uloggd.com

### 4.1 One document per play

Four pages live in a new `(player)` route group, `src/app/[lang]/(player)/` (the fourth since phase 1.5):

| Page            | Path                                                           | Who may open it                                                |
| --------------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| Live            | `/[lang]/arcade/[slug]/play`                                   | any signed-in player who passes the launch rules               |
| Review          | `/[lang]/moderation/arcade/play/[releaseId]`                   | the named reviewer holding that review                         |
| Test            | `/[lang]/developers/applications/[id]/arcade/test/[releaseId]` | the app's owner; anyone else gets a 404                        |
| Development URL | `/[lang]/developers/applications/[id]/arcade/override/play`    | the app's owner, on an MFA session; anyone else gets a 404 (7) |

The development URL's portal page, `/[lang]/developers/applications/[id]/arcade/override` without `/play`, is an ordinary portal page with the site policy. Its player page names the app alone: the URL and the base release come from the database at each request. With nothing to pin, it shows why ("Nenhuma URL de desenvolvimento ativa", "A URL de desenvolvimento expirou", or "A URL de desenvolvimento não pode ser aberta agora" with the refusal) instead of a frame.

- **The layout** is minimal, like `(editor)`: no sidebar, header, footer or `next/link`. It reserves `--bottom-notice`, so the cookie notice never covers the bar.
- **Full loads only, in and out.**
  - **In**: every entry point uses a plain `<a href>` from `arcadePlayHref`, `arcadeReviewHref`, `arcadeTestHref` or `arcadeOverridePlayHref`. A unit test fails on `next/link`, `router.push` or `router.replace` toward the player paths.
  - **Self-check**: before mounting anything, the page compares the path in `performance.getEntriesByType("navigation")[0].name` with `location.pathname`, and reloads itself when they differ. A soft navigation that slipped in would otherwise keep the previous document's policy.
  - **Out**: the root layout still renders components that can navigate (`CookieConsent`, `SiteContextMenu`, `InstallPrompt`). `PlayerDocumentGuard`, in the `(player)` layout:
    - turns every same-origin anchor click into `location.assign`, in the capture phase;
    - calls `location.reload()` if the layout unmounts because of a client navigation anyway, so the next page gets its own policy.
- **A click on uloggd UI mounts the frame.** Jogar leaves a 15-second intent in `sessionStorage`. A deep link without one shows the page's own Jogar button.
- **Fechar** closes the player; no "Voltar" exists. In order, it:
  1. sends `CLOSING` and allows up to 1 s to save;
  2. calls `sendBeacon("/api/arcade/end")`;
  3. removes the frame;
  4. loads the store page, the queue or the portal.
- **Back/forward cache**: `pagehide` removes the iframe, and `pageshow` with `persisted === true` reloads.

### 4.2 Host CSP and headers

| Option                                                                             | Verdict                                                                                                                                              |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Site-wide `frame-src https:`, with allowlisting in code                         | Rejected. Any https origin could replace the game, and every page would carry a wide `frame-src`.                                                    |
| B. An overlay on the store page, with a per-request CSP there                      | Rejected. Store pages are reached by soft navigation, which keeps the previous document's policy, and the game's origin would leak into later pages. |
| **C. A full-document player route with a per-request CSP built in `src/proxy.ts`** | **Chosen.** The browser confines every navigation of the frame, redirects included, to the approved origin.                                          |

**One builder**, `src/shared/security/content-security-policy.ts`, produces the static site policy for `next.config.ts`, the player policy, the Permissions-Policy ceiling and the COOP value, so they cannot drift.

**Static headers, in `next.config.ts`:**

- The site rule gains `frame-src https://www.spawnd.gg https://www.youtube-nocookie.com https://challenges.cloudflare.com`, the three origins framed today. Re-check with a grep for `<iframe` whenever the rule changes.
- The site rule's `source` stops matching the player paths (three in phase 1, four since phase 1.5), through a negative look-ahead. A second CSP header could only narrow the first, so the player documents must not receive the static one. A unit test runs Next's own matcher over the rule and the paths.
- **Local Network Access is denied site-wide** (phase 1.5). The same rule sends `Permissions-Policy: local-network-access=(), local-network=(), loopback-network=()` (`sitePermissionsPolicy()`). An owner who lets uloggd.com reach their machine at Chrome's prompt, to try a development URL on localhost, grants it to the whole site. The denial is defence in depth, whose effect depends on Chrome's version: in a Chromium 149 probe, with the permission granted through DevTools, a page under it still fetched loopback. What keeps that grant away from the site's other pages is CSP: in production `connect-src` names no loopback origin on any page, and `frame-src` names one only on the development URL's player document, exactly the pinned origin and port. In Chromium `local-network-access` is an alias of `local-network` and `loopback-network`, and when a policy lists a feature twice the first entry wins.
- `/api/:path*` gets `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
- `Cross-Origin-Opener-Policy: same-origin` goes on the store pages, the directory, `/[lang]/login` and `/[lang]/auth/*`. It becomes site-wide if phase 0 confirms no flow needs a cross-origin opener; every `window.open` in `src` already passes `noopener`. This stops a developer's page that opened uloggd from later sending that tab to a look-alike sign-in page.

**Per-request headers, in `src/proxy.ts`:**

- **A player branch runs first.** It runs right after the locale is found, before every other branch: the docs redirects, the E2E early return and the signout return.
  - It matches the player paths with `PLAYER_PATH_PATTERNS` (`live`, `review`, `test`, and since phase 1.5 `override`). Slugs must match `^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$` and ids must be uuids; otherwise the branch answers 404.
  - Every response it returns passes through one wrapper that sets the headers, defaulting to `frame-src 'none'`.
- **Session.** It requires a session; a signed-out visitor is redirected to login with `next`. A session that owes a code it can give (`secondFactorOwed`: a switch into a two-factor account, a passkey sign-in before its code) is sent to `/auth/mfa` on every kind, live included, since until then it plays as nobody. Every kind but live also requires an MFA-verified session (`mfaChallengeRequired`), which turns away an account only marked for re-enrolment too.
- **The policy read.** It reads `GET /api/arcade/frame-policy?kind={live|review|test}&target={slug|uuid}` through `reachApi`, not `apiReader`, which always prefixes `/api/v1`.
  - The query is built with `URLSearchParams` from the validated segments.
  - The kind comes from the matched path, never from the request.

  What each kind answers:
  - **live**: the live release's origin of a playable app. It does not depend on the viewer, and is cached in Redis for 30 s by slug.
  - **review**: the release's origin, only for the reviewer holding its claim. Never cached.
  - **test**: the release's origin, only for the app's owner and a release whose last check passed within 24 h. Never cached.
  - **override** (phase 1.5), by app id: the development URL's origin, only for the app's owner on an MFA session while the URL is usable (7). Never cached. The proxy also refuses an origin whose hostname is one the request came in on (`requestSiteHosts`: the Host header, each `X-Forwarded-Host`, Next's hostname), and requires the answer's app to be the path's.

- **The headers it sets**:
  - `Content-Security-Policy`: the site directives plus `frame-src {origin}` and `frame-ancestors 'none'`;
  - `X-Frame-Options: DENY`;
  - the Permissions-Policy ceiling;
  - `Cross-Origin-Opener-Policy: same-origin`;
  - `Cache-Control: private, no-store`.

  The development URL's document, once an origin is pinned, gets `overrideContentSecurityPolicy` (the same policy with `frame-src` exactly that origin, under its own grammar) and `overridePermissionsPolicy`: the ceiling, except that for a loopback origin `local-network-access` and `loopback-network` are `("<origin>")`, that origin and not `self`: with `self` in the alias's entry, which comes first, Chromium grants `local-network` (the LAN) as well. Without `self` the header delegates nothing in Chromium, where a document cannot hand its frame a feature its own origin does not hold (a Chromium 149 probe reports all three features off in the document and in the frame). Whether the frame reaches the owner's machine then rests on the permission Chrome's prompt gives the site, and the manual Chrome check in `docs/operations/arcade.md` ("Development URL, to verify after the deploy") decides whether the development URL works at all; `frame-src` is what holds the frame to the pinned origin. `local-network` stays denied, and an https development URL gets the ceiling unchanged. Its 404, login and second-factor answers keep the ceiling and frame nothing, like every other player path's.

- **Never `'self'`.** `frame-src` never includes `'self'`, so the frame can never hold a uloggd document, where `allow-same-origin` would let it reach the host. The builder re-validates the origin against `^https://[a-z0-9.-]+$`, or the exact E2E origins, and emits `frame-src 'none'` on any mismatch. A development URL's origin is re-validated by `pinnableOverrideOrigin` instead: the grammar of 3.1, and never a hostname the site was reached on, whatever the port.
- **Fail closed per document.** The proxy strips any incoming `x-uloggd-frame-origin` header and forwards the origin it pinned in that header, through `NextResponse.next({ request: { headers } })`.
  - The page reads the header with `headers()` and passes it to the player.
  - The player mounts the frame only when the launch answer's origin equals the pinned one.
  - A missing header (the proxy did not run, or returned early) means no frame.

  A failed policy read, or an app that is not playable, gives `frame-src 'none'` and an explanation on the page. This is the one proxy read that never fails open.

- **Unchanged**: `frame-ancestors 'self'` on every other page.

**The Permissions-Policy ceiling** goes on player documents. Chromium enforces it; Firefox ignores the header.

```
camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(),
display-capture=(), storage-access=(), browsing-topics=(), attribution-reporting=(),
join-ad-interest-group=(), run-ad-auction=(), shared-storage=(), shared-storage-select-url=(),
private-aggregation=(), private-state-token-issuance=(), private-state-token-redemption=(),
publickey-credentials-get=(), publickey-credentials-create=(), identity-credentials-get=(),
otp-credentials=(), window-management=(), local-fonts=(), idle-detection=(), picture-in-picture=(),
local-network-access=(), local-network=(), loopback-network=(), deferred-fetch-minimal=(),
fullscreen=(self)
```

`autoplay` and `gamepad` keep their default, so the `allow` attribute can delegate them.

**The edges in front of the replicas** can change the player document after it leaves the replica. Cloudflare rules must, on every player path (the development URL's included, which is a precondition for deploying it):

- bypass the cache;
- disable content injection: Rocket Loader, Email Obfuscation, JavaScript Detections, Web Analytics injection and Zaraz.

HSTS with `includeSubDomains` is confirmed in Cloudflare. Phase 0 diffs the headers and body served through Cloudflare and Square Cloud's edge against the replica's own response. These are owner to-dos.

### 4.3 The iframe

```html
<iframe
  src="{entry_url}?frame_id=…&instance_id=…&platform=…&locale=…&mode=…&protocol=1"
  sandbox="allow-scripts allow-same-origin allow-forms"
  [+ " allow-pointer-lock"]
  allow="autoplay; gamepad; picture-in-picture 'none'; browsing-topics 'none';
         attribution-reporting 'none'; join-ad-interest-group 'none'; run-ad-auction 'none';
         shared-storage 'none'; shared-storage-select-url 'none'; private-aggregation 'none';
         private-state-token-issuance 'none'; private-state-token-redemption 'none';
         storage-access 'none'; local-network-access 'none'; deferred-fetch-minimal 'none'"
  referrerpolicy="strict-origin"
  loading="eager"
  title="{approved game name}"
></iframe>
```

| Token                                                                                                                                                                  | Decision                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allow-scripts`                                                                                                                                                        | Yes.                                                                                                                                                                                   |
| `allow-same-origin`                                                                                                                                                    | Yes, acceptable only because the origin is cross-site (3.1) and `frame-src` excludes uloggd. Without it the game gets an opaque origin: no storage, and nothing the host can verify.   |
| `allow-forms`                                                                                                                                                          | Yes. Without it the `submit` event never fires, which breaks ordinary game UIs. It opens no channel `fetch` lacks, and a form navigation stays inside `frame-src` and trips the guard. |
| `allow-popups*`, `allow-top-navigation*`, `allow-modals`, `allow-downloads`, `allow-storage-access-by-user-activation`, `allow-orientation-lock`, `allow-presentation` | Never. Links out go through the host (`openExternalLink`, phase 2).                                                                                                                    |
| `allow-pointer-lock`                                                                                                                                                   | Only with the `pointer-lock` capability, with the hint "Esc libera o cursor".                                                                                                          |

- **The host never trusts the launch answer for these.**
  - It intersects the returned sandbox tokens and `allow` entries with constants in the client: the three tokens above plus `allow-pointer-lock`; `autoplay`, `gamepad` and the `'none'` entries.
  - It builds `src` with the URL API. Before mounting, it asserts that `new URL(src).origin` equals both the pinned origin and the launch origin, with https (loopback only for the E2E origins).
- **Local Network Access is delegated in one case only** (phase 1.5): development-URL mode (`mountArcadeFrame(..., { developmentUrl: true })`, passed only by the development URL's page) with a loopback pinned origin. Then `allow` carries `local-network-access <origin>` and `loopback-network <origin>` in place of the `local-network-access 'none'` denial; `local-network` is never delegated. The host decides it from its own mode and pinned origin, whatever the launch lists (`frameAllow`, `LOOPBACK_GRANTS` in `bridge/frame-rules.ts`); the launch route answers the same list from `frameAllowFor(origin, {developmentUrl})` so the two ends can be compared. In that mode the origin is held to `pinnableOverrideOrigin` (loopback on http or https, or https on a public host, with a port) instead of the release grammar. In Chromium this attribute cannot delegate what the document's own origin does not hold, and the document's Permissions-Policy (4.2) leaves the document out, so it may delegate nothing: the manual Chrome check decides whether the frame reaches the owner's machine, and CSP `frame-src` is what holds the frame to the pinned origin.
- **Never** `srcdoc`, never an `about:blank` assignment, never a reused iframe element. Each launch gets a new element, unmounted by removal. A unit test greps `src/features/arcade` for `srcdoc` and `about:blank`.
- **Fullscreen** is the SDK command. The host container goes fullscreen with the bar visible, or uses `100dvh` on iPhone. A gesture inside the frame gives the host transient activation, which the command uses.
- **`credentialless`, rejected for v1**:
  - its per-load ephemeral storage would erase saves;
  - it is Chromium-only;
  - its real use, cross-origin isolation for threaded engines, needs COEP on the host.

  It is also the only browser control that strips third-party cookies from the frame. Phase 3 evaluates it as an opt-in privacy mode and for threaded Unity and Godot builds.

- **The `csp` attribute, rejected**: it is Chromium-only, and it needs the developer to send `Allow-CSP-From`.
- **Storage is partitioned** by top-level site. Saves made inside uloggd are separate from the game's own site, and clearing uloggd's site data clears them.
- **Cookies are not partitioned.** Chrome still sends the developer's unpartitioned third-party cookies, and those of any third party the game embeds.
  - The docs steer backends to bearer tokens or `Partitioned` cookies.
  - The terms forbid cross-site trackers and ad SDKs in v1 (5.6).

### 4.4 Handshake and navigation guard

1. **Cover.** The frame mounts under an opaque loading cover.
2. **Guest.** `createArcadeSDK({appId})`:
   - checks `location.ancestorOrigins?.[0]` where the browser has it;
   - posts the handshake (6.2) to `window.parent` with `targetOrigin` = `hostOrigin` (default `https://uloggd.com`), so a foreign parent receives nothing;
   - accepts a non-https `hostOrigin` such as `http://localhost:3100` only when the game itself is on a loopback origin.
3. **Host.** It requires all of these, and otherwise sends CLOSE 4000, 4001 or 4004 and unmounts:
   - `event.source === iframe.contentWindow`;
   - `event.origin` equal to the pinned origin, from the proxy and the launch answer, never from the message;
   - matching `frameId` and `appId`;
   - protocol 1.
4. **Port.** The host answers that exact origin and transfers a `MessagePort`. The guest takes it only from `window.parent` at `hostOrigin`.
   - From then on only the port is used, starting with READY.
   - The host ignores every window message, from any source.
5. **Covering.**
   - The frame stays covered until the handshake. After 30 s the page shows "O jogo não carregou".
   - A ping `[3, {n}]` goes out every second. After 2 s of silence the frame is covered again ("O jogo não está respondendo"), and uncovered on the next pong, so a busy wasm load survives.
6. **Unmount on proof of navigation.** Any of these means the document changed:
   - a second `load` event on the iframe;
   - a `MessagePort` `close` event, where supported;
   - a `securitypolicyviolation` for `frame-src` on the player document.

   The page then shows "O jogo foi reiniciado" and Jogar de novo, which starts a fresh launch. Multi-page games and self-reloads are unsupported.

7. **Limits.**
   - **Before the handshake**: at most 5 messages from the frame, otherwise unmount. Messages from any other source are ignored.
   - **After the handshake**:
     - the data must be an array with a known opcode and a plain object, at most 64 KiB serialised;
     - nonces of at most 64 characters, and at most 32 pending commands;
     - 20 commands/s with a burst of 50, then CLOSE 4002.
   - Phase 2 moves the host's end of the port into a Worker.
8. **Violation reports** (`POST /api/arcade/violation`) are signals only. They are deduplicated per account, instance and kind, and never hide an app on their own.

### 4.5 Lifecycle

- **Launch** (`POST /api/arcade/launch`). The database checks:
  - the app's status and flags, and the developer's site ban;
  - the caller's rights for the kind;
  - the caller's own state: not suspended, with a birth date on file;
  - the age, in every mode: the larger of the rating's minimum age and the Arcade age floor;
  - the rate limit.

  The route re-validates the URL rules. It answers with the instance, frame id, `src` parts, origin, sandbox tokens, `allow` list, capabilities and scopes, the approved name and icon, the notice state, the existing grant, and the heartbeat interval: 30 s, shorter only under `ULOGGD_E2E=1`. If the origin differs from the pinned one, the page reloads once.

- **Heartbeat** every 30 s, bound to the instance and frame id.
  - The app's live playability comes from Redis, with a 30 s TTL, filled only from app-level facts (the live frame policy), never from one play's answer; every kill path deletes the keys, and a global flag forgets every live game's keys. Reviewer and owner plays always read the database.
  - The play row is written at most every 2 minutes.
  - A kill answers CLOSE 4010. A revoked grant dispatches `GRANT_UPDATE`.
  - After 2 minutes without a successful heartbeat, the host unmounts the frame.
- **Hidden tab.** After 5 minutes hidden (15 with `background-audio`), the host sends `CLOSING`, then unmounts. Removing the frame stops its scripts and dedicated workers, which is the only lever against hidden mining.
- **Liveness.** The 60-second close and the 2-second cover run on the host's main thread.
  - A game that blocks a shared thread delays them until it yields. Launch, identity and frame-policy refusals are what bind.
  - The player bar and its warning line are static server-rendered HTML and CSS, so they stay visible while scripts are frozen.

### 4.6 Chrome, dialogs and texts

- **The bar** is always visible, fullscreen included.
  - It holds the icon, the approved name, "Jogo da comunidade", "em {host}" in ASCII, Tela cheia, Denunciar and Fechar.
  - A permanent line reads "O uloggd nunca pede sua senha dentro de um jogo." On phones it sits in a second row, at `text-11`.
  - Trust badges ("Oficial", phase 2) only ever appear in the bar.
- **Host dialogs** use the `components/ui` Dialog, outside the frame, with the frame `inert`.
  - They attach visually to the bar, which the game can never paint over, and the bar changes state while one is open. A copy drawn inside the frame can therefore be told apart.
  - Their buttons sit in a bottom bar, with initial focus on Cancelar.
  - Activation is ignored for 1 s, and the delay restarts on focus and visibility changes.
  - A dialog never opens while the tab is hidden or pointer lock is active. The host cannot see a lock held inside the game's frame (it belongs to the frame's document), so for a release with the `pointer-lock` capability the consent dialog never opens on its own: the bar shows the request with Responder, and the dialog opens from that click.
- **First-play notice**, before the first mount for an app and again whenever its origin changes. It is recorded per app and origin in `arcade_notices`, so no pairwise subject exists before consent. Its text, with links to the developer's privacy policy, Cancelar and Jogar:

  > "Este jogo é hospedado por {host}, fora do uloggd. Seu navegador se conecta direto aos servidores de {controller_name} ({país}), que recebem seu endereço IP e dados do navegador, podem usar cookies e serviços de terceiros e seguem a política de privacidade deles. O uloggd não compartilha seu e-mail nem sua conta."

- **Consent** (`authorize`, LGPD arts. 8 and 9):

  > "{controller_name} ({país}), responsável por {jogo}, receberá um identificador exclusivo deste jogo e o apelido que você escolher, para identificar você no jogo, até você revogar em Configurações > Arcade. O uloggd não envia seu e-mail, sua conta nem sua idade."
  - **International transfer**: when the country is not BR, it adds "Os dados serão tratados fora do Brasil."
  - **Test mode**: it adds "Versão não revisada."
  - **The nickname** is prefilled with a generated one: an adjective, a noun and two digits. It must be 2 to 32 characters, with no control, bidi or zero-width characters. "Usar meu nome de exibição" is an explicit one-click choice, with the warning "Seu nome de exibição é público e pode ser pesquisado."
  - **A cancel** sticks until relaunch.
  - **Proof**: the grant stores the consent text version and the sha256 of the rendered text (art. 8 §2).

- **Test mode** shows a permanent striped bar: "Modo de teste: versão não revisada, só você vê isto. Não digite senhas." On the development URL's page it reads "Modo de teste: URL de desenvolvimento, só você vê isto. Não digite senhas.", and the bar names the host with its port. Denunciar is disabled on the test and development URL pages: the only player is the owner.
- **Strings**: host UI shows only uloggd's own strings, in three locales. The game's close messages go to the browser console, in test mode only.
- **Styling**: Tailwind tokens and `components/ui`.

## 5. Identity, data and law

### 5.1 Decision

Phase 1 ships a uloggd-signed, short-lived identity JWT that the game's server verifies offline through a JWKS. OAuth code plus PKCE waits for phase 3, and only if games need to call `/api/v1` as the player.

- **Only `identify` exists in phase 1.** A game's server needs a verified "who", not API access.
- **OAuth needs client secrets that do not exist.** Today's app keys act as the developer's own profile under RLS, so a game server holding one could read and write the developer's account.
- **The JWT is stateless** and works with any backend language. A stolen token is worth one login, to one app, for five minutes.

### 5.2 The identity token

```
header  {"alg":"ES256","typ":"uloggd-arcade-id+jwt","kid":"arc-2026-10"}
payload {"iss":"https://uloggd.com","aud":"<app id>","sub":"<pairwise id>",
         "nickname":"…","scope":"identify","iid":"<instance id>",
         "mode":"live"|"test","nonce":"<from the game's server>",
         "iat":…,"exp":iat+300,"jti":"<uuid>"}
```

- **ES256, not EdDSA.** Every mainstream library verifies ES256, and several lack EdDSA. `node:crypto` signs it with `dsaEncoding: "ieee-p1363"`; `jose` stays a transitive dependency.
- **Never included**: email, internal ids, birthdate, age, IP.
- **Reviewers' plays** carry the review persona's `sub` and nickname, in `live` mode.
- **Issuance.** `getIdentityToken({nonce})` makes the host call `POST /api/arcade/identity` (session, same-origin, body `{instance_id, nonce}`). `arcade_identity_claims` requires:
  - the caller's own open play of the app, with `last_seen_at` within 3 minutes;
  - an unrevoked `identify` grant, or the review persona's;
  - a playable app, or the review or test right;
  - a nonce matching `^[A-Za-z0-9_-]{16,128}$`;
  - the rate limits.

  The route signs the claims the function returns.

### 5.3 Keys, JWKS and rotation

- **`ARCADE_ID_KEYS`** is a JSON array of `{kid, d, x, y, state: "sign"|"verify"}`, with exactly one `sign`.
  - It is a runtime secret in `production-env.mjs`, with `required: false`. Without it, identity and data events are off, and the routes answer `identity_unavailable`.
  - The owner sets it on both replicas, never in `.env.local`.
  - It joins `WITHHELD_CREDENTIALS`, and tests generate an ephemeral key.
- **Generation**: `scripts/arcade/generate-identity-key.mjs` writes the private JWK to a path the owner chooses outside the repository, and prints only the `kid` and the public coordinates.
- **JWKS**: `GET /api/v1/arcade/jwks`, public, with `Cache-Control: public, max-age=300, stale-while-revalidate=60`. It lists every `sign` and `verify` key.
- **Reachability.** Cloudflare challenges scripted requests to uloggd.com, so game servers would get HTML instead of keys.
  - Phase 0 adds a WAF and Bot skip rule for exactly `GET /api/v1/arcade/jwks`, verified with `curl` from a server outside the workstation.
  - The docs publish the current public keys and the rotation calendar, so a pinned verifier is a supported mode rather than an improvised one.
  - The docs warn never to use the `*.squareweb.app` hostnames: another Square Cloud tenant could claim a released name and serve their own keys.
- **Rotation, every 6 months**:
  1. add the new key as `verify`, and deploy;
  2. after 48 h, make it `sign`, deploy, and update the docs;
  3. after 24 h more, drop the old key.
- **Compromise**: drop the key at once, purge the JWKS URL in Cloudflare, and email Arcade developers.
  - An attacker holding the key can mint new tokens until each verifier refetches the JWKS, so exposure lasts as long as a verifier's JWKS cache.
  - The SDK's `./server` caps that cache at 5 minutes, whatever the headers say. The docs cap other verifiers at 10 minutes.

### 5.4 Replay and revocation

- **The game's server**:
  - issues the nonce, binds it to the session that will receive the token, and accepts it once;
  - verifies the signature with `alg` pinned, plus `typ`, `iss`, `aud` (its own app id), `exp`, `iat` (60 s of skew, at most 300 s old) and the nonce;
  - deduplicates by `jti` and nonce, never by the token string, because ES256 signatures are malleable;
  - may refuse `mode: "test"`.
- **uloggd** stores no tokens. The lifetime, the nonce and the audience bound replay. Issuance needs a live play and is rate-limited.
- **Revogar and Esquecer**:
  - stop issuance at once;
  - send `GRANT_UPDATE` to a running frame at its next heartbeat;
  - enqueue a data event (5.5).

  Sessions a game server already opened are its own; the docs require re-verification at every session start, and sessions of at most 24 h. Esquecer changes the `sub`.

### 5.5 Data events (LGPD art. 18 §6)

When a player revokes, forgets, edits the nickname or deletes the account, uloggd must tell the developer who received the data, so the developer can repeat the correction or deletion.

- **Outbox**: `private.arcade_data_events`. Triggers on `arcade_grants` write it (an update of `revoked_at` or `nickname`, and a delete), so every path is covered, account deletion included. A delete whose profile no longer exists is `account_deleted`.
- **Delivery**:
  1. The Arcade worker claims events with a lease and a token.
  2. It calls `POST /api/arcade/deliver-event` on its own replica.
  3. That route signs an event token and POSTs it through `public-fetch` to the `data_events_url` of the app's live release, or of its newest approved one.

  The request body is `{"event_token":"<jwt>"}` with `Content-Type: application/json`. Any 2xx within 5 s is success.

- **The event token**:
  - header `{"alg":"ES256","typ":"uloggd-arcade-event+jwt","kid":…}`;
  - payload `{iss, aud: app id, sub: pairwise id, event, nickname?, iat, exp: iat + 7 days, jti}`;
  - `event` is `grant_revoked`, `grant_forgotten`, `nickname_changed` or `account_deleted`, and `nickname` appears only with `nickname_changed`.

  `verifyEventToken` in `@uloggd/arcade-sdk/server` checks it.

- **Held while no events URL exists** (0129). An event of a game with no live or approved release that names a data events URL (the owner's own test and development plays grant too) is not leased, so it is neither being delivered nor failing, and it is not mailed about. The owner view still counts it in `pending`, as v1 always has, and `held` says how many of the pending wait for a URL, so what is being delivered is `pending - held`. It goes out once such a release is approved, or is dropped 30 days after it was first attempted, or written when it never was.
- **Retries**: after 1 min, 5 min, 30 min, 2 h and 6 h, then every 12 h for 7 days from the first attempt (`first_attempted_at`, 0129), then failed.
  - The portal shows the queue (pending minus held), the events waiting for an events URL (held) and the failed count.
  - The owner gets at most one email per app per day while failures exist.
  - Staff see failing apps in Publicados.
- **Every release that requests `identify` must declare a data events URL.** The same URL rules check it, and the review covers it. The terms require acting on each event within 15 days (art. 19 II).

### 5.6 Privacy, consent and the developer terms

- **What uloggd discloses**: only the pairwise id and the nickname, with the player's consent (art. 7 I), after the information art. 9 requires (4.6).
  - Listings must name the controller: `controller_name`, `controller_country` and `privacy_contact`, reviewed like every other field.
  - When the controller is outside Brazil, the consent says so (art. 33), and the terms carry the ANPD standard contractual clauses (Resolução CD/ANPD 19/2024) as an annex.
- **What the developer's site collects** (IP, gameplay, analytics) is its own processing, as an independent controller.
  - The relationship is **controller to controller**, never operator terms: making developers uloggd's operators (art. 5 VII) would make uloggd answer for their processing (art. 42).
- **The Arcade developer terms**, a new legal document in pt-BR and en, require:
  - a privacy policy and lawful bases;
  - answers to data-subject requests within 15 days;
  - acting on data events, and deletion when the app is removed;
  - notice of an incident to uloggd and to the ANPD within 3 working days (Resolução CD/ANPD 15/2024), and cooperation with the ANPD;
  - every third party declared in the release;
  - no linking of ids across apps or to uloggd accounts, and no sale of player data;
  - the adolescent's best interest (art. 14);
  - the content rules of 5.7 and 10.2.

  Acceptance stores the version and the text's sha256 in `private.arcade_developer_terms`.

- **uloggd's own documents**, in `legal-content.ts`:
  - Privacy §1 and Cookies §1 gain an Arcade paragraph, modelled on the Spawnd one: IP, cookies and third parties inside games, with developers as controllers;
  - the player Terms gain an Arcade section;
  - `LegalDocument` gains `arcade-developer-terms`.

  Legal documents stay in pt-BR and en (`legalLocales`); interface text stays in three locales.

- **Export and deletion**:
  - `export_account_data()` covers `developer_apps`, which it misses today, and every Arcade table;
  - account deletion removes grants (with their events) and notices, anonymises plays, and marks owned Arcade apps removed.
- **Retention** (`private.prune_arcade`, merged into one function in 0129):
  - plays 90 days;
  - checks 180 days, except the approved check of a live or previous live release of an app that is not removed, which is kept as long as the release is one of the two, so "O que mudou" can always compare with what was approved and a takedown can show it;
  - delivered or failed data events 30 days, and an event never attempted because its game has no events URL 30 days after it was written;
  - development URLs 30 days after they expired, so the portal can offer the last one again;
  - the evidence of removed apps 180 days.

  The legitimate-interest assessment, the RIPD and the record of processing are owner to-dos.

### 5.7 Minors and the ECA Digital (Lei 15.211/2025)

uloggd accounts start at 12, and games never learn a player's age, so developers cannot apply minor-specific rules themselves. Every player is treated as a possible 12-year-old.

- **Banned in Arcade games**:
  - loot boxes and any paid random item, permanently (beyond "no monetization in v1");
  - behavioural or targeted ads, ad SDKs, session-replay tools and fingerprinting libraries;
  - in v1, until uloggd has parental controls, user-to-user free text, voice, video and content exchange. Fixed presets and emotes are fine.
- **Where the bans live**: each is a canned refusal reason in the review console, and a rule in the developer terms and the docs.
- **The Arcade age floor**, `private.arcade_settings.min_player_age`, defaults to 16 during the preview. It stays there until counsel gives a written opinion on two questions:
  - whether Arcade is an app store (arts. 2 VI and 12);
  - how the site closes the guardian link of art. 24.
- **The `profile` scope** (phase 2) is never offered to anyone under 18.

## 6. SDK `@uloggd/arcade-sdk` 0.2

### 6.1 Package

- **Shape**:
  - public, MIT, with its own `LICENSE` (the repository stays GPL-3.0);
  - `"type": "module"`, `sideEffects: false`, `files: ["dist", "CHANGELOG.md"]`;
  - zero runtime dependencies, ES2020, safe under SSR;
  - a 6 KB gzipped budget for the client.
- **Exports**:
  - `.`: the client;
  - `./mock`;
  - `./host`, used by uloggd's player and by the phase 2 emulator;
  - `./server`: token verification on WebCrypto, for Node 20.19+, Deno, Bun and Workers.
- **Builds**: 0.1.0 shipped ESM plus `.d.ts` (esbuild plus `tsc --emitDeclarationOnly`). 0.2.0 (phase 1.5, `scripts/build-steps.mjs`, run by `scripts/build.mjs` and by the dist test into a temporary directory) writes:
  - ES modules for the four entry points, sharing chunks named by their content (`dist/chunks/`);
  - CommonJS as one `.cjs` per source module, requiring its siblings, so each class exists once however a project mixes entry points, each with a `.d.cts` twin of its declarations;
  - the IIFE `dist/uloggd-arcade.min.js`, minified, which defines only `window.UloggdArcade`: the client's exports plus `ArcadeSDKMock`, never `./host` or `./server`. It is the only file with a source map.

  The `exports` conditions are ordered `module-sync`, `import`, `require`, `default`, so Node 20.19 and later (22.12 and later on the 22 line) load the ES modules for `require()` too and a project that mixes the two gets one copy of each class; Node 22.0 to 22.11 gives `require()` the CommonJS build. `main`, `types` and `typesVersions` serve resolvers that predate `exports`, such as TypeScript's `node10`. Both minified clients, the ES client and the IIFE, must stay within 6 KB (6144 bytes gzipped) and carry the `@uloggd/arcade-sdk@<version>` marker, or the build fails. Nothing in the output depends on the machine, the clock or the output directory, so a commit gives the same bytes. `prepack` builds, so `npm pack` and `npm publish` never ship a stale `dist`. `.gitattributes` pins LF under `packages/arcade-sdk/**`.

- **Sources**: `protocol.ts`, `client.ts`, `host.ts`, `mock.ts`, `errors.ts`, `version.ts`, `server/jwt.ts`, `server/index.ts`.
- **No drift between host and SDK.**
  - uloggd imports `protocol.ts` and `host.ts` through the path alias `@arcade-sdk/*` (`packages/arcade-sdk/src/*`).
  - `src/features/arcade/bridge/schemas.ts` validates every inbound payload with zod 4 schemas declared `satisfies z.ZodType<CommandArgs[K]>`.
  - A unit test proves both sides cover the same commands.
- **Delivery**: games bundle it from npm, or self-host the IIFE or the ES modules on the game's own origin. uloggd never serves it. A copy loaded from a public CDN is a third party like any other, declared in the release.
- **Publishing**:
  - only the owner publishes, from the workstation, with npm org 2FA;
  - the org owns placeholders for the unscoped names;
  - there is no provenance while GitHub pushes are refused.

### 6.2 Wire protocol

**Opcodes**: `0` HANDSHAKE, `1` FRAME, `2` CLOSE, `3` PING. Wire payloads are camelCase; the launch URL's query parameters are snake_case, as in Discord.

```ts
// Guest to parent window, postMessage(msg, hostOrigin)
[0, { v: 1, appId: string /* uuid */, frameId: string /* [A-Za-z0-9_-]{22} */, sdkVersion: string /* semver, <= 32 chars */ }]
// Host to frame window, postMessage(msg, pinnedOrigin, [port2])
[0, { v: 1, frameId: string }]

// On the MessagePort, after the handshake
[1, { cmd: Command, nonce: string /* 1..64 chars */, args: object }]                       // guest request
[1, { cmd: Command, nonce: string, data: object }]                                         // host reply
[1, { cmd: Command, nonce: string, evt: "ERROR", data: { code: ErrorCode, message: string } }]
[1, { cmd: "DISPATCH", evt: EventName, data: object }]                                     // host event
[2, { code: number, message?: string /* <= 200 chars */ }]                                 // close, either side
[3, { n: number }]                                                                         // host ping; the guest echoes it unchanged
```

**Commands, phase 1**

| Command                                | Args                     | Data                    | Scope      | Notes                                                                                                                                            |
| -------------------------------------- | ------------------------ | ----------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `subscribe` / `unsubscribe`            | `{evt}`                  | `{evt}`                 |            | reference-counted; a failed subscribe removes its listener                                                                                       |
| `authorize`                            | `{scopes: ["identify"]}` | `{scopes: string[]}`    |            | host notice and consent; a scope the release did not declare gives `invalid_args`; a cancel gives `user_cancelled` until relaunch; 5 min timeout |
| `getPlayer`                            | `{}`                     | `{id, nickname}`        | `identify` | unverified; send a token to the server                                                                                                           |
| `getIdentityToken`                     | `{nonce}`                | `{token, expiresAt}`    | `identify` | nonce `^[A-Za-z0-9_-]{16,128}$`                                                                                                                  |
| `getGame`                              | `{}`                     | `{appId, slug, name}`   |            | from the approved snapshot                                                                                                                       |
| `requestFullscreen` / `exitFullscreen` | `{}`                     | `{fullscreen: boolean}` |            | the host container, with the bar visible                                                                                                         |
| `close`                                | `{code, message?}`       | no reply                |            | the guest may use only 1000 and 4500 to 4599                                                                                                     |

**Events**

| Event                                           | Data                                                                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `READY` (always sent once, without subscribing) | `{protocol: 1, commands: string[], context: {appId, instanceId, mode, locale, platform, layout, game: {appId, slug, name}}}`              |
| `VISIBILITY_UPDATE`                             | `{visible: boolean}`                                                                                                                      |
| `LAYOUT_UPDATE`                                 | `{width, height, fullscreen: boolean, safeArea: {top, right, bottom, left}}`; the SDK also writes `--uloggd-safe-area-inset-*` on `:root` |
| `LOCALE_UPDATE`                                 | `{locale}`                                                                                                                                |
| `CLOSING`                                       | `{reason: "user" \| "hidden" \| "suspended", deadlineMs: number}`                                                                         |
| `GRANT_UPDATE`                                  | `{scopes: string[]}`                                                                                                                      |

**Error codes**: `not_embedded`, `unknown_command`, `invalid_args`, `missing_scope`, `user_cancelled`, `requires_gesture`, `rate_limited`, `timeout`, `closed`, `unavailable`, `internal`.

**Close codes sent only by the host**

| Code | Meaning                 |
| ---- | ----------------------- |
| 4000 | invalid frame or app    |
| 4001 | invalid origin          |
| 4002 | rate limited            |
| 4003 | grant revoked           |
| 4004 | unsupported protocol    |
| 4010 | app suspended or killed |

The guest uses 1000 (normal) and 4500 to 4599 (game-defined). Host UI only ever shows uloggd's own strings for a code.

**Fixes over Discord's guest code**:

- every command has a timeout: 10 s, or 5 minutes for commands that wait on the player;
- every rejection is an `ArcadeSDKError`, and a reply that fails to parse rejects its nonce;
- CLOSE and `destroy()` reject everything pending;
- outgoing arguments are validated;
- network functions are never patched (`patchUrlMappings` is gone).

### 6.3 Client API

```ts
import { createArcadeSDK } from "@uloggd/arcade-sdk";

// Standalone on a loopback origin it gives the mock; anywhere else ready()
// rejects with not_embedded, so a misdeployed game fails loudly.
const arcade = createArcadeSDK({
  appId: "…",
  hostOrigin: "https://uloggd.com",
  mockWhenStandalone: true,
});
const { context } = await arcade.ready();
const { scopes } = await arcade.commands.authorize({ scopes: ["identify"] });
const player = await arcade.commands.getPlayer(); // { id, nickname }
const { token } = await arcade.commands.getIdentityToken({ nonce }); // nonce from the game's server
const off = arcade.subscribe("LAYOUT_UPDATE", (layout) => {});
if (arcade.supports("getIdentityToken")) {
  /* host knows the command */
}
arcade.close({ code: 1000 });
```

### 6.4 `./server`

```ts
verifyIdentityToken(token, { appId, nonce, jwksUrl?, issuer?, allowMock?, allowTestMode?, clockSkewSeconds?, fetch? })
  // resolves to { subject, nickname, scopes, instanceId, mode, id, issuedAt, expiresAt }
verifyEventToken(token, { appId, jwksUrl?, issuer?, fetch? })
  // resolves to { subject, event, nickname?, id, issuedAt }
```

- **The issuer and the JWKS**:
  - the default `jwksUrl` is `https://uloggd.com/api/v1/arcade/jwks`, and the issuer is that URL's origin;
  - any `jwksUrl` outside `https://uloggd.com` is refused, except loopback origins (tests).
- **The header must be exactly `{alg: "ES256", typ, kid}`.** Any other field is refused, `jku`, `jwk`, `x5u`, `x5c` and `crit` included. Only raw 64-byte signatures are accepted; DER is refused.
- **The JWKS cache**:
  - it lasts the smaller of the response's `max-age` and 300 s;
  - an unknown `kid` triggers a refetch, at most once a minute.
- **Errors**: `ArcadeTokenError` carries a `code`:
  - `malformed`, `unsupported_header`, `unknown_key`, `bad_signature`;
  - `wrong_type`, `wrong_issuer`, `wrong_audience`;
  - `expired`, `not_yet_valid`, `too_old`;
  - `nonce_mismatch`, `mock_refused`, `test_refused`;
  - `jwks_unavailable`.
- **Other languages** (phase 1.5). `packages/arcade-sdk/examples` holds verifiers in Python (3.10 or newer, with `cryptography` as its one dependency), Go (standard library) and C# (.NET 8, BCL only), each with endpoints for a game server and a conformance runner. They use no JWT library: each follows `server/jwt.ts` check for check, with the same refusal codes in the same order and the same key cache. They follow the same rules, with two documented differences that change no answer to any token: a bad configuration (an empty app id, a key set URL outside `https://uloggd.com`) fails when the verifier is constructed, not on each call, and the key set fetch has a 5 s timeout, read as `jwks_unavailable`. A third follows from the platforms' date types: an identity token whose `exp` falls after the year 9999 is refused as `malformed`, which uloggd never signs. The examples are MIT like the SDK and never published to npm. `npm run arcade-sdk:examples` (`scripts/testing/arcade-verifier-conformance.mts`) runs each against the Node verifier's scenarios (`scripts/testing/arcade-verifier-scenarios.mts`): a language whose toolchain is missing is skipped and named, and one that does not build or answers differently fails. The docs page `arcade/verifiers` publishes a language only after its runner has passed on a real toolchain (13).

### 6.5 Mock, proof file and template

- **`ArcadeSDKMock`** implements the same interface, proved by a type test. It provides:
  - fixtures for every command;
  - `setPlayer()`, `overrideCommand(name, fn)` and `emit(evt, data)`;
  - `?mock_player=2`, for several players across tabs;
  - tokens signed with an ephemeral key, `iss: "mock"`, which the verifiers refuse unless `allowMock`.
- **The proof file**: `/.well-known/uloggd-arcade.json` is `{"apps": ["<app id>"]}`, at most 4 KiB.
- **The template**, in `packages/arcade-sdk/template`:
  - Vite, the SDK and the proof file;
  - a Node server with `POST /session`, which verifies the identity token against a server nonce, and `POST /uloggd-events`, which verifies event tokens;
  - recommended headers, `frame-ancestors https://uloggd.com 'self'` among them.
- **The engines guide**:
  - Phaser, Construct and plain Vite work as they are;
  - Godot 4 needs 4.3 or later, with threads off;
  - Unity needs single-threaded WebGL, with fullscreen routed to the SDK;
  - threaded builds (SharedArrayBuffer) and multi-page games are not supported in v1.

## 7. Owner test mode

- **Phase 1.** The owner can test any release of their app (draft, submitted, in review or approved) whose last check passed within 24 h.
  - The page is `/[lang]/developers/applications/[id]/arcade/test/[releaseId]`, reached by full load. Its `frame-src` is exactly that release's origin.
  - Plays are recorded as `owner` and `test`, and left out of every count.
  - Limits: an MFA-verified session, 60 launches per hour, and the age rules.
- **Marking**:
  - the striped bar;
  - `mode=test` in the URL and in the token;
  - "Versão não revisada" in the consent dialog.
- **Phase 1.5, the development URL** (the owner URL override, `public.arcade_dev_overrides`, 0129). The owner tries a game that is not deployed yet, or a build on their own machine, inside the real player:
  - **One per app.** Saved on the portal's "URL de desenvolvimento" page (`GET`, `PUT` and `DELETE /api/v1/account/apps/{id}/arcade/override`, session only), by the owner, on a session that passed its second factor, not banned, with the app playable for tests. Reading it asks the second factor too: the URL is often a tunnel into the owner's machine, an address that lets whoever holds it in.
  - **The base release.** The URL borrows what the game may ask for (capabilities, scopes, orientation, platforms) from a release of the same app that is a draft, submitted, in review or approved; the portal preselects the newest draft. Launching also needs a saved listing (`listing_not_found`), as a test launch does.
  - **The URL** (3.1): loopback `http` or `https` on any port; or `https` on a public host on any port, after a DNS check at save time that refuses a name resolving to a non-public address. uloggd never fetches it and needs no proof file. The denylist applies, except the six seeded ephemeral tunnels; an origin another account's game holds is refused (`origin_in_use`); the origin is never claimed.
  - **Limits.** 24 hours from each save; saving again, with the same URL or another, renews it. 20 saves per app a day (`claim_rate_limit`, 8.2); clearing is free. An expired URL is kept 30 days so the portal can offer it again, then pruned.
  - **Its own page** (4.1), reached by full load, whose `frame-src` is exactly the development URL's origin and whose Permissions-Policy and iframe `allow` let a loopback origin, and only that origin, reach the owner's machine (4.2, 4.3).
  - **Plays** are `owner`, `test` and `via_override` (a database CHECK holds the three together), on the URL's origin, with the base release's manifest, under the same 60 launches an hour and the same age rules as any test. Identity tokens say `mode: "test"`; nothing new is in the token.
  - **Plays close on change.** Clearing the URL, moving it to another origin, letting it expire, or anything that blocks it (the game no longer playable, the owner banned, the base release leaving the four statuses, the listing gone, the origin taken by another account, the host denied) closes a running play with 4010 at its next heartbeat and refuses its identity at once.
  - **The first-play notice is shown**, recorded per owner, app and origin like any other.
  - **Quiet.** A development URL writes no timeline event, notification or email, and the routes never log the URL.

  Chrome's Local Network Access may prompt when a public page frames localhost: the docs explain the prompt, and recommend a tunnel when it gets in the way.

- **Phase 2**: up to 25 accepted testers, who may play pending releases but never the override.

## 8. Abuse and safety

### 8.1 Threats and controls

| Threat                                     | Controls                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session theft, CSRF                        | the cross-site origin, enforced by the URL rules, a CHECK and re-validation at launch; Lax cookies; `sameOrigin()`; never in `trustedOrigins` or CORS; `frame-src` never `'self'`; `/api/*` unframeable; only the app-bound identity token enters the frame                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Staff phishing and staff-targeted exploits | passkey sessions to claim and decide reviews (phishing-resistant, and the frame is denied WebAuthn anyway); review on desktop Chromium, which isolates the cross-site frame in its own process, in a fresh guest or incognito window, through a VPN with rotating exits; any credential or 2FA prompt in a pending game means rejection and a flag; developer-controlled text rendered as escaped text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Phishing players                           | permanent bar and warning line; host in ASCII; dialogs attached to the bar; covered until the handshake and on silence; per-document `frame-src`; no popups, modals or top navigation; fullscreen never delegated; credential and payment fields forbidden in v1 and flagged; look-alike signals; persona review; `SCAM` reports first; passkeys promoted to players                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ClickFix and scareware                     | the content policy: instructions to run commands, paste into the system, or install software or extensions mean rejection and account termination; static signals; `SCAM` reports first. Clipboard writes on a gesture cannot be blocked by Permissions-Policy, so policy and reports are the control                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Malicious redirects                        | refused at registration and in re-checks; browser-enforced `frame-src`; the violation event unmounts; the navigation guard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Content changed after review, cloaking     | daily re-checks, as signals; "Alterado desde a revisão"; re-reviews by a different reviewer on a different exit; weekly mystery-shopper plays from ordinary accounts and networks; a fresh persona per review; reports carry the instance, release, origin and last check; the kill switch; the terms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Shared origins                             | one app per origin (3.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Domain expiry, takeover, ban evasion       | proof file plus network fingerprint on every check; a simultaneous provider and key change hides the app pending re-review; make-live and rollback compare the provider and refuse approvals older than 90 days; a site ban or abuse suspension adds the exact host to the denylist. Since 0131 a ban also denies the registrable domain of every host the developer proved (`*.` and the domain), unless another account that is not banned keeps a game under it (an origin claimed by a game it has not removed, or a release of such a game approved or live; a removed game or a bare submission does not count): that domain is withheld, its exact hosts are denied, the other accounts' live games under it get a covert re-review (`domain_withheld`), and while the ban lasts every queue row under it is marked, so a second account of the same person is looked at rather than trusted. Staff may deny a whole domain by hand. With `network_lookups` on, a network or registrar staff denied refuses submitting, approving and making live, a flag marks the review, and a young domain refuses accounts that are not invited (`min_domain_age_days`); the review card shows the registrar, the domain's age, the ASNs and the other accounts under the domain |
| Brigading and false reports                | report holds weigh each report instead of counting them (10.4): only reports from accounts at least 7 days old with a verified email, not banned and not the developer's; half weight without 30 s of play in the week before; a record of mostly dismissed reports weighs nothing; at least two people for a volume hold; a random delay of 1 to 10 minutes before the hold applies, so its moment points at no report; a cap per kind over a rolling 24 hours, across all games, with a staff-only line when a cap stops one; every hold reviewed by a person, and a release shields the game from volume holds for 7 days; the developer never learns who reported                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Internationalized look-alikes              | `allow_idn` off by default; the IDN label rules (3.1: one script or a Highly Restrictive mix, no whole-script Latin look-alikes, nothing that reads as uloggd once decoded); hosts shown in ASCII to players and developers; the CSP builder pins an `xn--` origin only under the same rules; the development URL never takes one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Publishing at scale (open publishing)      | the switch off until the counsel revision; for accounts that are not invited a cap on games and, with lookups on, a minimum domain age; publisher blocks by any staff member, effective at once; every release and listing still reviewed by a named reviewer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Reverse tabnabbing                         | COOP `same-origin` on the player, store, directory and auth pages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Crypto mining                              | mount on click; unmount after 5 minutes hidden and on heartbeat loss; reports and review (the host cannot measure CPU use)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Player IP, cookies, tracking               | first-play notice and store lines; declared third parties shown beside detected origins and known trackers; trackers and ad SDKs forbidden in v1; privacy-sandbox features denied; pairwise ids; a generated nickname by default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Minors                                     | the age floor and ClassInd enforced at launch in every mode; the rules of 5.7 in review; lowering a rating needs review                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| LAN attacks through DNS                    | https only; private and IPv4-embedding addresses refused by the fetcher; a LAN device lacks a valid certificate for the name; Local Network Access denied by the ceiling and, since phase 1.5, on every page of the site, as defence in depth that depends on Chrome's version; a grant given for a development URL is kept from other pages by CSP (no loopback origin in any `connect-src`, and in `frame-src` only the development URL's pinned one)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| LAN and loopback through a development URL | only the owner opens it, on an MFA session; `local-network` (the LAN) is never delegated, and `self` stays out of the document's policy because, with the alias first, it would grant the LAN; `local-network-access` and `loopback-network` named only for a loopback origin, in that one document's Permissions-Policy and the frame's `allow`, which in Chromium may delegate nothing (the manual Chrome check decides); CSP holds loopback to that document (`frame-src` exactly the pinned origin, none in any `connect-src`); never on a hostname the site is served from, whatever the port, so a game on another port of the same host cannot be same-site with uloggd                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Abuse of the development URL               | an owner-only page that 404s for everyone else, players and staff included; 24 h expiry; 20 saves a day; the denylist except the seeded tunnels; another account's origin refused; `owner` and `test` plays only (a CHECK); the striped test bar and "Não digite senhas"; closed at the next heartbeat when it is cleared, moves to another origin or expires; no claim of the origin, so it can never become a release's                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Developer account takeover                 | two-factor, MFA session, recent sign-in plus email for sensitive actions, session-only routes. A takeover of the developer's hosting bypasses all of this; re-checks, reports and the kill switch remain                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| API keys on Arcade routes                  | every Arcade route is `sessionOnly`, and a unit test refuses a key on each                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Edge changes to the player document        | Cloudflare cache bypass and injection off on the player paths; HSTS; the phase 0 diff                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Evasion by deletion                        | `removed` keeps the evidence; slugs and origins never reused; deleting the developer app is refused until removal; account deletion marks apps removed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Moderator identity                         | system notifications and pushes carry no actor, which also fixes today's leak in the `moderation_*` kinds; emails never name the reviewer; reviewers use a VPN                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### 8.2 Rate limits

| What                                          | Limit                                                                                                                                                                              | Where                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Launches                                      | 60 per account per hour (owner tests included)                                                                                                                                     | `claim_rate_limit`                                  |
| Consent                                       | 10 per app per 10 minutes; none after a cancel until relaunch                                                                                                                      | `claim_rate_limit`, host                            |
| Identity tokens                               | 30 per player per app per hour, and 1 every 3 s                                                                                                                                    | `claim_rate_limit`                                  |
| URL checks                                    | 20 per app per day, the submit and make-live checks included                                                                                                                       | `claim_rate_limit`                                  |
| Release submissions, listing submissions      | 5 each per app per day                                                                                                                                                             | `claim_rate_limit`                                  |
| Media uploads                                 | 30 per app per day                                                                                                                                                                 | `claim_rate_limit`                                  |
| Nickname changes                              | 10 per account per day                                                                                                                                                             | `claim_rate_limit`                                  |
| Enabling Arcade                               | 5 per account per day                                                                                                                                                              | `claim_rate_limit`                                  |
| Development URL saves (phase 1.5)             | 20 per app per day; clearing is not counted                                                                                                                                        | `claim_rate_limit`                                  |
| Development URL host lookups (0130)           | 60 per account per hour, claimed before the lookup, so one that fails or a save refused after it counts; loopback is never looked up                                               | `claim_rate_limit` (`claim_arcade_override_lookup`) |
| Accepting the terms again (0130)              | 10 per account per day                                                                                                                                                             | `claim_rate_limit`                                  |
| Arcade games of an account not invited (0130) | `open_publisher_app_limit` games not removed (default 3), only with open publishing on                                                                                             | definer (`arcade_app_limit`)                        |
| Report holds (0132)                           | `report_hold_daily_cap` volume holds and `report_hold_child_safety_daily_cap` child safety holds over a rolling 24 hours, across all games (default 5 each)                        | definer                                             |
| Network lookups (0131)                        | per check: one RDAP lookup, up to 4 addresses and each ASN once, 3 s a phase; answers cached 7 days and failures 1 hour for every replica; IANA's bootstrap once a day per process | checker                                             |
| Report-triggered re-checks                    | 1 per app per hour                                                                                                                                                                 | definer                                             |
| Heartbeat                                     | bound to the instance and frame id; no counter                                                                                                                                     | route                                               |
| Bridge commands                               | 20/s, burst 50                                                                                                                                                                     | host                                                |

### 8.3 Residual risks

These are stated in the docs and the runbooks, not solved:

- **Review cannot see everything**: wasm and interpreters make runtime behaviour unbounded.
- **The game's own reach**: service workers in the partition; nested third-party frames; Chrome's unpartitioned third-party cookies; players' IPs.
- **Browser gaps**:
  - main-thread blocking where site isolation is partial;
  - Firefox ignores the Permissions-Policy header, and Firefox and Safari do not gate `navigator.clipboard.writeText` with it;
  - `history.back()` from a sandboxed frame may traverse the top-level history, which phase 0 checks. At worst it leaves the player.

## 9. Data model and API

### 9.1 Migrations (claimed by data-guardian)

| File                                | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Ships with          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `0125_arcade_report_reason.sql`     | only `ALTER TYPE public."ReportReason" ADD VALUE IF NOT EXISTS 'SCAM'`. As in 0116, a new enum value cannot be used in the transaction that adds it, so later SQL compares text                                                                                                                                                                                                                                                                                                                                                                                               | phase 1             |
| `0126_passkey_sessions.sql`         | `uloggd_auth.session.passkey_verified boolean NOT NULL DEFAULT false`; `private.current_passkey_verified()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | phase 0 prep deploy |
| `0127_arcade.sql`                   | Arcade tables; owner, player, backend and reader functions; triggers; `export_account_data`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | phase 1             |
| `0128_arcade_moderation.sql`        | staff functions; reports and cases; notifications; `moderation_actions`; the ban trigger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | phase 1             |
| `0129_arcade_phase_1_5.sql`         | the development URL (`arcade_dev_overrides`, `arcade_plays.via_override`, the denylist exemption of the seeded tunnels, its owner definers, and the `override` kind in the frame policy, the launch and the play state); re-review sampling and rotation (`arcade_rereview_weeks`, `rereview_sample_size`, the backend sampler, the coverage reader, `same_reviewer` in the claim and the decision); `arcade_check_diff` and the approved-check index; `arcade_owner_summary`; held data events (`first_attempted_at`); the export; one merged `prune_arcade`                 | phase 1.5           |
| `0130_arcade_open_publishing.sql`   | the settings' switches and values (`open_publishing`, `open_publishing_min_terms`, `open_publisher_app_limit`, `allow_idn`, `network_lookups`, `min_domain_age_days`, `report_hold_*`) and the restrictive-change rule; `arcade_publisher_blocks` and `set_arcade_publisher_block`; the publisher gate and `terms_required` on submitting and going live; `accept_arcade_terms`; eligibility and enabling with open publishing and the app limit; `xn--` hosts in the host CHECK and the `allow_idn` gate; `claim_arcade_override_lookup`; the access overview and the export | phase 2b            |
| `0131_arcade_network_hardening.sql` | `arcade_url_checks.registrable_domain` and `network_facts`; `arcade_origin_domains`, `arcade_domain_facts`, `arcade_address_facts`, `arcade_network_denylist` and `set_arcade_network_denylist`; `arcade_cached_network_facts` for the checker; the network verdict on submitting, approving and going live (`network`, `domain_too_new`); whole domains on a site ban, with `domain_withheld` re-reviews; the review item's network and publisher cards, the queue's flags, the access overview; the prune of cached facts                                                   | phase 2b            |
| `0132_arcade_report_holds.sql`      | report holds: the hold columns on `arcade_apps`, `hidden_reason` `reports`, the staff-only timeline kinds, `report_hold_child_safety_daily_cap`; weighing reports, scheduling a hold in `report_arcade_app`, `settle_arcade_report_holds` for the worker, `release_hold`; the published read's state filter and `report_hold`; the export                                                                                                                                                                                                                                     | phase 2b            |
| next free number: 0133              |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |                     |

Every table has RLS. Writes go through SECURITY DEFINER functions with `SET search_path TO ''` that check `private.current_profile_id()`.

- **Refusals**: a function raises with `MESSAGE` set to a reason code (the vocabulary is in `arcade-contract.md`), and `ERRCODE` 42501, P0002, 22023, 55006 or 53400 gives the HTTP class.
- **Headers**: each migration header states what the previous build does against it, in the 0124 style.

### 9.2 Tables (0127)

| Table                                                                                                                                | Key columns and rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Read access                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `arcade_apps`                                                                                                                        | `id uuid PK`, equal to the developer app id at enable time; not a foreign key, never reused<br>`developer_app_id uuid UNIQUE REFERENCES developer_apps ON DELETE SET NULL`<br>`profile_id REFERENCES profiles ON DELETE SET NULL`<br>`slug UNIQUE`, CHECK `^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$`<br>`status` (`draft, listed, hidden, suspended, removed`); `hidden_reason` (`invariant, provider_change`)<br>`age_rating_floor`, a pending rating increase<br>`live_release_id`, `previous_live_release_id`, `approved_listing_id`<br>`rereview_requested_at`, `next_check_at`, `first_failure_at`, `report_check_at`<br>`created_at`, `listed_at`, `removed_at`, `removed_reason`                                           | the owner; everyone else only through readers                                       |
| `private.arcade_retired_slugs`                                                                                                       | `slug PK`, `app_id`, `retired_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | none                                                                                |
| `arcade_listings`                                                                                                                    | `id`, `app_id`, `number`<br>`status` (`draft, submitted, in_review, approved, rejected, superseded`)<br>`name` (2 to 40), `tagline` (at most 80)<br>`description jsonb`: `default_locale` plus per-locale text of at most 2000 characters<br>`tags` (at most 5, from a fixed list)<br>`age_rating` (`L, 10, 12, 14, 16`), `orientation` (`any, landscape, portrait`), `platforms` (`desktop`, `mobile`)<br>`privacy_url`, `terms_url` (optional), `support_url`, all with https CHECKs<br>`controller_name` (2 to 120), `controller_country` (ISO 3166-1 alpha-2), `privacy_contact` (an email or an https URL)<br>timestamps. Immutable from `submitted`                                                                      | approved snapshots through readers; the owner; staff                                |
| `arcade_app_media`                                                                                                                   | `app_id`, `listing_id`, `profile_id`, `kind` (`icon, tile, cover, screenshot`), `position`, `image_url`<br>Icon and tile use the existing `avatars` kind; cover and screenshots the `layout` preset (static only). Existing prefixes need no media prep deploy<br>CHECK `valid_media_reference(...)`; a `media_is_referenced` branch<br>At most 1 icon, 1 tile, 1 cover and 6 screenshots per listing                                                                                                                                                                                                                                                                                                                          | as its listing                                                                      |
| `arcade_releases`                                                                                                                    | `id`, `app_id`, `number`<br>`status` (`draft, submitted, in_review, approved, rejected, withdrawn, revoked`)<br>`entry_url`, `entry_origin`, `entry_path`, with the CHECKs of 3.1<br>`capabilities` (subset of `pointer-lock`, `background-audio`); `scopes` (subset of `identify`)<br>`orientation`, `platforms`<br>`third_parties jsonb`: at most 20 `{origin, purpose (at most 200)}`<br>`data_events_url`, CHECK required with `identify`<br>`notes` (at most 2000)<br>`submitted_at`, `decided_at`, `approved_at`, `approved_check_id`, `approved_entry_sha256`, `approved_fingerprint jsonb`<br>`review_claimed_by`, `review_claimed_until`<br>Immutable from `submitted`, except the status, decision and claim columns | the owner; staff                                                                    |
| `arcade_url_checks`                                                                                                                  | `id`, `app_id`, `release_id`, `requested_by`<br>`kind` (`manual, submit, approval, make_live, staff, scheduled, report`)<br>`url`, `origin`, `check_token`, `pending_until`, `completed_at`<br>`proof_ok`, `redirect_ok`, `framing_ok`, `passed` (generated)<br>`status_code`, `location`, `content_type`, `x_frame_options`, `frame_ancestors`, `hsts`, `entry_sha256`<br>`addresses inet[]`, `cname_chain text[]`, `tls_issuer`, `tls_spki_sha256`, `provider`<br>`signals jsonb`, `error`<br>Kept 180 days                                                                                                                                                                                                                  | the owner; staff                                                                    |
| `private.arcade_origins`                                                                                                             | `origin PK`, `app_id`, `profile_id`, `claimed_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | none                                                                                |
| `arcade_reviews`                                                                                                                     | `kind` (`release, listing, rereview`), `app_id`, `release_id`, `listing_id`<br>`reviewer_id`, `decision` (`approved, rejected, passed, suspended`), `reasons text[]`<br>`note_to_developer`, `staff_note`, `checklist jsonb`, `check_id`<br>`persona_subject`, `persona_nickname`, `claimed_at`, `decided_at`                                                                                                                                                                                                                                                                                                                                                                                                                  | staff; the owner through `arcade_owner_view`, without `reviewer_id` or `staff_note` |
| `arcade_notices`                                                                                                                     | PK (`profile_id`, `app_id`, `origin`), `accepted_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | the player                                                                          |
| `arcade_grants`                                                                                                                      | PK (`profile_id`, `app_id`); `subject uuid`, UNIQUE (`app_id`, `subject`)<br>`nickname`, `scopes`, `consent_version`, `consent_sha256`<br>`granted_at`, `updated_at`, `revoked_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | the player                                                                          |
| `arcade_plays`                                                                                                                       | `id` (= the instance id), `app_id`, `release_id`<br>`profile_id ON DELETE SET NULL`<br>`role` (`player, owner, reviewer`), `mode` (`live, test`), `origin`, `frame_id`<br>`review_id`, `persona_subject`, `persona_nickname`, `persona_scopes`<br>`sdk_version`, `started_at`, `last_seen_at`, `ended_at`, `active_seconds`, `tokens_issued`<br>Kept 90 days                                                                                                                                                                                                                                                                                                                                                                   | the player's own rows                                                               |
| `arcade_app_events`                                                                                                                  | the app's timeline: `kind`, `actor_id` (nullable), `release_id`, `metadata`, `at`. Kinds: enabled, submitted, live, withdrawn, auto-hidden, relisted, provider changed, suspended, restored, removed, flagged. System events live here because `moderation_actions.moderator_id` is NOT NULL                                                                                                                                                                                                                                                                                                                                                                                                                                   | staff; the owner's own app, without actors                                          |
| `private.arcade_data_events`                                                                                                         | `app_id`, `subject`, `event`, `nickname`, `created_at`, `attempts`, `next_attempt_at`, `lease_token`, `lease_until`, `delivered_at`, `failed_at`, `last_error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | none                                                                                |
| `private.arcade_flags`, `arcade_publishers`, `arcade_reviewers`, `arcade_host_denylist`, `arcade_developer_terms`, `arcade_settings` | the flags (`global` or `app`); the preview allowlist; the named reviewers, who must be MODERATOR or ADMIN; the denylist; accepted terms (version, sha256, time); the settings singleton: `require_staff_passkey` (true), `min_player_age` (16), `terms_version`, `consent_version`                                                                                                                                                                                                                                                                                                                                                                                                                                             | none; staff through definers                                                        |

**Added in 0129** (phase 1.5):

| Table or column                                 | Key columns and rules                                                                                                                                                                                                                                                                                                                       | Read access                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `arcade_dev_overrides`                          | `app_id` PK (cascades from `arcade_apps`), `profile_id`, `release_id` (the base release), `entry_url`, `origin`, `entry_path`, `set_at`, `expires_at`<br>CHECKs: the origin grammar of 3.1, the release path rules, `entry_url = origin \|\| entry_path` within 512 characters, expiry within 24 h of `set_at`<br>Kept 30 days after expiry | the owner's own row, on an MFA session (RLS); writes only through the definers |
| `arcade_plays.via_override`                     | boolean, default false; CHECK `arcade_plays_override_owner`: an override play is `owner` and `test`, added `NOT VALID` (every older row is false)                                                                                                                                                                                           | as `arcade_plays`                                                              |
| `private.arcade_settings.rereview_sample_size`  | smallint 0 to 10, default 3: how many games the weekly draw samples beside those at the floor                                                                                                                                                                                                                                               | none; staff through the access view                                            |
| `private.arcade_rereview_weeks`                 | `week_start` PK (an ISO week's Monday), `ran_at`, `sample_size`, `eligible`, `quarterly`, `sampled`, `picks jsonb`. The once-a-week guard and the coverage strip's history. Never pruned                                                                                                                                                    | none; staff through the coverage reader                                        |
| `private.arcade_data_events.first_attempted_at` | null until the first lease; the 7 days of retries run from it                                                                                                                                                                                                                                                                               | none                                                                           |
| index `arcade_releases_approved_check_idx`      | releases by `approved_check_id`, for the prune exemption and the foreign key check when a check is deleted                                                                                                                                                                                                                                  |                                                                                |

**Added in 0130 to 0132** (phase 2b):

| Table or column                                                                        | Key columns and rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Read access                                                                                                                 |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `private.arcade_settings` (0130, 0132)                                                 | `open_publishing` (false), `open_publishing_min_terms` (null; a date set only by the migration that publishes the terms counsel approved), `open_publisher_app_limit` (3, 1 to 10), `allow_idn` (false), `network_lookups` (false), `min_domain_age_days` (0, 0 to 90), `report_hold_mode` (`off`, `child_safety`, `all`; `off`), `report_hold_threshold` (3.0, 2 to 20, one decimal place), `report_hold_window_hours` (24, 1 to 168), `report_hold_daily_cap` (5, 0 to 50), and since 0132 `report_hold_child_safety_daily_cap` (5, 0 to 50) | none; staff through the access view                                                                                         |
| `private.arcade_publisher_blocks` (0130)                                               | `profile_id` PK (cascades from `profiles`), `reason` (1 to 1000), `added_by`, `added_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                       | none; staff through the access view; the account's export says since when                                                   |
| `arcade_url_checks.registrable_domain`, `network_facts` (0131)                         | the host's registrable domain (CHECK the domain grammar, `NOT VALID`); the facts the check saw (an object of at most 16 KiB, `NOT VALID`), stored only while `network_lookups` is on                                                                                                                                                                                                                                                                                                                                                           | `registrable_domain`: the owner and staff (column grant); `network_facts`: staff through definers, and the account's export |
| `private.arcade_origin_domains` (0131)                                                 | `origin` PK, `registrable_domain`, `updated_at`; a claimed origin's domain; never pruned                                                                                                                                                                                                                                                                                                                                                                                                                                                       | none                                                                                                                        |
| `private.arcade_domain_facts`, `private.arcade_address_facts` (0131)                   | the checker's cache: per registrable domain the registrar, its IANA id, three dates, statuses and name servers; per address the ASN, holder and prefix; each with `source`, `error` and `fetched_at`. No column for a registrant or a contact. Pruned 180 days after the lookup unless still referred to                                                                                                                                                                                                                                       | none; the checker through `arcade_cached_network_facts` (backend)                                                           |
| `private.arcade_network_denylist` (0131)                                               | `kind` (`asn`, `registrar`), `value`, `action` (`deny`, `flag`), `reason`, `added_by`, `added_at`; a registrar matched without regard to case                                                                                                                                                                                                                                                                                                                                                                                                  | none; staff through the access view                                                                                         |
| `arcade_apps.report_hold_due_at`, `report_hold_kind`, `report_hold_released_at` (0132) | when a due hold applies, what started it (`volume`, `child_safety`), when staff last put the game back                                                                                                                                                                                                                                                                                                                                                                                                                                         | nobody (no grant); staff through the published read; left out of the export                                                 |
| `arcade_apps.hidden_reason` (0132)                                                     | gains `reports`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | as `arcade_apps`                                                                                                            |
| `arcade_app_events.kind` (0132)                                                        | gains `report_hold_capped` and `report_hold_released`, staff-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | staff                                                                                                                       |

**What the owner never reads**, so reviews and reports stay unannounced: `report_check_at`, `rereview_requested_at`, `next_check_at`, a check's `kind` (report, staff and post-approval checks show as `scheduled`; a report's re-check runs at a random moment within 50 minutes), re-review events (the weekly draw's included, and why a re-review waits), reviewer ids and staff notes; since 0132 a report hold until it applies (its columns, its capped and released lines), who reported, and a publisher block's reason. An Arcade app id is never given out again, even after pruning. A terms or consent version changes only together with its text, its build constant and a migration; the console's settings change only `require_staff_passkey`, `min_player_age`, since 0129 `rereview_sample_size`, and since 0130 and 0132 the switches and values above, never `open_publishing_min_terms`.

**Reserved words** are refused in names, slugs and taglines after normalisation:

- "uloggd" in any form;
- "oficial", "official", "verificado", "verified";
- "suporte", "support", "login", "admin", "moderação", "moderator".

The slug `arcade` and the route words are reserved too. "Arcade" as an ordinary word in a game's name is allowed.

**Triggers in 0127**

- **`developer_apps`, BEFORE DELETE**:
  - while the owner's profile exists and the developer app has an Arcade app that is not removed, refuse with `remove_from_arcade_first`;
  - when the profile is gone (the account-deletion cascade), mark the Arcade app removed (`account_deleted`), retire the slug, and delete the grants, which enqueues data events.

  `ON DELETE RESTRICT` would have broken account deletion, which cascades from `profiles` to `developer_apps`.

- **`arcade_grants`, AFTER UPDATE and DELETE**: the data events (5.5).
- **`arcade_releases` and `arcade_listings`, BEFORE UPDATE**: immutability after submission.

### 9.3 Functions

The exact signatures, return shapes and refusal reasons are in `arcade-contract.md`. The groups are:

- **Owner** (`uloggd_authenticated`):
  - `arcade_eligibility`, `enable_arcade_app`, `arcade_owner_view`;
  - `save_arcade_listing`, `set_arcade_listing_media`, `submit_arcade_listing`;
  - `save_arcade_release`, `begin_arcade_url_check`, `submit_arcade_release`, `withdraw_arcade_release`, `set_arcade_live_release`;
  - `remove_arcade_app`.
- **Player** (`uloggd_authenticated`). Each answers only for the caller's own rights.
  - `arcade_frame_policy`, `launch_arcade_app`;
  - `arcade_play_state`, `touch_arcade_play`, `end_arcade_play`;
  - `accept_arcade_notice`, `grant_arcade_scopes`, `read_arcade_player`, `arcade_identity_claims`;
  - `arcade_grants`, `set_arcade_nickname`, `revoke_arcade_grant`, `forget_arcade_grant`.
- **Readers** (`uloggd_anon` and `uloggd_authenticated`): `arcade_directory`, `arcade_app_page`. They read only approved snapshots.
- **Backend** (`uloggd_backend` only):
  - `private.claim_arcade_rechecks`, `private.arcade_check_target`, `private.complete_arcade_url_check`;
  - `private.claim_arcade_data_events`, `private.arcade_data_event_payload`, `private.complete_arcade_data_event`;
  - `private.arcade_owner_contact`, `private.prune_arcade`.

  User input never reaches them except through a pending check or a lease token that a user-callable function created first. The URL a check fetches always comes from the database, never from a request.

- **Staff** (0128, `uloggd_authenticated`, each checking `private.is_moderator()` and, where stated, ADMIN):
  - the queue: `arcade_review_queue`, `arcade_review_item`, `claim_arcade_review`, `release_arcade_review`, `begin_arcade_staff_check`;
  - decisions: `decide_arcade_release`, `decide_arcade_listing`, `decide_arcade_rereview`;
  - apps: `moderate_arcade_app`, `set_arcade_flag`, `arcade_published`;
  - administration: `set_arcade_access`, `set_arcade_host_denylist`, `set_arcade_settings`;
  - reports: `report_arcade_app`, which the reporter calls through the reports route.

  Each staff function writes `moderation_actions`, `arcade_app_events` and the notification in one transaction, and nobody decides on their own app.

- **Added in 0129** (phase 1.5):
  - owner: `arcade_dev_override`, `set_arcade_dev_override`, `clear_arcade_dev_override` (all three, like opening the URL, on an MFA session), and `arcade_owner_summary`, which never raises and answers null for anyone but the owner;
  - player, replaced with the same signatures: `arcade_frame_policy` and `launch_arcade_app` learn the `override` kind; `private.arcade_play_state_json` and `private.arcade_live_play` close an override play once its URL is no longer usable;
  - staff: `arcade_rereview_coverage` and `arcade_check_diff`, read-only, for any MODERATOR or ADMIN; replaced with the same signatures, `claim_arcade_review` and `decide_arcade_rereview` (the different-reviewer rule, 10.2), the queue row, the item and the published game (new keys), and `set_arcade_settings` (`rereview_sample_size`);
  - backend: `private.sample_arcade_rereviews` (the weekly draw, 10.3); replaced, `private.claim_arcade_data_events` and `private.complete_arcade_data_event` (held events, 5.5) and `private.prune_arcade` (5.6).

  The exact signatures, defaults and refusals are in `arcade-contract.md` section 2.

- **Added in 0130 to 0132** (phase 2b):
  - owner: `accept_arcade_terms` (a new terms version, 10 a day) and `claim_arcade_override_lookup` (the development URL route's 60 host lookups an hour); replaced with the same signatures, `arcade_eligibility` and `enable_arcade_app` (open publishing, the block, the app limit), every owner write behind the publisher gate, and saving, submitting and making live a release behind the IDN gate and, from 0131, the network gate;
  - staff: `set_arcade_publisher_block` (0130), `set_arcade_network_denylist` (0131); replaced, `set_arcade_settings` and the settings JSON (0130, 0132), `arcade_access_overview` (blocks, network denylist), `decide_arcade_release` (the network gate on approval), `arcade_review_item` and the queue row (network and publisher cards, 0131), `moderate_arcade_app` (`release_hold`, 0132), and `arcade_published` with a fourth argument, `state_filter` (0132), the three-argument form kept;
  - player: `report_arcade_app` schedules a hold (0132), same signature;
  - backend: `private.arcade_cached_network_facts` (the checker's cache, 0131) and `private.settle_arcade_report_holds` (the worker, 0132); replaced, `private.complete_arcade_url_check` (the registrable domain and the facts) and `private.prune_arcade` (cached facts);
  - triggers: the ban trigger's function, `private.arcade_developer_banned`, denies whole domains (0131);
  - `export_account_data` (0130 adds the block's date; 0132 strips the hold columns).

  Every new helper is closed to all four roles. The exact signatures, defaults and refusals are in `arcade-contract.md` section 2.

### 9.4 Changes to existing objects

- **Notifications** (0128):
  - `actor_id` becomes nullable, and the not-self check becomes `recipient_id IS DISTINCT FROM actor_id`.
  - Arcade notices are inserted without an actor. Kinds: `arcade_release_decided`, `arcade_listing_decided`, `arcade_app_suspended`, `arcade_app_restored`, `arcade_app_hidden`. Each is always delivered: a `notification_preference_enabled` branch returning true.
  - `GET /api/v1/notifications` returns `actor: null` for every system kind, the existing `moderation_*` kinds included.
  - `push-delivery.ts` uses no actor name or avatar for system kinds.
  - The arcade kinds join `SYSTEM` in `push-copy.ts` (BODY lines in three locales), `push-target.ts` (the portal's Arcade page) and the system list in `notification-center.tsx`.
  - Resend emails for these events never name the reviewer.

  The old build's reader left-joins the actor and already maps a missing one to null.

- **`moderation_actions` CHECK** (0128) gains `ARCADE_RELEASE_APPROVED`, `ARCADE_RELEASE_REJECTED`, `ARCADE_LISTING_APPROVED`, `ARCADE_LISTING_REJECTED`, `ARCADE_REREVIEW_PASSED`, `ARCADE_APP_SUSPENDED`, `ARCADE_APP_RESTORED`, `ARCADE_REREVIEW_SCHEDULED`, `ARCADE_FLAG_SET`, `ARCADE_FLAG_CLEARED` and `ARCADE_ACCESS_CHANGED`.
- **Reports and cases**, kind `ARCADE_APP` (0128).
  - SQL, each redefined with the same signature:
    - `private.moderation_report_target` and `private.moderation_case_target` get a branch whose snapshot holds the approved name, slug, live entry URL, status and the developer party;
    - `public.moderation_cases` gets the kind in its whitelist;
    - `public.moderation_case` resolves it in the history;
    - `private.moderation_reason_weight` weighs `SCAM` high.
  - A partial unique index allows one open `ARCADE_APP` report per reporter and app.
  - `public.report_arcade_app(app, reason, details, instance)` derives the target profile from the app, inserts the report, stores the play context (instance, release, origin, latest check), and sets `next_check_at` (at most once per app per hour).
  - The reports route: an `ARCADE_APP` branch that needs no `username`. `SCAM` is accepted only for `ARCADE_APP` in phase 1.
  - TypeScript: `MODERATION_CONTENT_TYPES`, `parseCaseKey`, `cases.ts`, `case-row.tsx`, `report-target.tsx` (an evidence card), `staff-remove.tsx`, `accounts.ts`, `account-panel.tsx`, `types.ts`, `report-reasons.ts` (`SCAM`: icon and three labels), and the documented `on` values in `api-reference.ts`. A grep for `CONTENT_COMMENT` across `src` and `db/migrations` is the checklist.
- **The ban trigger** (0128): an AFTER INSERT/UPDATE trigger on `profile_moderation_state`. When a developer is banned, it writes `arcade_app_events` and adds the exact hosts of their releases to the denylist. Playability already derives from the ban at read time. The moderation action handler also invalidates the developer's Arcade caches.
- **Media**: no new prefix or kind; `media_is_referenced` gains the `arcade_app_media` branch.
- **`export_account_data()`** (0127) covers `developer_apps` and every Arcade table.
- **Request identity** (0126):
  - Better Auth's session gains `passkeyVerified`, set to true by the assurance plugin's after hook on `/passkey/verify-authentication`;
  - `identityTransactionSql` sets `uloggd.passkey_verified`;
  - `AuthUser`, the API identity and `asOwner` carry the flag.
- **`src/proxy.ts`**:
  - `arcade` joins `publicSegments`;
  - the player branch (4.2), which learns the `override` kind in phase 1.5;
  - `/developers/applications/*/arcade` joins `mfaProtected` (since `18361abc` all of `/developers/home` and `/developers/applications` is behind the second factor).
- **`next.config.ts`** (phase 1.5): the site rule also sends `sitePermissionsPolicy()`, the Local Network Access denial (4.2).
- **`apiRoute`**: a new `recentSignIn: true` option refuses an old session with `reauthentication_required`, as the password route does.
- **Phase 2b** (0130 to 0132): `hidden_reason` and the timeline kinds widen (9.2); `REPORT_DISMISSED` audit lines come from `release_hold` too, with `by: "ARCADE_APP_RESTORED"`; the CHECKs widened are added `NOT VALID`, so nothing is scanned. `src/server/health/health-probes.ts` names one object of each of 0130 to 0132 in `PRODUCT_SCHEMA`, so a replica on the 2b build against a database without them answers `down` (9.8).

### 9.5 Routes

Routes are built through the `api-endpoint` skill. The v1 routes are documented in `api-reference.ts`. Request and response shapes are in `arcade-contract.md`.

| Route                                                                                                                                                                                                                             | Auth                                                                                                                       | Purpose                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/arcade/frame-policy`                                                                                                                                                                                                    | session, same-origin                                                                                                       | the origin the proxy pins                                                                                                                                                                   |
| `POST /api/arcade/{launch,heartbeat,end,notice,consent,identity,violation}`, `GET /api/arcade/player`                                                                                                                             | session, same-origin                                                                                                       | the player                                                                                                                                                                                  |
| `POST /api/arcade/recheck`, `POST /api/arcade/deliver-event`                                                                                                                                                                      | `x-arcade-secret` (`timingSafeEqual`), a body of at most 512 bytes, strict zod `{id, token}`, 503 when the secret is unset | the worker only. Reachable from outside like `/api/push/dispatch` and safe the same way: without the secret and a live lease nothing happens, and the URL always comes from the claimed row |
| `GET`/`POST /api/v1/account/apps/{id}/arcade`; `PUT /listing`; `POST /listing/submit`; `POST`/`DELETE /media`; `GET`/`POST /releases`; `PUT /releases/{rid}`; `POST /releases/{rid}/{check,submit,withdraw,live}`; `POST /remove` | `sessionOnly`, MFA in the database; `recentSignIn` on submit, live, listing submit and remove                              | the developer                                                                                                                                                                               |
| `GET`/`PUT`/`DELETE /api/v1/account/apps/{id}/arcade/override` (phase 1.5)                                                                                                                                                        | `sessionOnly`, `noStore`, MFA in the database (and checked by the PUT before its DNS lookup)                               | the owner's development URL (7)                                                                                                                                                             |
| `POST /api/v1/account/arcade/terms` (phase 2b)                                                                                                                                                                                    | `sessionOnly`, `bucket: "write"`, no scope; MFA and the version in the database                                            | accepting a new version of the developer terms (2.2); the route hashes the build's text and refuses a version other than the build's                                                        |
| `GET /api/v1/account/apps`, `GET /api/v1/account/apps/{id}`                                                                                                                                                                       | `sessionOnly`                                                                                                              | each app gains the additive `arcade` member, `ArcadeOwnerSummary` or null (phase 1.5)                                                                                                       |
| `GET /api/v1/account/arcade/grants`; `PATCH`/`DELETE /api/v1/account/arcade/grants/{appId}[?forget=true]`                                                                                                                         | `sessionOnly`                                                                                                              | the player's Settings                                                                                                                                                                       |
| `GET /api/v1/arcade/apps`, `GET /api/v1/arcade/apps/{slug}`                                                                                                                                                                       | public                                                                                                                     | the directory and store pages, read through `serverApi`                                                                                                                                     |
| `GET /api/v1/arcade/jwks`                                                                                                                                                                                                         | public                                                                                                                     | keys                                                                                                                                                                                        |
| `POST /api/v1/reports` with `on: "ARCADE_APP"`                                                                                                                                                                                    | as today                                                                                                                   | reports                                                                                                                                                                                     |
| `/api/moderation` actions `arcade_*`; reads `?arcade=queue\|item\|published\|access`, and since phase 1.5 `coverage` and `diff` (`release`, optional `base` and `head`)                                                           | staff session                                                                                                              | the console                                                                                                                                                                                 |

`GET /api/arcade/frame-policy` and `POST /api/arcade/launch` take the kind `override` (by app id) since phase 1.5; the launch re-validates its URL with `parseOverrideUrl`.

Phase 2b, on the routes that exist:

- **Refusals say why** (0130, 0131). A `url_denied` from the database with DETAIL `idn` or `network` carries the input in HINT; `refusals.ts` sends the why as `detail` and HINT as `field` when it reads as an input's name (`^[a-z0-9_.-]{1,60}$`), so no release route maps fields itself. The static rules' IDN refusals reach `error.detail` the same way (`canonicalUrl` in `route-input.ts`). `/api/moderation` answers its 400s the same way, with `field` from DETAIL for every Arcade input.
- **`PUT .../arcade/override`** claims one of the account's 60 host lookups an hour (`claim_arcade_override_lookup`) in its own transaction before it resolves a public host, which also refuses a block or a ban before any lookup. It replaced the phase 1.5 reasoning that the lookups needed no ceiling while publishers were invited: with open publishing anyone may become an owner.
- **`/api/moderation`** learns `arcade_publisher_block`, `arcade_network_denylist`, `arcade_denylist`'s `scope` (`domain` keeps `*.` plus the host's registrable domain, and the route forgets the cached state of the live games the pattern covers, either scope, on add and on lift), `arcade_app`'s `release_hold` (it forgets the game's cache and mails "back on Arcade" when the game went from hidden to listed and no flag holds it, with staff's reason as the note), the settings' new keys, the published read's `state`, and `GET ?arcade=domain&host=`, the registrable domain and the pattern a whole-domain entry would keep, from the vendored list alone (no database, `no-store`).

### 9.6 Caches and jobs

- **Redis** (`src/features/arcade/server/arcade-cache.ts`, over a small generic client extracted from the catalogue's Redis client):
  - `arcade:frame:live:{slug}` (30 s);
  - `arcade:state:{app_id}` (30 s);
  - `arcade:play:{instance_id}` (10 min): profile, app, frame id, role, slug, the scopes and the last database write; `/api/arcade/end` forgets it.

  Every path that changes playability deletes the app's keys: approval, make-live, listing approval, suspend, restore, flags, hide, relist, remove and ban. A global flag forgets the keys of every game with a live release. Redis is only a cache; on a miss or an outage, the routes read the database. Since phase 2b, a host denylist entry added or lifted (either scope) forgets the keys of every live game under it, and `release_hold` forgets its game's; a game the worker hides for reports keeps its keys until their 30 s run out, because the worker has no Redis client (a launch may still start, and a running frame keep beating, for up to 30 s after the hold applies). A publisher block and a network denylist entry change nothing a player reaches and forget nothing.

- **Process memory** (phase 2b): IANA's RDAP bootstrap map, per process, for 24 h (3.3). A cache: losing it costs one read of IANA's file.

- **The worker**: `src/server/runtime/arcade-worker.js`, modelled on `push-worker.js`. It is gated on `ULOGGD_MAINTENANCE`, and starts only with `DATABASE_URL` and `ARCADE_DISPATCH_SECRET`.
  - Every 60 s it claims due re-checks (`claim_arcade_rechecks(4)`) and posts them to `/api/arcade/recheck` on its own replica, at the internal origin `src/server/runtime/internal-origin.js` finds (`ULOGGD_INTERNAL_ORIGIN`, then `HOSTNAME` unless a wildcard, then the loopbacks), as the push worker now does: Square Cloud binds the process to its hostname, not to `127.0.0.1`.
  - Since phase 2b, right after the re-checks and before the data events, it settles the report holds that are due: `select * from private.settle_arcade_report_holds(10)` on its own `uloggd_backend` pool, every tick. It is once-only work claimed in PostgreSQL: the function's `pg_try_advisory_xact_lock` makes another replica's call at the same moment answer no rows at once, and `FOR KEY SHARE` and `FOR UPDATE ... SKIP LOCKED` skip a game, or its developer's profile, that another transaction holds until the next minute. It never waits, and is safe on every replica and safe to repeat. Its failures are its own, as the draw's: the function missing before 0132 or a timeout logs `[arcade] report holds paused; they will be retried` once per run of failures and leaves the data events, the prune and the draw alone. When it hid games it logs `[arcade] report holds hid N game(s)`, never naming one. It sends no email: the developer gets the database's `arcade_app_hidden` notice (inbox and push).
  - It then claims data events (`claim_arcade_data_events(10)`) and posts them to `/api/arcade/deliver-event`. Only the oldest open event of each player and game is ever claimed, so a developer receives one subject's events in order. Since 0129 an event of a game with no events URL is held, never claimed (5.5).
  - Hourly, it runs `prune_arcade()`.
  - Since phase 1.5, hourly too, after the prune and only on a tick whose claims and prune succeeded, it asks for the weekly re-review draw: `select private.sample_arcade_rereviews() as value`, on its own `uloggd_backend` pool. Every replica asks; the database makes it once per ISO week, through a try-advisory-lock and the week's row in `arcade_rereview_weeks`, both in the draw's own transaction, so a second replica, or a later hour of the same week, gets null. The hour restarts whatever the outcome, so a failing draw (the function missing before 0129, a lock or statement timeout) costs one error an hour and never holds up the claims or the prune. It logs `[arcade] re-reviews for the week of <week>: <n> quarterly, <n> sampled` when it drew, nothing on null, and `[arcade] re-review sampling failed; it will be retried` once per run of failures.
  - It is wired into `server.js`, `package-square.sh` and `verify-deploy-tree.sh`, and gets a row in `horizontal-scaling.md`.
- **Re-check schedule**: each listed app daily, with ±3 h of jitter; reported apps within the hour, at most once per hour.

### 9.7 Environment

- **Runtime secrets** in `production-env.mjs`, `required: false`: `ARCADE_ID_KEYS` and `ARCADE_DISPATCH_SECRET`. Both join `WITHHELD_CREDENTIALS`; the E2E environment generates ephemeral values.
- **E2E only**: `ARCADE_E2E_ORIGINS` and `ARCADE_E2E_HEARTBEAT_SECONDS`. Both are ignored unless `ULOGGD_E2E=1`, which production refuses. Since phase 2b the fixture's hosts are never looked up by the network facts either (3.3).
- **No build-phase variables.** Phase 2b adds no variable of any kind: its switches live in `private.arcade_settings`, and the Public Suffix List is part of the build.

### 9.8 Rolling deploy

0125 to 0128 only add objects, widen CHECKs, make a column nullable, or replace functions with the same signatures. So does 0129 (phase 1.5), whose header says what the build before it does against it.

- **The old build ignores the new objects.** Its notification reader left-joins the actor.
- **Old replicas answer 404** on the new paths during the roll.
- **No `ARCADE_APP` case exists** before the new build ships the report button.
- **The order**:
  1. the prep deploy, with 0126;
  2. 0125, 0127 and 0128;
  3. the phase 1 build;
  4. for phase 1.5, 0129, then its build, one replica at a time.
- **Phase 1.5 during the roll.** A replica still on the phase 1 build answers 404 on the development URL pages and routes, never samples, and makes checks without `script_hashes` ("not recorded" in the diff). Its console shows `same_reviewer` as its generic refusal. A new-build override launch that lands on an old replica gets 400 `fields_invalid` (the old route does not know the kind) until the roll ends. The new build needs 0129 first: its apps list calls `arcade_owner_summary`, and its worker's draw needs `sample_arcade_rereviews` (without it, one logged failure an hour, nothing else).
- **Phase 2b during the roll.** 0130, 0131 and 0132 go first, in that order, then the build, one replica at a time. The 2b build calls functions all three create (`accept_arcade_terms`, `claim_arcade_override_lookup`, `set_arcade_publisher_block`, `set_arcade_network_denylist`, the four-argument `arcade_published`, `settle_arcade_report_holds`), and replica health now enforces the order: `PRODUCT_SCHEMA` names one object of each, so a replica on the new build against a database without them reports `down` (`checks.databaseSchema: false`), and the deploy waits with "down: the database lacks a migration this build needs (db:apply)" for up to 15 minutes before it stops with the other replicas untouched. Against the new database the previous build keeps working: every switch is off, its checker sends neither the registrable domain nor facts (its checks store nulls, and a ban by it finds no domain and denies exact hosts, as before), its console sends the old settings keys only (which still need the passkey), its worker never settles holds (none is scheduled while `report_hold_mode` is `off`), and the new keys of the readers are ignored. A replica still on the previous build reports no `databaseSchema` key, which the deploy reads as no verdict. Its routes refuse every `xn--` host before the database, which changes nothing while `allow_idn` is off.

## 10. Moderation

### 10.1 Console

A fourth view, `arcade`, joins `MODERATION_VIEWS`, with three tabs.

- **Fila**: releases, listing revisions and re-reviews, claimed for 2 h. Each item shows:
  - the URL in ASCII and the latest check;
  - the declared third parties beside the detected origins and known trackers;
  - the capabilities and scopes with their justifications, and the notes, as text;
  - the data events URL;
  - the signals of the latest check, in one column, and since phase 1.5 "O que mudou" (below);
  - listing revisions field by field, old next to new.

  Since phase 1.5:
  - **Re-revisões** opens on the coverage strip (`arcade-coverage.tsx`, reading `?arcade=coverage` on its own): how many eligible games a person reviewed within the quarter, how many come due (77 to 90 days), how many are overdue (over 90 days, or never), and how many wait now; a line on what the last weekly draw scheduled (or that the draw is off); and a fold with the games coming due or overdue, oldest review first.
  - Each re-review row names its source in the meta line (the draw, the quarterly floor, staff, or a provider change), and a row whose live release the viewer approved carries "Você aprovou".
  - A re-review item says why it waits and, for one the draw scheduled, the factors it used; the claim panel applies the different-reviewer rule (10.2) and shows "Exceção: mesma pessoa" on a claim held by the approver alone. A hint asks for a VPN exit other than the last review's.
  - **"O que mudou"** sits between "O lançamento" and "Verificação" in release and re-review items. It compares two checks of the game (`?arcade=diff`): by default the newest against the approval's (else the live release's approval on the same origin, else the submission's, else the previous check), and the reviewer may pick any two of the release's 30 newest checks and the anchors. The difference is computed in the browser (`check-diff-rules.ts`): the gates, the network fingerprint, the provider, each signal list as added and removed items, the entry hash and the script hashes, with headlines sorted danger first (stopped passing, a new tracker, an undeclared or new origin, a form, sensitive fields, ClickFix, a look-alike), then warnings, then success, then neutral changes. Developer values reach it only as capped React text.
  - The timeline marks a re-review the weekly run scheduled as "sorteio" or "cobertura trimestral", for staff only.

  Actions:
  - **Jogar como revisor**: a full load of the review page.
  - **Aprovar**: runs a fresh check, and needs 3 minutes of persona play in this claim.
  - **Recusar**: canned reasons, a note to the developer, and a staff note.

- **Publicados**: the live release, the last check, "Alterado desde a revisão", failing data events and the app's timeline; since phase 1.5 also when the live release was last reviewed, with an overdue pill past the quarter and a waiting pill with the source while a re-review waits, and "O que mudou" after "Lançamento ao vivo". Actions: Verificar agora, Agendar re-revisão, Suspender, Restaurar. The global kill is ADMIN only.
- **Acesso** (ADMIN): publishers, reviewers, the denylist and the settings, which since phase 1.5 include how many games the weekly draw samples ("Por semana", 0 to 10, default 3; a passkey session, like every settings change).

Since phase 2b (0130 to 0132):

- **Publicados** filters by state (a "Estado" select over `ARCADE_PUBLISHED_STATES`: all, hidden by reports, with open reports, suspended). A report hold shows the pill "Escondido por denúncias" in place of "Oculto", or "Ocultação pendente" beside the status while it is only due, then a sentence built from the hold (how many people reported it, over how many hours, and the reason most gave, in the report reasons' words), then "Devolver ao ar" (applied) or "Cancelar ocultação" (due), both `release_hold` on a passkey session. A box, "Descartar todas as denúncias abertas do jogo", sends every open and reviewing report of the game with it, not only those the hold counted. Publicados reads them from the game's case when the action is sent (at most 100) and leaves the box empty, since it shows none of them and each dismissal weighs against its reporter in the next hold (0132); an `ARCADE_APP` case sends its own open reports, which it lists, with the box ticked, and offers no box to a reader who may not decide them. The same pill, sentence and action show in the case, which reads the game once by id to know of the hold, since the case target carries its status but not why it is hidden.
- **The review item** gains two cards (0131). "Rede e domínio": the registrable domain, the host's decoded form only as escaped code points beside the ASCII host, the registrar, the registration date and age, the ASNs with their holders, the network denylist entries matched, and how many other accounts (and how many banned ones) hold something under the domain. The publisher card: invited or not, whether open publishing is on, and the account's age. A queue row says "Rede a conferir" when a network denylist entry matches (one that flags or one that denies), or when an account banned now proved a host under the release's registrable domain (the card's banned count above zero), which marks what comes in under a domain a ban withheld.
- **Acesso** gains publisher blocks (any staff member may block in the database, but the console offers it only here, to ADMINs; lifting is an ADMIN's on a passkey session), the network denylist (an ASN or a registrar, to deny or to flag; adding an entry again with the other action changes it), "Domínio inteiro" on the host denylist (it previews the pattern through `?arcade=domain&host=` 300 ms after typing stops, refuses a host with no registrable domain before sending, and sends scope `domain`), and the 2b settings: the four switches, the app limit, the domain age, the hold mode, threshold, window and both caps, with their ranges from `ARCADE_SETTING_RANGES`. A change that only turns switches off goes through on any ADMIN session; anything else may answer `passkey_required`, which offers signing in again. Open publishing shows as locked until the terms it waits for are published (`arcadeOpenPublishingReady`).
- **The timeline** shows the hold lines staff alone read: `auto_hidden` with reason `reports` (the hold's kind, reporters, hours and top reason), `report_hold_capped` (a cap stopped a hold, at most once a day per kind and game), `report_hold_released` (staff dropped a due hold), and `restored` with `release_hold`.

### 10.2 Review rules and staff safety

- **Named reviewers only**, and nobody reviews their own app.
- **A second pair of eyes for re-reviews** (phase 1.5). Whoever approved the live release may not claim its re-review (`same_reviewer`) while another eligible reviewer exists: a named reviewer who is still MODERATOR or ADMIN, not under a site ban and not the game's developer. Alone, the approver may; the claim and the decision then record `same_reviewer: true` (the item's `claim.same_reviewer`, the decision's event and audit metadata), so the exception can be found. A claim already held is kept when a colleague is named meanwhile. The VPN exit rule (a different exit from the last review) stays a runbook rule.
- **Passkey sessions.** While `require_staff_passkey` is on (the default), these refuse a session that did not sign in with a passkey:
  - `claim_arcade_review`, and every decision that approves (a release, a listing, a re-review that passes);
  - restore, clearing a flag, access and settings changes, and removing a denylist entry (ADMIN only).

  Restrictive actions never wait on a passkey: suspend, set a flag, reject, a re-review that suspends, schedule a re-review, and add a denylist entry (any staff member). A rejection still needs the claim, which needed a passkey. An emergency is never blocked. Every staff function refuses a caller who is not staff with `not_reviewer`.

  Phase 2b keeps the rule. Without a passkey: blocking a publisher, adding a network denylist entry or making a flag a denial (any staff member), and turning a switch off (ADMIN). With one: lifting a block, lifting a network entry or making a denial a flag, releasing a report hold, and any other settings change (each ADMIN, except `release_hold`, any staff member). Dismissing reports with a release needs the passkey because the release does.

- **Flags notify**: an app flag notifies the developer (`arcade_app_suspended` when set, `arcade_app_restored` when cleared); a global flag notifies nobody.
- **How a reviewer plays**:
  - on desktop Chromium, whose site isolation keeps the cross-site frame out of the staff document's process; the review page warns on other browsers;
  - in a fresh guest or incognito window for each review, so no earlier service worker or storage applies;
  - through a VPN with rotating exits, never from a home connection;
  - with a fresh persona for each claim: a generated nickname and a new pairwise id, never the staff account.
- **The checklist**, stored on `arcade_reviews`:
  - the game plays as described, and the rating is honest;
  - no login, credential, 2FA or payment forms, drawn on a canvas included;
  - no ClickFix-style instructions;
  - no loot boxes, ads, trackers, session replay or fingerprinting;
  - no user-to-user free text, voice, video or content exchange;
  - every capability, scope and third party is justified;
  - the privacy policy, controller and data events URL work;
  - no deceptive use of trademarks or of uloggd's identity, and no unlicensed IP.

  Any credential or 2FA prompt inside a pending game means rejection and a flag.

- **Canned reasons**: `credential_or_payment_form`, `clickfix_or_install`, `loot_box_or_paid_random`, `ads_tracking_or_fingerprinting`, `user_chat_or_ugc`, `undeclared_third_party`, `rating_mismatch`, `sexual_content`, `child_safety`, `impersonation_or_uloggd_lookalike`, `unlicensed_ip`, `broken_or_not_as_described`, `privacy_policy_or_controller_missing`, `scope_or_capability_unjustified`, `other`.
- **Developers never learn who reviewed them**: the notifications, pushes and emails carry no reviewer.

### 10.3 Re-checks and re-reviews

- **Two invariant failures at least an hour apart** (proof, redirect or framing) hide the app (`invariant`). A passing check re-lists it. A check never re-lists a game hidden for `reports` (10.4), nor does a re-review or making a release live.
- **A ban's withheld domain** (0131) schedules a covert re-review of the other accounts' live games under that domain, source `domain_withheld` (8.1), shown in the queue's meta line like the draw's.
- **A provider change together with an SPKI change** hides the app (`provider_change`) until a re-review passes.
- **Hash changes** show "Alterado desde a revisão". They are signals only, since a site can serve the checker the reviewed bytes. `changed_since_approval` compares the entry document's hash with the approval's, and stays entry-only. In "O que mudou" the same change reads "Alterado desde a revisão" when the base is the approval's check and "Página mudou" against any other check, and an unchanged hash carries "inalterado para o verificador".
- **Script hashes** (phase 1.5, 3.3) are a signal of the same kind: a game bundle changed behind an unchanged entry page shows in the diff as a script change. Nothing hides or flags a game on them.
- **Re-reviews** are scheduled by hand, by a provider change, and since phase 1.5 by the weekly draw, and taken by a different reviewer on a different exit. They are never announced: the owner's view and export leave out re-review events, and show report, staff and post-approval checks as `scheduled`. A passed re-review certifies the reviewer's own `staff` or `approval` check run since the claim; the release's approved check, hash and fingerprint move only when the pass answers a provider change.
- **The weekly draw** (phase 1.5, `private.sample_arcade_rereviews`, asked for hourly by the worker, 9.6):
  - **Eligible**: a listed game that is playable as far as the game goes (`arcade_live_ready`) and whose developer is not banned. Suspended, hidden, flagged, draft and removed games are not; a global kill changes nothing here.
  - **Last review**: the live release's approval or its latest approving or passing review, whichever is newer; none counts as overdue.
  - **The floor**: every eligible game last reviewed 77 days ago or more, or never, is scheduled as `quarterly`, whatever the sample size, so no game goes a quarter (90 days) without a review. 77 is a constant, never a setting.
  - **The sample**: up to `rereview_sample_size` (default 3, 0 to 10) games last reviewed 7 to 76 days ago are drawn as `sample`, with probability in proportion to their weight (Efraimidis-Spirakis: the smallest `-ln(u) / weight`). A game reviewed in the last 7 days is never drawn, nor one already waiting.
  - **The weight** is `(1 + ln(1 + players)) x (1 + 2 x min(hashes, 5)) x (0.25 + min(days, 77) / 77)`: distinct live players of the last 28 days, entry hashes the checks of the live release saw since the last review that no review vouched for, and days since the last review. Each factor is at least a quarter, so a quiet game is still drawn now and then. The weights live only in the migration and are not published to developers: a weight they could compute is one they could game.
  - **Once a week**: the ISO week (its Monday, in UTC) is the key. A try-advisory-lock and the week's row, inserted first in the same transaction, make it once-only across replicas; the row then records what was eligible and what was scheduled, with each pick's factors, and is the coverage strip's history.
  - **Covert**, as a re-review asked for by hand: `rereview_requested_at` and a staff-only `rereview_scheduled` event with no actor and the draw's factors; no notification, email or audit line, and no `updated_at` or `next_check_at` moved. A game is scheduled only if it is still listed with the same live release and nothing waiting.
- **Mystery-shopper plays**, weekly, from an ordinary account on an ordinary network (the runbook).

### 10.4 Reports

- **`ARCADE_APP` cases** come from the player bar and the store page, with the play context attached.
- **Priority**: `CHILD_SAFETY` is critical, and `SCAM` weighs 90, always high, right after the critical reasons. `SEXUAL_CONTENT` keeps its site-wide weight (50), because the weight is shared by every kind of report.
- **Each report triggers a re-check**, at most one per app per hour.
- **Signed-out visitors** get the contact address.

**Report holds** (phase 2b, 0132, behind `report_hold_mode`, off). The reports against a game can take it off the air until a person looks, which answers a scam or a child safety report found at night faster than staff can, and is bounded so a brigade cannot use it to take down games at will.

- **What counts.** A report counts while it is open or under review, filed within `report_hold_window_hours` (24) and after staff last released a hold of the game, by an account at least 7 days old with a verified email, not banned and not the game's developer.
- **Its weight** is a base (1 when the reporter played the game for 30 active seconds in the 7 days before reporting, else 0.5, as a report from the store page or after a glance), times the reporter's record across every kind of content (0 when at least three of their reports were dismissed and more than were upheld; 1.5 when at least two were upheld and at least twice as many as were dismissed; else 1), times the reason (`SCAM` and `CHILD_SAFETY` 1.5, `SPAM` and `OTHER` 0.5, the rest 1).
- **Two kinds of hold.** `child_safety` (mode `child_safety` or `all`): one counting `CHILD_SAFETY` report from somebody who played the game (base 1) and whose record is not poor (at least 1). `volume` (mode `all`): the weights reach `report_hold_threshold` (3.0), from at least two people with a weight above 0, and staff have not released a hold of the game in the last 7 days. A child safety hold has no such immunity. One reporter starts at most one child safety hold in 24 hours: a `CHILD_SAFETY` report counts towards one only when its reporter is not among those whose reports started another in that time (the hold's `auto_hidden` line keeps their report ids, `child_safety_reports`), and it still weighs towards a volume hold; when one reporter's two games are due, the first the worker settles is held and the other dropped.
- **Which games.** One with a live release that is listed, or hidden only by its own failing checks (the hold then keeps it hidden after the site recovers). Not a suspended game, one hidden for a provider change or for reports already, or a draft. A flagged game or a banned developer's can still be held, which changes nothing for players, who cannot reach it anyway.
- **Caps.** Each kind has its own cap over a rolling 24 hours, across all games (`report_hold_daily_cap` and `report_hold_child_safety_daily_cap`, 5 each), counted from the `auto_hidden` lines, so a day of volume holds never uses up the room a child safety report needs. A hold a cap stops writes a staff-only `report_hold_capped` line, at most once a day per game and kind, so staff know auto-hide stopped for it. Since a cap is cheap to fill on purpose (five trusted accounts fill child safety's, one hold a day each; two the volume cap's; `docs/operations/arcade.md`), the published page and the access view also carry each cap's standing (`report_holds`: the mode and, per kind, holds used, the cap, whether it is full, when the next hold fits, how many games a full cap stopped and when it last did), for Publicados and Acesso to show without opening a game. The console says it only while the mode is on and a kind in force (child safety under `child_safety`, both under `all`) is full or left a reported game up in the last 24 hours: Publicados as a pill at the end of its toolbar's filter row with the details in a popover, Acesso as a box at the top of the report holds card, each kind with a pill ("Limite cheio", "Limite em 0" or "Com vaga"), when it has room again, and how many games it left up with the latest one's time (`stopped_at` is the newest, not the first). A kind the mode leaves off is not said, since it hides nothing, and fullness is read again against the clock, so a `room_at` that passes while the page is open stops reading as full.
- **When.** `report_arcade_app` decides under the app's lock, and when a hold is reached it is due at a random moment 1 to 10 minutes ahead, so its moment points at no report; nothing the developer reads moves meanwhile. The Arcade worker settles due holds every minute (9.6): weighed again, a hold still reached and within its cap hides the game (`hidden_reason` `reports`, an `auto_hidden` line with the kind, the number of reporters, the hours and the most common reason, and the developer's actor-less `arcade_app_hidden`); one no longer reached (reports dismissed, the switch turned off, the game suspended or hidden otherwise meanwhile) is dropped. Reports filed while a hold is due are weighed at that settle.
- **Coming back.** Only staff put the game back, with `release_hold` on a passkey session (10.1): an applied hold relists the game (re-checked within the minute; `arcade_app_restored` when it is live-ready, and the "back on Arcade" email with staff's reason as the note), a due one is dropped quietly; the reports named are dismissed, the reports filed before stop counting, and the volume hold cannot apply again for 7 days. A suspension or a restore also drops a due hold. A hold on a game hidden for failing checks replaces that reason with `reports`; releasing it relists the game, keeps `first_failure_at` and asks for a re-check within the minute, so a site still broken is hidden again.
- **What the developer sees.** Nothing while a hold is due. Once applied, the owner view's notice says `hidden` with `reports`, the portal says the game is off the air while moderation reviews reports and that every automatic hide is reviewed by a person, and the inbox and push carry `arcade_app_hidden`; the worker sends no email for the hide (14). Never who reported, how many, or the numbers above: like the re-review weights, the developer docs give the criteria without them, because a number developers can compute is one they can game.

### 10.5 Kill switch

One transaction sets the status or flag and writes the audit and the notification. The request then deletes the Redis keys. After that:

- launches and identity tokens are refused at once;
- new player documents get `frame-src 'none'`;
- running frames get CLOSE 4010 within 60 s, unless the game blocks the main thread.

A site ban does the same for the developer's games, and denylists their hosts and, since 0131, their registrable domains, unless another account keeps a game under one (8.1). Their site keeps existing; uloggd stops framing it.

### 10.6 Takedown runbook (`docs/operations/arcade.md`)

- **Targets**:
  - `CHILD_SAFETY`: immediate suspension, within 1 h while staff are online;
  - `SCAM`: the same day;
  - everything else: 2 business days.
- **Preserving evidence**: the case, the latest `arcade_url_checks` rows and the app's timeline; since 0129 the approved check of the live and previous live release outlives the 180 days, so what was approved can be shown beside what is served now. Never download or collect abusive images.
- **CSAM** is reported to SaferNet and to the Polícia Federal.
- **Copyright**: notices arrive at the contact address. Unlicensed IP is a refusal reason.
- **The terms**: account termination for cloaking, behaviour switches, and abuse of minors.

## 11. Code and documents

| Path                                                                                                                                           | Contents                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/arcade-sdk/`                                                                                                                         | the SDK, its tests' fixtures and the template                                                                                                                                                             |
| `packages/arcade-sdk/examples/` (phase 1.5)                                                                                                    | the Python, Go and C# verifiers with their endpoints and conformance runners; MIT, never published (6.4)                                                                                                  |
| `scripts/testing/arcade-verifier-scenarios.mts`, `scripts/testing/arcade-verifier-conformance.mts` (phase 1.5)                                 | the scenarios the Node verifier answers, and `npm run arcade-sdk:examples`, which runs each language against them                                                                                         |
| `src/features/docs/docs-links.ts` (phase 1.5)                                                                                                  | `docsHref` and `arcadeGuideHref`: every link from the site into the docs, held against the pages and anchors on disk by a unit test                                                                       |
| `src/features/developers/components/developers-landing.tsx` (phase 1.5)                                                                        | the public `/developers` landing, API and Arcade                                                                                                                                                          |
| `src/features/arcade/`                                                                                                                         | `url-rules.ts`, `scopes.ts`, `contracts.ts`, `arcade-links.ts`; `bridge/`; `components/`; `server/` (readers, `url-check.ts`, `html-signals.ts`, `identity-keys.ts`, `arcade-cache.ts`, `arcade-mail.ts`) |
| `src/server/net/public-fetch.ts`                                                                                                               | the SSRF-safe fetcher                                                                                                                                                                                     |
| `src/shared/security/content-security-policy.ts`                                                                                               | the CSP, Permissions-Policy and COOP builder                                                                                                                                                              |
| `src/app/[lang]/(platform)/arcade/`, `src/app/[lang]/(player)/`                                                                                | pages                                                                                                                                                                                                     |
| `src/app/[lang]/developers/(portal)/applications/[id]/arcade/`                                                                                 | the portal section                                                                                                                                                                                        |
| `src/app/api/arcade/*`, `src/app/api/v1/arcade/*`, `src/app/api/v1/account/apps/[id]/arcade/*`, `src/app/api/v1/account/arcade/*`              | routes                                                                                                                                                                                                    |
| `src/server/runtime/arcade-worker.js`                                                                                                          | the worker                                                                                                                                                                                                |
| `scripts/arcade/generate-identity-key.mjs`, `scripts/testing/arcade-fixture-server.ts`                                                         | the owner's key script; the E2E fixture origins                                                                                                                                                           |
| `content/docs/arcade/`                                                                                                                         | developer docs, a third root in `DOCS_SECTIONS`                                                                                                                                                           |
| `src/shared/security/idn.ts` (phase 2b)                                                                                                        | the IDN label rules, Punycode decoding and the confusable fold (3.1), pure, shared by the URL rules and the CSP builder                                                                                   |
| `src/server/net/registrable-domain.ts`, `src/server/net/public-suffix-data.ts`, `scripts/maintenance/update-public-suffix-list.mjs` (phase 2b) | registrable domains from the vendored Public Suffix List, the generated list, and `npm run psl:update` (0.4)                                                                                              |
| `src/server/net/rdap.ts`, `src/server/net/asn.ts`, `src/features/arcade/server/network-facts.ts` (phase 2b)                                    | RDAP and RIPEstat lookups through `publicFetch`, and the checker's network facts with their cache (3.3)                                                                                                   |
| `docs/legal/arcade-phase-2-drafts.md` (phase 2b)                                                                                               | the legal texts each phase 2 switch waits for, for counsel; nothing in it is live                                                                                                                         |

**Developer docs**, in three locales:

- overview and quick start;
- hosting: the URL rules, one origin per game, the proof file, `frame-ancestors`, immutable deployment URLs;
- the frame environment: the sandbox, `allow`, partitioned storage, cookies, nested frames, no popups, fullscreen, pointer lock;
- the SDK reference;
- identity: Node verification and a language-neutral spec, the JWKS, the current public keys and the rotation calendar;
- data events;
- testing;
- the review policy, with the ECA rules and canned reasons;
- privacy duties;
- engines;
- since phase 1.5, verifying in other languages (`arcade/verifiers`, after identity): the data event token, the refusal codes in the order the SDK gives them, and what to check when using a JWT library. A language's copy-ready section is published only after its runner passed the harness on a real toolchain; none has yet (13), so the page carries the language-neutral rules alone.

Phase 1.5 decisions about the docs:

- **Stable anchors.** Headings that the site links to are written `## Title [#id]`, with the same id in all three locales, so one link serves the three. Every link from the site into the docs goes through `docsHref` or `arcadeGuideHref` (`src/features/docs/docs-links.ts`), and `tests/unit/features/docs/docs-links.test.mts` fails on a page or anchor that does not exist. Each Arcade page of the portal links its guide, and a failed check gate links how to fix it.
- **The quick start** uses `npm create vite` plus `npm install @uloggd/arcade-sdk`, not the template package, which nobody can install: there is no `@uloggd/create-arcade` yet, and the template stays in the repository as a reference.
- **The landing** (`/developers`) and the footer present Arcade beside the API (2.2). The landing's Arcade docs tiles (`ARCADE_DOCS_TILES`) follow `DOCS_ARCADE` and each page's front-matter title and icon; a unit test holds them together, so a new Arcade page or a renamed one updates the tiles in the same change.
- **Invitations**: the docs index and the portal's not-allowlisted criterion point to the About page's contact; the landing only says publishing is invite-only.

**Documents updated in the same change**:

- this file;
- `docs/operations/arcade.md`: keys, Cloudflare rules, the phase 0 matrix, re-checks, kill, takedown, mystery shopper and the reviewer setup;
- `project-structure.md`, with `packages/`;
- `horizontal-scaling.md`;
- `CLAUDE.md` and `.claude/agents`: `platform-engineer` owns the SDK, the fetcher, the worker and the security headers;
- the `local-test-stack` skill: the fixture server, its ports and the E2E variables.

Phase 1.5 updated this file, `arcade-contract.md` (sections 1 to 5 and 7), `database.md`, `docs/operations/arcade.md`, `horizontal-scaling.md`, `project-structure.md`, `public-api.md`, `local-ci-and-deploy.md` and `frontend-styling.md`.

Phase 2b updated this file, `arcade-contract.md` (sections 1 to 4), `database.md`, `docs/operations/arcade.md` (the opening checklist and the runbooks), `horizontal-scaling.md`, `local-ci-and-deploy.md` (the deploy's wait on a missing migration), `docs/README.md`, the developer docs (`content/docs/arcade`: who can publish, international names, the network checks, report holds and new terms, all in three languages and with the switches' state; the open publishing wording waits for 2i) and the API reference (`content/docs/resources/arcade*.mdx`: the terms route and the new refusals).

## 12. Tests

**`tests/db`**

- **Eligibility**: each criterion, under 18 included.
- **Slugs**: the pattern, reserved words, retired slugs.
- **Immutability** of releases and listings after submission.
- **Origins**: the CHECK refuses uloggd, `*`, `;`, `,`, uppercase and bad ports; one app per origin, with claim on proof and hand-over.
- **Checks**:
  - completed only by the backend, with the token, once, within the window;
  - backend functions refused to `uloggd_authenticated`;
  - submit needs a fresh passing check of that release.
- **Make-live** is refused without a fresh check, after 90 days, on a provider change, or for an older rollback.
- **Approval** is refused without a passkey session, without the claim, without 180 s of that reviewer's persona play, to the app's owner, to anyone outside the named reviewers, and on a stale or failing check.
- **Flags**: a global flag is refused to a non-admin; clearing a flag without a passkey is refused; suspension works without one.
- **Launch** refusals: the age in every mode, a missing birth date, a suspended caller, an unplayable app, a banned developer, a flag, the rate limit.
- **Identity claims** only for one's own recent play with `identify`, and the persona's `sub` for reviewers.
- **Grants**: grants and notices are private; the consent version is stored; the nickname rules hold.
- **Data events** are enqueued on revoke, forget, nickname change and account deletion; the lease rules hold.
- **Developer apps**: a direct delete is refused until removal; account deletion marks the app removed and keeps the evidence.
- **Auto-hide** and re-listing; provider and key change.
- **Notifications** have no actor for system kinds, and the not-self check still holds.
- **`report_arcade_app`**: one open report per reporter, and the capped re-check.
- **Export and pruning**: the export covers developer apps and Arcade rows; pruning keeps the retention.

**Unit**

- **The URL rules**: every character listed in 3.1, numeric IPv4, IPv6, credentials, ports, uloggd look-alikes (confusables and hyphens), a trailing dot, IDN, encoded slashes, a query, host rewriting on parse, and loopback outside E2E.
- **The fetcher**: each private range, IPv4-mapped, NAT64, 6to4, Teredo, mixed DNS answers, `all: true`, no redirect followed, the caps and the timeout.
- **Signal extraction** stays linear on adversarial input.
- **The CSP builder**:
  - one `frame-src`, never `'self'`, and `'none'` on a bad origin;
  - the `next.config` source excludes exactly the three player paths.
- **The proxy branch**:
  - a dotted path gives 404;
  - signed out redirects to login;
  - E2E without a cookie still gets the headers;
  - an incoming pinned header is stripped.
- **`verifyIdentityToken` and `verifyEventToken`** refuse:
  - `alg: none`, and HS256 keyed with the public key;
  - the `jku`, `jwk`, `x5u`, `x5c` and `crit` headers, and DER signatures;
  - a wrong `aud`, `typ`, `iss` or nonce;
  - an expired token, and an `iat` too old;
  - an unknown `kid`, the mock issuer, and test mode when refused.

  The JWKS cache cap holds, and the signer and verifier round-trip.

- **The transport and bridge**:
  - source and origin checks, and floods;
  - the 64 KiB, nonce, pending and rate limits;
  - window messages ignored after the handshake;
  - the sandbox and `allow` intersection, and the `src` origin assertion;
  - parity between the SDK and the host's zod schemas.
- **Grep tests**: no `srcdoc` or `about:blank` in `src/features/arcade`; no `next/link`, `router.push` or `router.replace` to the player paths.
- **Guards**:
  - the test guard withholds `ARCADE_ID_KEYS` and `ARCADE_DISPATCH_SECRET`;
  - every Arcade v1 route refuses a key, and the `recentSignIn` routes refuse an old session;
  - the notifications route and push delivery drop the actor for system kinds.

**Playwright** (Chromium, `ULOGGD_E2E=1`, one spec at a time)

`scripts/testing/arcade-fixture-server.ts` serves two origins:

- **the developer**, at `http://arcade-fixture.localhost:3201`, with a backend that verifies tokens against the JWKS and records data events;
- **an attacker**, at `http://arcade-evil.localhost:3202`.

Both are cross-site to `localhost:3100`. A control endpoint switches the fixture's behaviour.

- **Security specs**:
  - the full path to a verified token;
  - covered until the handshake, and a page with no handshake stays covered;
  - an approved game that later answers 302 to the attacker is never visible;
  - self-navigation and reload unmount;
  - a message flood and a wrong `frame_id`;
  - `window.open`, `top.location`, `alert` and in-frame fullscreen fail;
  - a nested uloggd frame is signed out, and the game cannot frame uloggd;
  - the document has exactly one CSP header, with `frame-src` equal to the origin;
  - a dotted slug answers 404, and a render without the pinned header mounts no frame;
  - a soft navigation to the player heals, and leaving through a root component reloads;
  - a player page opened by `window.open` from the fixture has `opener === null`, and the fixture cannot navigate it;
  - a bfcache restore reloads;
  - a kill lands within 60 s, with the shortened heartbeat.
- **Flow specs**:
  - the publisher's path in the portal;
  - a reviewer with a passkey session approves after 3 minutes of persona play, on a test clock; a TOTP-only session is refused;
  - make live, the store page, the notice, consent with a generated nickname, and the fixture verifies the token;
  - Revogar delivers a `grant_revoked` event the fixture verifies, and Esquecer gives a new `sub`;
  - an age refusal, "Entrar para jogar", the test-mode bar;
  - a report from the player bar creates an `ARCADE_APP` case;
  - each at 375 px and on desktop.

`browser-qa` takes phone and desktop screenshots in three locales.

**Added in phase 1.5**

- **`tests/db`**:
  - `arcade-overrides`: only the owner sets, reads and clears a development URL, each on an MFA session; a banned owner, an unplayable or removed game and a base release that is not open are refused; the origin grammar; another account's origin refused, the owner's other game's not, nothing claimed; twenty saves a day, clearing never limited, each save renewing the 24 hours; the frame policy and the launch for the owner alone while it lasts; live, test and review launches keep their release's origin; the launch limit and the age rules; a running play closes, and loses its identity, once the URL stops being usable; a seeded tunnel host runs until staff deny it; the ban trigger, the export, account deletion and the prune.
  - `arcade-rereview-sampling`: the candidates' factors and eligibility; every game at the floor scheduled at any sample size; exactly the sample size drawn among games reviewed 7 to 76 days ago, never one waiting; the weights; once a week, a second run and a second replica answering null; covertness; the sampler backend only and the draw callable by nobody; what staff read; the setting, ADMIN on a passkey session, 0 to 10.
  - `arcade-rereview-rotation`: the approver refused while another named moderator could take it; who does not count as another reviewer; a claim already held survives a colleague's arrival; a live release without an approving review restricts nobody; `own_app` and `passkey_required` come first; the rule follows the live release.
  - `arcade-check-diff`: staff only, no claim or passkey; the default pairs; the history of 30 plus the anchors; a side's raw fields; the prune keeps the approved check past 180 days.
  - `arcade-owner-summary`: the owner's alone (null for anyone else, no Arcade app, no account); the counts; held events in the summary and the owner view.
  - `arcade-data-events`: an event of a game with no events URL waits unleased and gets its week once a URL exists; the prune drops a held event after 30 days.
- **Unit**: `parseOverrideUrl`; the override CSP, the Permissions-Policy for loopback and https, the site LNA denial and Next's matcher over the four player paths; the proxy branch for `override` (404 above the loading boundary for anyone but the owner, the pinned origin, the site's own hostname refused); the bridge's development mode and `frameAllowFor`; the override routes refusing keys, the launch's re-validation and the DNS mapping; the `coverage` and `diff` reads; the `same_reviewer` reason; the settings bounds; the apps `arcade` member; the worker's hourly draw and its isolation from the claims; script hashes in the checker and the collector; the SDK manifest and dist (CommonJS, the IIFE in a vm, sizes, reproducibility); the verifier scenarios against the Node verifier; the check diff's rules and rendering; the next step; the portal, the override page and the player's override bar and covers; the links (no soft navigation to the override player); the footer, the SEO fallback image, the landing, the Arcade docs and `docs-links`.
- **Playwright**: `arcade-override.spec.ts` (the owner saves a URL on a draft base release and the rules refuse what is not theirs; Abrir no uloggd loads its own document and the game hands over a test-mode token; anyone else gets a 404 that frames nothing; the live and test pages keep their origins; the page at 375 px and on desktop; Remover closes the running game at its next heartbeat), with a third fixture origin, `http://arcade-dev.localhost:3203`, that has no proof file and is not in `ARCADE_E2E_ORIGINS`; `arcade-check-diff.spec.ts`; a new serial test in `arcade-staff-flows.spec.ts`; `developers-landing.spec.ts`; and new cases in `developer-portal`, `api-v1` and `share-cards`. Chrome's Local Network Access prompt and mixed content cannot be tested in E2E: they are a manual check after the deploy (`docs/operations/arcade.md`).
- **Harness**: `npm run arcade-sdk:examples`, with `--require=<language>` for the toolchains installed.

**Added in phase 2b**

- **`tests/db`**:
  - `arcade-open-publishing`: the switches (an ADMIN moves them, a passkey only to turn one on) and `terms_not_ready` until the terms counsel approved are published; open publishing up to the limit for an account that is not invited, none for an invited one; open publishing turned off again refusing that account's submissions and go-lives, never its drafts or live games; publisher blocks (any staff member adds one, an ADMIN on a passkey session lifts it, and it stops every write towards publishing); a new terms version accepted before anything is submitted or made live, and never asked before saving; the override lookups, 60 an hour, refused as the save would be.
  - `arcade-idn`: the RFC 3492 samples decoded as the interface decodes them; the fold and the skeleton read as the interface reads them (the fold only where case does not depend on the ctype); the host CHECK takes a label that decodes and does not read as uloggd, and never fewer than the interface; `allow_idn` off refuses a release's internationalized host, and the development URL never takes one.
  - `arcade-network`: a check keeps its registrable domain, and the facts only while lookups are on; a result without the new keys completes as before; the owner reads the domain, never the facts; the tables closed to every role and the cache the backend's; the network denylist's rights; a denial refusing submit, make-live and approval while a flag refuses nothing; a young domain refusing only an account that is not invited, and only when its age is known; the review and queue cards; a ban's denied and withheld domains with their re-reviews; a removed game's claim no longer withholding a domain, and the queue marking what comes in under a withheld one while the ban lasts; the prune of cached facts.
  - `arcade-report-holds`: off until an ADMIN turns them on, and due minutes after the report that reached one; a report's weight; the volume threshold from two people at least; one trusted child safety report; one child safety hold a day per reporter, their next report still weighing towards a volume hold; the caps per kind, the line that says one stopped a hold, and each cap's standing on the published page and the access view; a game hidden for reports off the directory, the store page and launches and closed at its heartbeat, while its owner tests it and a reviewer opens it; the developer never seeing a hold before it applies; `release_hold` (a passkey, the reports dismissed, the developer told, 7 days before a volume hold again); suspend and restore dropping a due hold; the published filter; the child safety cap; one settle at a time, a locked game waiting for the next run; and a replay of the file's locks against requests caught halfway in both orders.
  - `replica-health`: each `PRODUCT_SCHEMA` object is created by its own migration and no earlier one, and the probe answers true on the local database.
  - Pinned shapes extended on purpose in `arcade-eligibility`, `arcade-readers-export`, `arcade-releases`, `arcade-rechecks`, `arcade-staff-apps`, `arcade-staff-review`, `arcade-notifications` and `arcade-reports`.
- **Unit**: the IDN label rules and the fold against the newest migration's table (`idn`); the URL rules' IDN refusals and details; the CSP builder pinning `xn--` only under the rules; the page signal's sliced fold; `ascii-display` (no Arcade component but the staff network card decodes a host); `registrable-domain` and the vendored list's shape; `rdap` and `asn` with fake fetches (what is read and never read, caps, deadlines, error codes, the bootstrap's cache and retry); `network-facts` (the cache's use, the budget, the fallback to an older answer, the E2E skip, never throwing) and the checker sending both keys; the terms, override and moderation routes (`arcade-routes`, with the lookup claim first); the contracts' schemas, ranges and restrictive rule; the console and portal renders, including holds, blocks and the terms dialog; the next step for `hidden_reports`; the worker's settle step and its isolation; replica health and the deploy's wait lines; the docs (`arcade-docs`: every `url_denied` detail named on the hosting page, and no number in the report holds section).
- **Playwright**: `arcade-open-publishing.spec.ts` (with open publishing on, an account nobody invited enables Arcade up to the limit; a blocked account reads why and cannot enable; terms that changed are accepted again from the overview), `arcade-report-hold.spec.ts` (trusted reporters hide a live game by a settle the spec runs in the database, since `e2e:serve` runs no worker; its play closes with 4010; "Devolver ao ar" puts it back; run alone, since it hides the shared fixture game for about a minute), new cases in `arcade-staff-flows.spec.ts` (Acesso: open publishing waiting for its terms and the passkey rule for switches, publisher blocks, the whole-domain preview and the network denylist) and `api-v1.spec.ts` (eligibility's new members; the terms route answering, refusing a stale version, a client's hash and a key), and `developer-portal.spec.ts` reading the terms version from the build. The settings these specs change go through `withArcadeSettings` (`tests/e2e/fixtures/arcade.ts`), which holds an advisory lock for the whole run and restores the old values.

## 13. Phases

**Phase 0 (days; mostly the owner)**

- **The prep deploy**:
  - the CSP builder and the site-wide `frame-src`;
  - `/api` made unframeable;
  - COOP on the auth pages;
  - 0126 and the passkey session flag.
- **The owner's setup**:
  - `ARCADE_ID_KEYS` and `ARCADE_DISPATCH_SECRET` on both replicas;
  - the Cloudflare rules (the JWKS skip, the player paths, HSTS);
  - npm org 2FA and the placeholder packages;
  - reviewer passkeys and VPN;
  - drafts of the terms and policies, sent to counsel.
- **The browser matrix**, in Chromium, Firefox and Safari, recorded in `docs/operations/arcade.md`:
  - whether the parent's `frame-src` blocks child-initiated navigation and redirects;
  - where violation events land, and load events on blocked frames;
  - `MessagePort` close support;
  - how the `next.config` and proxy headers merge;
  - Local Network Access;
  - external protocol launches from the frame;
  - `history.back()` from a sandboxed frame;
  - sandboxed downloads in Safari, and picture-in-picture;
  - third-party cookie behaviour;
  - that `localhost:3100` session cookies never reach `arcade-fixture.localhost`;
  - the iOS manual list.

**Phase 1: public Arcade, invite-only publishers (about 5 weeks).** Its acceptance criteria close `arcade-contract.md`.

**Phase 1.5 (about 2 weeks)**: built on `18361abc` with 0129, uncommitted and not deployed when this was written (2026-10-14).

- the URL override, tunnels and Local Network Access: built (7);
- the Python, Go and C# examples: written with the conformance harness.
  - **Python is proven.** On 2026-10-14 the harness (`npm run arcade-sdk:examples`) passed for Python, 44 scenarios and 440 steps against the Node verifier, with Python 3.14 and `cryptography` 46.0.7 in an isolated venv the owner allowed (the harness takes the venv's interpreter from `ARCADE_EXAMPLES_PYTHON`). The verifiers page publishes it, and `tests/unit/features/docs/arcade-docs.test.mts` pins the published set.
  - **Go and C# are not proven.** Go and .NET are not installed on the workstation, so both skip, and the page publishes neither. They wait for the owner's decision on those toolchains (Go 1.22 or newer, a .NET 8 SDK); each is published once `npm run arcade-sdk:examples -- --require=<language>` passes. `.github/workflows/checks.yml` also runs the step, and its runners have Go and .NET, so the first build of those two may happen there;
- the CJS and IIFE builds: SDK 0.2.0, to be published by the owner before the deploy that carries the docs;
- weighted re-review sampling with quarterly coverage, and the different-reviewer rule: built (10.2, 10.3);
- the origin-diff view: built as "O que mudou", with per-script hashes (10.1, 10.3);
- the developer surfaces: the footer, the `/developers` landing, the Arcade docs' corrections and anchors, the portal's Arcade status, next step and delete refusal (2.2, 11).

Its acceptance criteria are `arcade-contract.md` section 7. Before the deploy: 0129 in production first, the Cloudflare rules for the development URL's player path, and SDK 0.2.0 on npm (`docs/operations/arcade.md`).

**Phase 2 (about 4 weeks)**:

- **Oficial**:
  - IGDB associations through DNS TXT on the game's official website, plus manual evidence, decided by two moderators;
  - `search-catalog-engineer` first adds the website type and first-seen date to the catalogue;
  - "Jogar no Arcade" on game pages, and `arcade_available` badges.
- **Developer tools**: testers, the CLI and the Inspector.
- **SDK**: `profile` (18+ only), `openExternalLink`, `share`, `copyText`, `setOrientationLock`, achievements.
- **Opening and hardening**:
  - open publishing: two-factor, verified email, 30 days, terms, 18+ (built in 2b, behind its switch);
  - IDN (built in 2b, behind `allow_idn`);
  - RDAP, ASN and registrable-domain denylisting (built in 2b; the lookups behind `network_lookups`);
  - auto-hide by reports (built in 2b as report holds, behind `report_hold_mode`);
  - the grant-status lookup and insights;
  - the bridge in a Worker;
  - report screenshots, never for `CHILD_SAFETY`;
  - a session-less review link, opened in a separate browser profile;
  - the `arcade.read` and `arcade.write` key scopes.

Phase 2 ships in sub-phases, each on its own (2a the catalogue's website history, then 2b to 2i).

**Phase 2b, hardening and publishing controls**: built on the `work/arcade-2b` branch with 0130 to 0132, not deployed when this was written (2026-10-15).

- open publishing behind `open_publishing`, locked until the counsel revision (2i) publishes its terms; the app limit for accounts that are not invited; publisher blocks; terms re-acceptance (0.1, 2.2);
- internationalized hosts behind `allow_idn`, under the IDN label rules, always shown in ASCII (3.1);
- the registrable domain on every check, the RDAP and RIPEstat facts behind `network_lookups`, the network denylist, the minimum domain age, and whole domains on a ban (3.3, 8.1);
- report holds behind `report_hold_mode` (10.4);
- the console's Acesso, Publicados and review cards for all of it (10.1), and the portal's notices (2.2).

Before its deploy: 0130 to 0132 in production first (replica health refuses the build without them, 9.8). Each switch then waits for its legal text and its owner to-dos (`docs/legal/arcade-phase-2-drafts.md`, `docs/operations/arcade.md`, "Opening checklist"). The scope questions the build left to the owner are in 14.

**Phase 3**:

- presence, instances and invites, `friends.read`, leaderboards, Shots, cloud saves;
- COEP and `credentialless` as an opt-in;
- OAuth code plus PKCE under `/api/auth/arcade/*`, if needed.

## 14. Risks and owner to-dos

1. **Review certifies a moment, not a build.** Isolation, detection and revocation are the guarantee.
2. **Players' IPs, and Chrome's third-party cookies, reach developers.** This is disclosed, not prevented.
3. **One header pins the frame.** That is why the policy fails closed per document and a test checks the header.
4. **Browsers may differ** in how they apply `frame-src` to navigations a frame starts itself. Phase 0 verifies it.
5. **Review capacity** depends on the named reviewers, their passkeys and their VPN.
6. **Legal**: the ECA Digital position, the RIPD, the legitimate-interest assessment, the record of processing, and the terms with the ANPD clauses are gates for opening Arcade to the public.
7. **The owner's to-dos** are listed separately, in Portuguese. Agents never publish to npm, set production secrets, or run production commands.
8. **Out of scope**: `spawnd-game-panel.tsx` has no `sandbox`, and delegates `clipboard-read`.
9. **Phase 2b's decisions** (2026-10-15) are recorded in `docs/operations/arcade.md` ("Decided, phase 2b"): chiefly that turning `allow_idn` off, a network denial, a young domain or a publisher block hides no game already live, and that a ban's whole-domain denial can catch a later account on a shared hosting domain the Public Suffix List lacks, until an admin lifts it. The few still open are listed there under "Open decisions, phase 2b".

# Xbox Live account linking

An account links its Xbox account from Settings, Conexões, the way it links
Twitch and Steam. It is a link, not a way to sign in: the uloggd session
stays whatever it was (Better Auth), and the link only records which Xbox
player the account is. The code is in `src/integrations/xbox`, the routes
`src/app/api/xbox/{connect,callback}` and
`src/app/api/v1/account/connections/[service]` (read, sync, disconnect), the
database in `db/migrations/0148_xbox_connection.sql`.

## The flow

It follows Xbox's guide "XBOX services sign-in for title websites"
(docs.xbox.com) and Microsoft's "certificate credentials" page
(learn.microsoft.com).

```mermaid
sequenceDiagram
  participant B as Browser
  participant U as uloggd
  participant M as login.microsoftonline.com
  participant X as Xbox (user.auth, xsts, profile)
  B->>U: GET /api/xbox/connect
  U-->>B: redirect, state and PKCE verifier in httpOnly cookies
  B->>M: authorize (consumers, XboxLive.signin XboxLive.offline_access, S256)
  M-->>B: redirect to /api/xbox/callback?code&state
  B->>U: callback with the cookies
  U->>M: token: code + code_verifier + client_assertion (PS256, certificate)
  M-->>U: access token, refresh token
  U->>X: user/authenticate (RpsTicket d=access token)
  X-->>U: Xbox User Token
  U->>X: xsts/authorize (RelyingParty http://xboxlive.com, RETAIL)
  X-->>U: XSTS token, display claims (uhs, xid)
  U->>X: users/batch/profile/settings for that XUID
  X-->>U: Gamertag, picture
  U->>U: connect_xbox: XUID, Gamertag, sealed refresh token
  U-->>B: /settings?tab=connections&xbox=connected
```

1. `/api/xbox/connect` needs a signed-in session (and the second factor if
   the account has one). It writes two cookies, httpOnly, `SameSite=Lax`,
   only sent to `/api/xbox`, ten minutes: the state (a random nonce, the
   language, the account that started) and the PKCE verifier. The person goes
   to `login.microsoftonline.com/consumers/oauth2/v2.0/authorize` with the
   S256 challenge and `prompt=select_account`.
2. `/api/xbox/callback` refuses, before anything is spent, a missing or
   different state, a missing verifier, a different signed-in account
   (`account_changed`) and a state already used (claimed in Redis for ten
   minutes, so a replay on another replica stops too). Both cookies are
   deleted whatever happens. `error=access_denied` (Cancel) is `cancelled`.
3. The code is redeemed at the token endpoint with the verifier and a client
   assertion signed with the certificate. No client secret exists.
4. The access token goes to `user.auth.xboxlive.com/user/authenticate` as
   `RpsTicket: d=<token>` (the `d=` form is the one for Microsoft identity
   platform tokens), then the User Token to `xsts.auth.xboxlive.com` for the
   relying party `http://xboxlive.com` in the `RETAIL` sandbox. XSTS
   answering 401 is `refused`; its `XErr` number goes to the log.
5. The XUID comes from the XSTS display claims (`xid`) and is confirmed by
   `POST profile.xboxlive.com/users/batch/profile/settings` (contract 2),
   which must answer for that same XUID and gives the Gamertag and picture.
   Any disagreement is `failed`, never a link.
6. `connect_xbox` stores the link as `uloggd_backend` for the session's
   account. An XUID linked to another account is `taken`.

The access token and the Xbox tokens are never stored; only the refresh
token is, sealed (below).

### Where the certificate is used, and where it is not

Only at `login.microsoftonline.com/consumers/oauth2/v2.0/token`, for the
code and for refresh tokens: Microsoft accepts a client assertion anywhere it
accepts a client secret. The assertion follows Microsoft's current page:
header `alg: PS256`, `typ: JWT`, `x5t#S256` (base64url SHA-256 of the
certificate's DER), claims `aud` (the token URL), `iss` and `sub` (the
client id), a fresh `jti`, `nbf`, `iat` and `exp` five minutes later,
signed RSA-PSS over SHA-256. The owner's brief said RS256; Microsoft's page
now says PS256, and the code follows the page.

The Xbox endpoints take the user's tokens, not the application's assertion.

### What is trusted, and why no JWT is decoded

The guide allows no scope beyond `XboxLive.signin` and
`XboxLive.offline_access`, so there is no `openid` and no ID token to
validate. The XSTS token is encrypted for its relying party and is not ours
to open. The player is therefore what Microsoft and Xbox answer to the
server over TLS, on hosts fixed in the code, with redirects refused, eight
seconds per call, every answer validated (zod), expiry (`NotAfter`) checked,
and the XUID agreed between XSTS and the profile service. Nothing the browser
sends names the player.

### Sync, expiry and reconnect

`POST /api/v1/account/connections/xbox/sync` (Sincronizar) redeems the
stored refresh token, runs steps 4 and 5 again and updates the Gamertag and
picture (`record_xbox_sync` refuses a different XUID). The new refresh
token Microsoft returns is sealed again with the current key. The grant is
taken atomically in the database (`claim_xbox_sync`), at most once a minute
per account: Microsoft rotates refresh tokens, so two replicas redeeming the
same one would leave a spent token stored; the second gets `recent` instead.
Microsoft answering `invalid_grant` (revoked, expired, password changed)
marks the link `reconnect` and deletes that token, and only that one (a
newer grant stored meanwhile stays); Reconectar runs the connect flow again. An outage changes
nothing (`unavailable`).

### On the public profile

`public.xbox_accounts` is readable by its owner alone, since it holds the
XUID and the link's state. The profile header shows the Gamertag beside
Twitch and Steam from `profiles.xbox_gamertag` instead, a public column
that a trigger (0150, `private.mirror_xbox_gamertag`) keeps in step with
the link: set on connect and on a sync that renames, cleared on disconnect.
No role writes it directly. The icon links to
`https://www.xbox.com/play/user/<Gamertag>`, Xbox.com's own profile page,
which asks the visitor to sign in and shows what that player's Xbox privacy
settings allow.

### Playing now

Beside the handle, like Steam's, the profile shows the game its Xbox player
has on screen: `XboxPlayingPresence` (features/profile) asks
`getXboxPlaying` (features/connections/server/xbox-presence.ts) only when
`profiles.xbox_gamertag` is set and its owner left
`profiles.xbox_playing_visible` on (0153, on by default, Privacidade turns
it off through `set_xbox_playing_visible`). Its own Suspense boundary, no
reserved space, and any failure is no chip.

- **Which token.** Presence is
  `GET userpresence.xboxlive.com/users/xuid(<xuid>)` (the default answer,
  devices and titles)
  (contract 3) with the profile owner's own XSTS token, so Xbox answers for
  them whatever their Xbox privacy settings show strangers; uloggd's switch
  is the one that decides. The visitor's account plays no part.
- **Where the token comes from.** Only the stored grant mints one, and
  minting one is a sync: `refreshXbox` (the same code as Sincronizar, under
  the same `claim_xbox_sync` minute) redeems and rotates the refresh token,
  runs the Xbox steps, records the Gamertag and hands back the XSTS token.
  It runs through `backendOwnedDatabase` with the profile's own account as
  the identity, a caller that file names.
- **What is kept, and where.** Redis only, because there are several
  replicas: the XSTS token, sealed with `XBOX_TOKEN_KEYS` for that account,
  until five minutes before its `NotAfter` (about sixteen hours), and the
  answer for two minutes (an hour after a `reconnect` or `refused`, so a
  broken link is not asked on every view). A fifteen-second lease lets one
  replica ask while the others draw nothing; a process holds one request
  per account. Xbox refusing the token (401, 403) drops it. Without Redis
  nothing is shown, rather than redeeming the grant on every page view.
  Linking (again, perhaps another player) and unlinking forget both keys
  (best effort: a Redis failure never fails either), and unlinking clears
  the Gamertag, so nothing is asked.
- **What counts as playing.** `playingTitle` (xbox-presence-title.ts): an
  online record, a title that is active and on screen (`full`, `fill`,
  `snapped`, a full one first), not Home (750323071) or the Xbox app.
  Values are compared without case, as Xbox's samples and answers differ.
  The chip links to the player's page on Xbox.com.

## Limits of the Xbox API

- Personal Microsoft accounts only. A work or school account cannot sign in.
- XSTS refuses some accounts (401 with `XErr`): an account with no Xbox
  profile yet, a child account without the family's permission, a country
  where Xbox is unavailable. The person is told Xbox refused the account; the
  log has the number.
- The guide's own route to the XUID is an XSTS token for the title's own
  relying party, configured in Partner Center (an Xbox developer
  partnership). Without one, this uses the relying party Xbox lists for its
  own services, `http://xboxlive.com`, the XUID in its display claims, and
  the documented profile endpoint to confirm it. Moving to an own relying
  party later means configuring it in Partner Center and decrypting its
  tokens with the relying party's certificate; the rest stays.
- Achievements and the library are not read (not in scope); presence is,
  for the profile chip (above).

## Microsoft Entra setup

The app is registered already. On it:

1. **Supported account types**: personal Microsoft accounts only (the
   guide's choice; Xbox accounts are personal accounts).
2. **Authentication**, platform **Web**, Redirect URIs:
   - `https://uloggd.com/api/xbox/callback` (production; exact, no trailing
     slash, no `www`).
   - `http://localhost:3000/api/xbox/callback` for `next dev`, and
     `http://localhost:3100/api/xbox/callback` for the browser-test server
     (with `XBOX_REDIRECT_URI`, below). Entra takes `http` only for
     localhost.
3. **Certificates & secrets**, **Certificates**, **Upload certificate**: the
   public `.crt` (below). Create no client secret.
4. **API permissions**: nothing to add. `XboxLive.signin` and
   `XboxLive.offline_access` are requested at sign-in and consented by the
   person.
5. **Branding & properties**, publisher domain: `uloggd.com`, verified by
   `public/.well-known/microsoft-identity-association.json` (served at
   `https://uloggd.com/.well-known/microsoft-identity-association.json`).
   Cloudflare challenges scripted requests to uloggd.com; if the
   verification fails, let that one path through.

## The certificate

RSA, at least 2048 bits (3072 below), with OpenSSL (Git for Windows ships it):

```bash
openssl req -x509 -newkey rsa:3072 -sha256 -days 365 -nodes \
  -keyout xbox-2026.key -out xbox-2026.crt -subj "/CN=uloggd Xbox Live 2026"
```

- `xbox-2026.crt` is the public certificate: upload it to Entra as it is.
  Entra also takes DER: `openssl x509 -in xbox-2026.crt -outform der -out xbox-2026.cer`.
- `xbox-2026.key` is the private key. It goes only into the environment of
  the replicas and of the machine running locally, never into the
  repository, a ticket or a chat. Delete the file once it is in the secret
  store.
- The fingerprint Entra shows is SHA-1; the assertion names the certificate by
  SHA-256 (`x5t#S256`), which Entra matches against the same upload.

## Environment

Server-only variables (no `NEXT_PUBLIC_`), in `.env.local` and each
replica's environment:

| Variable                                                 | What                                                                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `XBOX_CLIENT_ID`                                         | The Application (client) ID.                                                                                                                |
| `XBOX_CERTIFICATE`                                       | The `.crt` PEM. As it is, on one line with `\n`, or base64 of the whole PEM (`base64 -w0 xbox-2026.crt`) where a host takes no line breaks. |
| `XBOX_PRIVATE_KEY`                                       | The `.key` PEM, in any of the same forms.                                                                                                   |
| `XBOX_PREVIOUS_CERTIFICATE`, `XBOX_PREVIOUS_PRIVATE_KEY` | Optional, during a rotation only.                                                                                                           |
| `XBOX_TOKEN_KEYS`                                        | Keys that seal stored refresh tokens: `id:base64(32 bytes)`, comma-separated, the first one sealing.                                        |
| `XBOX_REDIRECT_URI`                                      | Optional, local runs of a production build only (below).                                                                                    |

A token key: `node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))"`.

At start the pair is checked: RSA, at least 2048 bits, the key belongs to the
certificate, the certificate is not expired. A failure logs the reason
(`[integration] xbox/config ...`, never the key) and the link reports
`unavailable` instead of failing at the end of somebody's sign-in. All
replicas need the same values (horizontal-scaling.md): a refresh token sealed
on one is opened on another.

### Sealed refresh tokens

`private.xbox_credentials` holds `v1.<key id>.<iv>.<tag>.<ciphertext>`:
AES-256-GCM, with the account id as additional data, so a sealed token copied
to another row does not open. No database role reads the table; only the
backend's definer functions, for the account they act for. A database dump
without `XBOX_TOKEN_KEYS` holds no usable token.

## Running locally

Tests need nothing real: `node --import tsx --test tests/unit/integrations/xbox/xbox-link.test.mts`
(the flow, with Microsoft and Xbox faked and a certificate made at run time)
and `npx tsx --import ./scripts/testing/require-test-database.ts --test tests/db/xbox-connection.test.mts`.

To sign in for real on this machine, against the local test database:

1. Register `http://localhost:3100/api/xbox/callback` on the app.
2. Put `XBOX_CLIENT_ID`, `XBOX_CERTIFICATE`, `XBOX_PRIVATE_KEY`,
   `XBOX_TOKEN_KEYS` and
   `XBOX_REDIRECT_URI=http://localhost:3100/api/xbox/callback` in
   `.env.test.local`. The test guard withholds production's private key and
   token keys from every test run and refuses copies of them
   (test-database-guard.md), so this takes a second certificate, uploaded to
   the same app beside production's (Entra keeps several), and a token key of
   its own.
3. Build and serve as the local-test-stack skill says (`npm run e2e:serve`),
   sign in with a seeded account, open Configurações, Conexões, Xbox,
   Conectar, and sign in with a Microsoft account that has an Xbox profile.
4. The row shows the Gamertag; `public.xbox_accounts` has the XUID.

## Production

1. Apply `0148_xbox_connection.sql` (`npm run db:apply`, the owner's step)
   before the deploy that carries the code. It only adds objects, so the
   build serving meanwhile is unaffected.
2. Set the variables on both replicas, then deploy. Until they are set the
   Conectar button answers "not available right now".

## Rotating

**The certificate** (before it expires; Entra shows the date):

1. Generate the next pair. Upload the new `.crt` to the app, keeping the old
   one there.
2. Set the new pair as `XBOX_CERTIFICATE`/`XBOX_PRIVATE_KEY` and the old one
   as `XBOX_PREVIOUS_*` on every replica; deploy. If Microsoft answers that a
   certificate is not registered (`AADSTS700027`) the previous one is
   tried, so the order of steps 1 and 2 cannot lock anybody out.
3. Once every replica runs the new pair, delete the old certificate in Entra
   and remove `XBOX_PREVIOUS_*`.

**The token key**: put a new key first in `XBOX_TOKEN_KEYS`, keeping the
old one after it. New tokens are sealed with the new key and each sync seals
again. Remove the old key only when no row still names it
(`select count(*) from private.xbox_credentials where token_key = '<old id>'`);
a token whose key is gone asks its owner to reconnect.

**After a leak** of the private key: delete that certificate in Entra at
once (assertions signed with it stop working) and rotate as above. After a
leak of a token key: replace `XBOX_TOKEN_KEYS` and run
`update public.xbox_accounts set status = 'reconnect'; delete from private.xbox_credentials;`:
everybody reconnects, nobody is unlinked.

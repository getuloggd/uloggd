# Uloggd Arcade game template

A starting point for a game on [Uloggd Arcade](https://uloggd.com/en/developers/docs/arcade): Vite, `@uloggd/arcade-sdk`, the proof file uloggd checks, the recommended headers, and a small Node server that verifies identity tokens and receives data events.

## Run it

```sh
npm install
cp .env.example .env        # put your app's id from the developer portal in it
npm run dev                 # the game, on the SDK's mock: offline, no uloggd needed
npm run dev:server          # in a second terminal: /session and /uloggd-events
```

Open the address Vite prints. On `localhost`, `createArcadeSDK` returns the mock: commands answer with fixtures, and its identity tokens are accepted by the server only because `dev:server` passes `--dev`. Add `?mock_player=2` to the address to play as a second player in another tab.

## Test inside uloggd

The mock covers most of the work offline. To run the game in uloggd's own player, signed in as yourself and before any deploy:

1. Run `npm run dev`.
2. In the developer portal, open the app's Arcade section, then **Development URL** (**URL de desenvolvimento** in Portuguese).
3. Set `http://localhost:5173/`, pick the base release whose settings it borrows, then **Open on uloggd**.
4. Chrome and Edge may ask whether uloggd.com may access apps on this device. Allow it: the game is served from your machine.

Alternatively, put the dev server behind an HTTPS tunnel (for example `cloudflared tunnel --url http://localhost:5173`), set the tunnel's address as the development URL, and add its host to `server.allowedHosts` in `vite.config.js`.

Either way the server must allow `https://uloggd.com` in `frame-ancestors`, as `vite.config.js` does. The development URL lasts 24 hours, and only you see it.

## How a player signs in

1. The game calls `authorize({ scopes: ["identify"] })`. uloggd shows its notice and consent, and the player picks a nickname.
2. The game asks its server for a nonce (`POST /session` with `{}`), and gets a `ticket` with it.
3. The game calls `getIdentityToken({ nonce })`. uloggd returns a token valid for five minutes, bound to your app and that nonce.
4. The game sends `{ticket, token}` to `POST /session`. The server verifies the token with `verifyIdentityToken`, accepts the nonce once, deduplicates by the token's id, and opens its own session (24 hours at most).

The player's `id` is pairwise: your game gets its own id for each player, and no other game can link it.

## Deploy

1. **One origin per game**, in practice its own subdomain such as `https://my-game.example.com`, served over HTTPS on port 443 with no redirect on the entry page.
2. **The proof file.** Replace the id in `public/.well-known/uloggd-arcade.json` with your app's id. uloggd fetches it from your origin to confirm you control it.
3. **The headers.** Serve every page with `Content-Security-Policy: frame-ancestors https://uloggd.com 'self'` and no `X-Frame-Options`. `npm start` does it for the built game, `vite.config.js` for the dev server, and `public/_headers` for static hosts that read it (Netlify, Cloudflare Pages).
4. **Build and start**: `npm run build && npm start`. The server serves `dist/` and the two routes on one origin; put it behind your host's HTTPS.
5. **In the uloggd developer portal**, create a release with your URL and `https://my-game.example.com/uloggd-events` as the data events URL. Check the URL, test the release, and submit it for review. Once it is approved, make it live.

Prefer immutable deployment URLs (one per build), so a review covers what players get and a rollback means something.

## Data events

When a player revokes your game, forgets it, changes the nickname or deletes the account, uloggd posts `{"event_token": "..."}` to your data events URL. `server/index.js` verifies it with `verifyEventToken`, deduplicates by its id, and deletes or renames what it holds. Answer with a 2xx within 5 seconds, or uloggd retries for 7 days. You must act on each event within 15 days.

## Before production

- The example keeps logins, sessions and players in memory. Move them to your database before running more than one instance.
- Rate-limit `POST /session` per client: each call holds a login ticket for 5 minutes, and the example only caps how many are open at once.
- Never accept the mock's tokens in production (`allowMock` stays off without `--dev`).
- Prefer bearer tokens, as here, or `Partitioned` cookies: inside uloggd your game's storage is partitioned, and ordinary third-party cookies are being phased out.

The full guide is at https://uloggd.com/en/developers/docs/arcade.

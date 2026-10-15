# @uloggd/arcade-sdk

The SDK for games on [Uloggd Arcade](https://uloggd.com/en/developers/docs/arcade). Your game runs on your own HTTPS origin, and uloggd frames it for signed-in players. This package is how the game talks to the player around it, and how your server checks who is playing.

- **`@uloggd/arcade-sdk`**: the client for the game's page. It connects to uloggd's player, asks for consent, reads the player's per-game id and nickname, and gets identity tokens for your server. 4.9 KB minified and gzipped, no dependencies, safe to import during server rendering.
- **`@uloggd/arcade-sdk/mock`**: the same interface with fixtures, so the game runs offline during development.
- **`@uloggd/arcade-sdk/server`**: verifies identity tokens and data event tokens with WebCrypto. Runs on Node 20.19+, Deno, Bun and Workers.
- **`@uloggd/arcade-sdk/host`**: uloggd's end of the protocol, for tools that emulate the player.

## Install

```sh
npm install @uloggd/arcade-sdk
```

The package is ES modules, with a CommonJS build and a script-tag build beside them.

### CommonJS

```js
const { createArcadeSDK } = require("@uloggd/arcade-sdk");
const { verifyIdentityToken } = require("@uloggd/arcade-sdk/server");
```

Node 20.19+ (22.12+ on the 22 line) loads the ES modules either way, `require()` included; Node 22.0 to 22.11 gives `require()` the CommonJS build. The CommonJS build is for Jest, older bundlers and TypeScript compiled as CommonJS. Use one form per project: a tool that loads both would hold two copies of the SDK, and `instanceof ArcadeSDKError` would fail between them.

### Script tag

For a game without a bundler, copy `dist/uloggd-arcade.min.js` from the package into the game and serve it from the game's own origin, then use `window.UloggdArcade`:

```html
<script src="/uloggd-arcade.min.js"></script>
<script>
  const arcade = window.UloggdArcade.createArcadeSDK({
    appId: "your-app-id",
    mockWhenStandalone: true,
  });
</script>
```

Load it as a classic script, not `type="module"`. It holds the client and `ArcadeSDKMock`, 5.2 KB gzipped, with its source map beside it. A copy on a CDN is a third party your release must declare, so serve your own.

## In the game

```js
import { createArcadeSDK } from "@uloggd/arcade-sdk";

// Standalone on localhost this returns the mock, so `npm run dev` works offline.
// Anywhere else outside uloggd, ready() rejects with `not_embedded`.
const arcade = createArcadeSDK({
  appId: "your-app-id",
  mockWhenStandalone: true,
});

const { context } = await arcade.ready();
await arcade.commands.authorize({ scopes: ["identify"] });

// A nonce from your server, a five-minute token from uloggd, verified by your server.
const { token } = await arcade.commands.getIdentityToken({ nonce });

const off = arcade.subscribe("CLOSING", () => saveProgress());
```

Every command rejects with an `ArcadeSDKError` carrying a `code` (`missing_scope`, `user_cancelled`, `timeout`, `closed` and others), and times out after 10 seconds, or 5 minutes for `authorize`, which waits on the player.

## On your server

```js
import { verifyIdentityToken } from "@uloggd/arcade-sdk/server";

const player = await verifyIdentityToken(token, {
  appId: "your-app-id",
  nonce: issuedNonce,
});
// player.subject is this player's id for your game alone; player.id is the token id.
```

Issue each nonce for one login, accept it once, and deduplicate by `player.id`. Tokens from the owner's test mode (`player.mode === "test"`) are accepted by default, since uloggd issues them only to the app's owner; pass `allowTestMode: false` to refuse them. Tokens from the mock are refused unless you pass `allowMock: true`, which you must never do in production. `verifyEventToken` checks the data events uloggd posts when a player revokes, forgets the game, changes the nickname or deletes the account.

## Starting a new game

```sh
npm create vite@latest
npm install @uloggd/arcade-sdk
```

Then publish the proof file uloggd checks, `public/.well-known/uloggd-arcade.json` with `{ "apps": ["your-app-id"] }`, and serve every page with `Content-Security-Policy: frame-ancestors https://uloggd.com 'self'`. The quick start walks through it, server included: https://uloggd.com/en/developers/docs/arcade

## Other languages

Verifying identity and data event tokens on a server written in another language: https://uloggd.com/en/developers/docs/arcade/verifiers

## Documentation

Hosting rules, the frame environment, the full API, identity, data events, testing and the review policy: https://uloggd.com/en/developers/docs/arcade

## License

MIT

# @uloggd/arcade-sdk

The SDK for games on [Uloggd Arcade](https://uloggd.com/en/developers/docs/arcade). Your game runs on your own HTTPS origin, and uloggd frames it for signed-in players. This package is how the game talks to the player around it, and how your server checks who is playing.

- **`@uloggd/arcade-sdk`**: the client for the game's page. It connects to uloggd's player, asks for consent, reads the player's per-game id and nickname, and gets identity tokens for your server. About 5 KB minified and gzipped, no dependencies, safe to import during server rendering.
- **`@uloggd/arcade-sdk/mock`**: the same interface with fixtures, so the game runs offline during development.
- **`@uloggd/arcade-sdk/server`**: verifies identity tokens and data event tokens with WebCrypto. Runs on Node 20.19+, Deno, Bun and Workers.
- **`@uloggd/arcade-sdk/host`**: uloggd's end of the protocol, for tools that emulate the player.

## Install

```sh
npm install @uloggd/arcade-sdk
```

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

The template (`packages/arcade-sdk/template` in uloggd's repository) has Vite, the SDK, the proof file uloggd checks (`/.well-known/uloggd-arcade.json`), the recommended headers, and a small Node server that verifies identity tokens and receives data events.

## Documentation

Hosting rules, the frame environment, the full API, identity, data events, testing and the review policy: https://uloggd.com/en/developers/docs/arcade

## License

MIT

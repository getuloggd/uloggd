# Changelog

All notable changes to `@uloggd/arcade-sdk`. Versions follow semantic versioning.

## 0.2.0

- CommonJS builds of the four entry points (`.`, `./mock`, `./host` and `./server`), each with `.d.cts` declarations, for Jest, older bundlers and TypeScript compiled as CommonJS.
- A script-tag build, `dist/uloggd-arcade.min.js` with its source map, defining `window.UloggdArcade` (the client and `ArcadeSDKMock`) for games without a bundler.
- `main`, `types` and `typesVersions`, for resolvers that predate `exports`, such as TypeScript's `node10`.
- Node 20.19+ (22.12+ on the 22 line) still loads the ES modules for `require()` too, through the `module-sync` condition, so a project that mixes `import` and `require` gets one copy of each class. Node 22.0 to 22.11 gives `require()` the CommonJS build, so a project there should keep to one form.
- No API or protocol change: games and servers on 0.1.0 keep working, and wire protocol 1 is unchanged.

## 0.1.0

- The first release: the in-game client, the mock for local development, uloggd's end of the protocol, and identity and data event token verification for game servers.

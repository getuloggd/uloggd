<!-- SPDX-License-Identifier: MIT -->

# Verifying uloggd's tokens in Python, Go and C#

Copy-ready verifiers for uloggd Arcade's identity tokens
(`uloggd-arcade-id+jwt`) and data event tokens (`uloggd-arcade-event+jwt`),
for game servers that do not run JavaScript. Each one follows
`verifyIdentityToken` and `verifyEventToken` of `@uloggd/arcade-sdk/server`
rule for rule: the same checks in the same order, the same refusal codes and
the same key cache. None uses a JWT library, only the platform's own
cryptography: the token format is fixed, and a general-purpose library would
accept more than uloggd ever signs.

These files are MIT licensed, like the SDK, although the uloggd repository
around them is GPL-3.0: copy them into your game's server as they are. They
are not part of the npm package.

| File                         | What it is                                                              |
| ---------------------------- | ----------------------------------------------------------------------- |
| `python/uloggd_arcade.py`    | The verifier. Python 3.10 or newer.                                     |
| `python/requirements.txt`    | Its one dependency, `cryptography`.                                     |
| `python/app.py`              | Flask endpoints: `POST /session` and `POST /uloggd-events`.             |
| `python/conformance.py`      | The conformance runner. Not for games.                                  |
| `go/arcade/arcade.go`        | The verifier, package `arcade`. Go standard library only.               |
| `go/cmd/server/main.go`      | `net/http` endpoints.                                                   |
| `go/cmd/conformance/main.go` | The conformance runner. Not for games.                                  |
| `go/go.mod`                  | The module, `example.com/uloggd-arcade`: rename it in your own project. |
| `dotnet/UloggdArcade.cs`     | The verifier, namespace `Uloggd.Arcade`. .NET 8 or newer, BCL only.     |
| `dotnet/Server/`             | ASP.NET Core minimal API endpoints, with the verifier as a singleton.   |
| `dotnet/Conformance/`        | The conformance runner. Not for games.                                  |

The endpoints answer as the Node examples in the docs do: 401 with the
refusal code for an identity token, 409 for a token id seen before, 400 for a
refused event, 204 once an event is queued, and nothing over 8 KiB.

## Using a verifier

Make one verifier per process and share it: it caches uloggd's key set, and
it is safe to call from many threads or requests at once.

```python
verifier = ArcadeVerifier(app_id)
player = verifier.verify_identity_token(token, nonce=nonce)
event = verifier.verify_event_token(event_token)
```

```go
verifier, err := arcade.NewVerifier(appID)
player, err := verifier.VerifyIdentityToken(ctx, token, nonce)
event, err := verifier.VerifyEventToken(ctx, eventToken)
```

```csharp
var verifier = new ArcadeTokenVerifier(new ArcadeVerifierOptions { AppId = appId });
var player = await verifier.VerifyIdentityTokenAsync(token, nonce);
var arcadeEvent = await verifier.VerifyEventTokenAsync(eventToken);
```

A refusal is `ArcadeTokenError` (Python), `*arcade.TokenError` (Go) or
`ArcadeTokenException` (C#), with a code from the same list as Node's:
`malformed`, `unsupported_header`, `unknown_key`, `bad_signature`,
`wrong_type`, `wrong_issuer`, `wrong_audience`, `expired`, `not_yet_valid`,
`too_old`, `nonce_mismatch`, `mock_refused`, `test_refused` or
`jwks_unavailable`. The options are Node's: the JWKS URL and issuer (leave
them out; only `https://uloggd.com` or a loopback origin, for tests, is
accepted), mock tokens for local development, refusing test mode, and the
clock skew for identity tokens (0 to 300 seconds, 60 by default).

## Where they differ from Node

- A bad option (an empty app id, a JWKS URL or issuer outside
  `https://uloggd.com` and loopback, a clock skew outside 0 to 300 seconds)
  fails when the verifier is made: `ValueError`, an error from
  `NewVerifier`, `ArgumentException`. Node refuses the same options on each
  call instead.
- Fetching the key set times out after 5 seconds. Node's verifier uses the
  runtime's `fetch`, which has no timeout of its own.
- An identity token whose `exp` falls after the year 9999 is refused as
  `malformed`, where the platforms' date types end. uloggd never signs one:
  an identity token lives 300 seconds.

## Proving them

From the repository root:

```sh
npm run arcade-sdk:examples
npm run arcade-sdk:examples -- --only=python,go --require=go
```

The harness, `scripts/testing/arcade-verifier-conformance.mts`, builds each
example into the system's temporary directory, signs tokens with uloggd's own
signer and keys made for the run (no credential and no `.env` file), serves
the key sets on a loopback port, and plays every scenario of
`scripts/testing/arcade-verifier-scenarios.mts` against each conformance
runner. The unit tests play the same scenarios against the Node verifier, so
an example passes only by answering as Node does, with the same number of
key set requests. It prints one line per language: passed, failed at the
first step that differs, or skipped with the reason.

A language runs only when its toolchain can build it: Python 3.10 or newer
with `cryptography` installed, Go no older than `go.mod` asks (`gofmt`,
`go vet` and `go build` all run), or a .NET SDK 8 or newer. Otherwise it is
skipped, and the run still passes unless `--require` names it. The harness
never installs anything. `ARCADE_EXAMPLES_PYTHON` names the Python
interpreter; otherwise the first of `python3`, `python` and `py -3` that is
3.10 or newer is used.

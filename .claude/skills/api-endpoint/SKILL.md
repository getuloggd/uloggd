---
name: api-endpoint
description: Add or change a uloggd /api/v1 endpoint end to end, with the route, its scope and rate bucket, the database call, the generated reference, the three-locale docs and the tests that hold them together. Use whenever a route under src/app/api/v1 is created or its shape changes.
argument-hint: "[METHOD /api/v1/path and what it is for]"
---

# An /api/v1 endpoint

Design rules are in `docs/architecture/public-api.md`. The site itself reads
through this API, so an endpoint is a contract with the website and with
third-party keys at once.

## 1. Decide the shape

- Can an existing resource answer it (a query parameter, an extra optional
  field)? Prefer that.
- Scope: an existing `<resource>.<read|write>` from
  `src/features/developers/app-scopes.ts`. A new scope also needs both
  database checks (`api_keys_scopes_known`, `developer_apps_scopes_known`)
  widened in a migration: involve `data-guardian`.
- `sessionOnly: true` for anything that manages keys, apps, sessions or the
  account itself: a key must not be able to mint more power.
- Bucket: `read`, `write` or `catalog` (`src/server/api/api-rate-policy.ts`).
- Changing an existing response: additive only. Removing or redefining a
  field breaks clients; ask the user first.

## 2. The route

`src/app/api/v1/<resource>/.../route.ts`, modelled on a neighbour (for
example `src/app/api/v1/lists/route.ts`):

```ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiRoute({
  scope: "lists.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => ({
    data: await db((client) => readSomething(client, ...)),
  }),
});
```

- Domain queries live in the feature's `server/` folder, not in the route.
- `db()` runs as the caller's identity; the database decides permission.
  Never query as the backend role to "make it work".
- Input through `src/server/api/body.ts` and `path.ts` helpers; failures as
  `new ApiFailure("invalid_request" | "not_found" | "conflict" | ..., detail)`.
- Always answer `{ data, ... }`: the browser client rejects anything else.

## 3. The reference and docs, in the same change

- `src/features/docs/api-reference.ts`: add the `Endpoint` under its
  resource in `RESOURCES` (method, path with `{id}`, scope, bucket,
  `summary: [pt, en, es]`, `query`/`body` params, optional `example`).
- A new resource also needs `content/docs/resources/<slug>.mdx`,
  `.en.mdx`, `.es.mdx` (frontmatter `title`, `icon` from Lucide,
  `description`, `full: true`, then `<Resource slug="<slug>" />`) and the
  slug in `content/docs/resources/meta*.json`.
- `tests/unit/shared/architecture/api-contract.test.mts` then checks that
  every route is documented, every documented route exists, and every scope
  is known.

## 4. Tests

- Database rules the endpoint relies on: `tests/db` (see `db-migration`).
- Request level: extend the matching `tests/e2e/api-*.spec.ts` (key with and
  without the scope, wrong owner, the success shape) and run it through the
  `local-test-stack` skill.
- `npm run test:unit`, `npm run typecheck`, `npm run lint`.

## 5. Report

Route, method, scope, bucket, response shape, refusal codes, and whether any
existing client is affected.

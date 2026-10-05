# Better Stack monitoring and status

The public status page is **https://status.uloggd.com**. Five HTTP monitors feed it, one per service a user can tell apart. Nothing else is monitored publicly: no database host, provider, pool, Redis or background job appears on the page.

## Monitors

All five are Better Stack **HTTP** monitors: expect status **200**, check every 30 to 60 seconds from at least two regions, request timeout 10 seconds, and confirm from a second location before alerting. Each is shown on the status page with the widget **With intraday status history & chart**.

| Public name    | URL                                     | What it represents                                          | Section       | Explanation                                 |
| -------------- | --------------------------------------- | ----------------------------------------------------------- | ------------- | ------------------------------------------- |
| Website        | `https://uloggd.com`                    | The public site and web application                         | Core Services | (none)                                      |
| API            | `https://uloggd.com/api/health`         | The web/API process                                         | Core Services | uloggd application and public API services. |
| Authentication | `https://uloggd.com/api/health/auth`    | The database dependencies authentication needs              | Core Services | (none)                                      |
| Media          | `https://media.uloggd.com/health.png`   | Real file delivery through media.uloggd.com and Square Blob | Core Services | User-uploaded images and media delivery.    |
| Game Catalog   | `https://uloggd.com/api/health/catalog` | The local PostgreSQL catalogue game pages read from         | Data & Search | (none)                                      |

Status page layout:

- **Core Services:** Website, API, Authentication, Media
- **Data & Search:** Game Catalog

Media is checked on a real object (`health.png`), not the domain root, because the root can answer while object delivery is broken. Keep that file in the bucket.

Redirects: **Media must follow redirects.** `media.uloggd.com` answers every file with a `302` to Square Blob (`blob.squarecloud.dev`), and only the final `200 image/png` proves delivery works; without following, the monitor would report Media down permanently. The other four answer `200` directly and should not follow redirects, so a redirect there (to a login or maintenance page) counts as a failure.

Do not add components for services that do not exist yet, or placeholders to fill the page.

## Health endpoints

Public, unauthenticated, `GET` only, no parameters, `Cache-Control: no-store`. The body is always exactly two fields:

```json
{ "status": "ok", "timestamp": "2026-10-05T12:00:00.000Z" }
```

| Endpoint              | Checks                                                                                              | Healthy | Unavailable                        |
| --------------------- | --------------------------------------------------------------------------------------------------- | ------- | ---------------------------------- |
| `/api/health`         | Only that the process answers. No database, Redis, media or IGDB call.                              | 200     | (process down: no answer)          |
| `/api/health/auth`    | One read-only primary-key lookup on the auth session and user tables, as the role Better Auth uses. | 200     | 503 `{"status":"unavailable",...}` |
| `/api/health/catalog` | The first catalogue game by primary key, read-only. No IGDB, no Redis, no refresh.                  | 200     | 503 `{"status":"unavailable",...}` |

The probes run in a `read only` transaction with a 2 second `statement_timeout`, and the handler gives up at 2 seconds whatever happens. A failure is never explained in the response: no SQL error, host, connection string, token or stack. During maintenance mode the proxy answers every `/api` route, these included, with 503.

Code: `src/server/health/` (response contract and probes), `src/app/api/health/` (routes).

## Footer badge

The footer shows the page's aggregate state as a small pill linking to the status page in a new tab. It reads Better Stack's own field, `data.attributes.aggregate_state` from `https://status.uloggd.com/index.json` (served as `text/html`, parsed as JSON). There is no second status logic.

| `aggregate_state` | Dot     | pt-BR                                |
| ----------------- | ------- | ------------------------------------ |
| `operational`     | green   | Todos os sistemas operacionais.      |
| `degraded`        | amber   | Alguns sistemas estão degradados.    |
| `downtime`        | red     | Alguns sistemas estão indisponíveis. |
| `maintenance`     | blue    | Manutenção em andamento.             |
| anything else     | neutral | Ver status dos sistemas              |

The server reads it, never the browser. Each worker keeps one answer for 45 seconds and shares it across visitors; concurrent renders share one request. A request times out after 1.5 seconds. Any failure (timeout, error status, unparseable body, unknown state) becomes the neutral state, remembered for 15 seconds, and is never shown as operational, including from an older successful answer. The pill renders inside its own Suspense boundary with the neutral link as fallback, so a slow status page cannot hold back the footer.

Code: `src/integrations/better-stack/` (reader and cache), `src/components/layout/system-status-*.tsx` (pill).

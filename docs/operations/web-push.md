# Web push

Notifications and delivery jobs are committed in the same PostgreSQL transaction.
The database writes an outbox row; the application launcher polls it. Delivery
does not require a database HTTP extension or a provider webhook.

## Configuration

Generate a VAPID pair once with `web-push.generateVAPIDKeys()` and keep the
private key in the deployment environment.

| Variable                       | Purpose                                          |
| ------------------------------ | ------------------------------------------------ |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Browser subscription public key                  |
| `VAPID_PUBLIC_KEY`             | The same public key for the sender               |
| `VAPID_PRIVATE_KEY`            | Server signing key                               |
| `VAPID_SUBJECT`                | Contact URI, such as `mailto:contact@uloggd.com` |
| `PUSH_DISPATCH_SECRET`         | Random server secret of at least 32 bytes        |
| `DATABASE_URL`                 | Application PostgreSQL connection                |

The secret and private key must never appear in a browser bundle. Restart the
application after updating these variables. Missing delivery configuration
leaves the worker disabled; existing jobs remain durable.

## Delivery lifecycle

The launcher uses one connection and claims up to two jobs with
`FOR UPDATE SKIP LOCKED`. Claims have a unique token and expire after 120 seconds.
The loopback dispatch request carries that token and the server secret. The
route verifies an active claim before reading recipient subscriptions and
constructing a destination through the recipient's ordinary authorization context.
One read is the exception: a shot or clip removed by moderation is hidden from
its owner's reads (only staff see a removed row), so the word its notice uses
("Um clip seu foi removido") is read as the recipient under `uloggd_backend`
(`backendOwnedDatabase`). On `screenshots` that role's only policy is the
owner-bound `backend_owned_screenshots`: the recipient's own rows, whatever
their state, and nobody else's. Only `moderation_screenshot_removed` makes this
read, and it reads one column, `media_kind`, of the notification's target. A
recipient can rewrite their own notification row (every column but
`recipient_id`) before it is delivered, so the policy, not the row, is what
bounds the read: at most they learn the kind of an item of their own. It runs
in its own short transaction after the recipient's. Any failure leaves the word
out (the notice names the gallery) and never drops the push.

Each dispatch sends to at most 32 devices with four concurrent requests and an
eight second timeout per request. HTTP 404/410 removes only that recipient's
expired subscription. Other failures schedule a bounded retry. After twelve
attempts a job remains in the dead letter state for inspection. Delivery is
at least once: an interrupted acknowledgement can cause a repeated push.

The launcher polls every five seconds, backs off during outages, prunes expired
completed jobs and stops its pool on shutdown. Database leases allow another
launcher to resume after a crash.

## Verification and diagnosis

Enable push in Settings, accept the browser permission and trigger an ordinary
notification from another account. Inspect aggregate states using a migration
or operations connection; do not log endpoints or subscription keys:

```sql
SELECT state, count(*) FROM private.push_outbox GROUP BY state;
SELECT attempts, last_error_code, count(*)
FROM private.push_outbox WHERE state='dead'
GROUP BY attempts, last_error_code;
```

Check deployment variables, launcher warnings, active leases and dead letters
in that order. Repeated `service_unavailable` indicates the application could
not finish delivery; `request_timeout` indicates an expired dispatch request.
Requeuing dead jobs is an operations action after their cause is corrected.

Android Chrome supports ordinary browser subscriptions. On iPhone, install the
site on the home screen before enabling push. The interface explains when the
current browser cannot subscribe.

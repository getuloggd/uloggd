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

### Wishlist releases

The owner approved, on 2026-12-06, a notice when a game on someone's wishlist
comes out, beside the `/releases` calendar. The catalogue worker runs
`--wishlist-releases` once an hour under its lease
(`src/features/library/server/wishlist-release-job.ts`). It reads from the
catalogue the games whose `first_release_date` fell between 48 and 12 hours
ago, which makes it noon UTC on release day onwards. It leaves out year and
quarter placeholders (31 March, 30 June, 30 September, 31 December:
`isExactReleaseDay`), and passes the rest to
`private.notify_wishlist_releases` (0152). That function writes a
`wishlist_release` notice from nobody, with the game's name as
`target_title` and its id in `target_igdb_id`, for everyone with the game on
the wishlist. It skips banned accounts and those who turned off
`releases_enabled`, and goes through the ordinary outbox. The ledger
`private.wishlist_release_notices` keeps it to once per person and game,
including after the notice is deleted. The push opens the game's page.

### Badge notices

`badge_earned` (migration 0167) is written by a trigger on
`profile_badges` when a badge is earned, from nobody, under
`badges_enabled`, once per person and badge (`docs/architecture/badges.md`).
Its push is titled with the badge's name, which the build reads from the
slug in `target_title`, and opens the recipient's `/u/<username>/badges`.

### Missões notices

The same worker runs `--missions` once an hour under the same lease
(`src/features/missions/server/mission-job.ts`, migration 0160). It writes two
notices from nobody, with no `target_title`, both under
`missions_enabled` and kept to once by the ledger `private.mission_notices`:

- `mission_streak_risk`, from `private.notify_mission_streak_risk`, only
  between 20:00 and 22:00 in São Paulo: a mission streak of 3 days or more,
  nothing done today and no protection left. Once per person and day.
- `mission_reward`, from `private.notify_mission_rewards`: a completed
  challenge or a streak mark with draws not paid yet, once per reward, only
  to an account the mineral rules trust.

Both pushes open `/missions`. Without Redis the worker skips its turn, so a
day's risk notice may not go out: accepted, since the next turn inside the
window catches it and the page says the same thing.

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

# Minerals

How minerals are earned, held and given, and the rules that keep giving them
safe. The database owns every rule here; the interface only explains them.

## Earning and holding

Activity scores points behind the scenes, and each threshold of a climbing
curve (2 × (L − 1) × L points for the L-th) draws one mineral at the odds in
`public.mineral_rates()`: copper 45%, iron 27%, gold 15%, emerald 8%,
diamond 4.8%, ruby 0.2%. The draw is paid when the activity is written
(`private.grant_level_minerals`), keyed on the account and the threshold so
it never pays twice. `public.levels` and the word "level" are gone from the
site (2026-10-21); the machinery stays (`public-api.md`, "Levels,
deprecated").

Missões pays draws too (migration 0158): a completed weekly or monthly
challenge and a streak mark of 7, 30 or 100 days, claimed by the person and
kept in `public.mission_rewards`, one row per draw keyed so it never pays
twice, only for accounts the sending rules trust (`missions.md`).

A balance is never stored. `public.profile_minerals(target)` derives it:
level draws and Missões draws, plus what was received, minus what was sent,
minus what was bought in the shop (0163). So the two transfer tables and
`public.shop_purchases` are the ledger, and nobody writes them directly:
only `public.transfer_minerals` and `public.buy_shop_item` insert, as
owner.

Because the curve climbs, minerals are scarce. When 0146 was written the
busiest accounts in the test copy held 7, the median 1, and an active account
gains a handful over months. The thresholds below are sized for that.

## Sending: the threat model (2026-12-05)

What the send was exposed to before migration 0146, and what answers each now.

| Threat                                                         | Before 0146                                                                                                                                                           | Since 0146                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Double submit, a retry after a lost answer, two tabs           | Each request was a new transfer                                                                                                                                       | `request_key` (body or `Idempotency-Key`), unique per sender: the same key answers with the transfer already made (`replayed: true`); the same key for a different send is `request_key_reused` (409). The dialog mints one key per reviewed send and keeps it across every try of it                                                              |
| Two sends at once spending the same balance                    | The sender's row was locked, which held                                                                                                                               | Both profiles are locked, lowest id first, `FOR NO KEY UPDATE`, before the balance and the day's sends are read; READ COMMITTED is required (a REPEATABLE READ caller is refused), so the read after the wait sees the other send                                                                                                                  |
| Two people sending to each other at once                       | Only the sender was locked: no deadlock, but nothing on the recipient either                                                                                          | The stable order means one waits for the other, never both                                                                                                                                                                                                                                                                                         |
| Zero, negative, fractional, huge or unknown amounts            | The route refused most; a float or an unknown mineral reached a cast and answered 500                                                                                 | `invalid_items` (22023) for anything that is not a known mineral with a whole amount from 1                                                                                                                                                                                                                                                        |
| Emptying a wallet in one go (a stolen session, an open laptop) | No ceiling, no confirmation                                                                                                                                           | At most **10 minerals per send**; **5 or more, or any ruby,** needs the owner to prove presence (`confirmation_required`)                                                                                                                                                                                                                          |
| An API key with `profile.write` draining the wallet            | Could send everything                                                                                                                                                 | Presence is only proven by a session (`src/server/api/presence.ts`), so a key sends small amounts only, within the same daily ceilings                                                                                                                                                                                                             |
| Throwaway accounts farming and funnelling into one             | Any account could send at once                                                                                                                                        | The sender must be **7 days old** (`account_too_new`, with `available_at`) and have a **confirmed email** (`email_unverified`)                                                                                                                                                                                                                     |
| Bursts                                                         | Only the key's generic write bucket                                                                                                                                   | Rolling 24 hours: **10 sends**, **30 minerals** sent in total, **15 minerals to the same person**. Refused with 429 and the exact wait (`transfer_limit`, `daily_limit`, `pair_limit`)                                                                                                                                                             |
| Sending to yourself                                            | Refused                                                                                                                                                               | Refused (`cannot_send_to_self`)                                                                                                                                                                                                                                                                                                                    |
| Suspended sender (emptying the wallet on the way out)          | Allowed                                                                                                                                                               | `account_suspended`                                                                                                                                                                                                                                                                                                                                |
| Suspended recipient                                            | Allowed                                                                                                                                                               | `recipient_unavailable`                                                                                                                                                                                                                                                                                                                            |
| A private account the sender is not accepted by                | Allowed                                                                                                                                                               | `recipient_unavailable`: contact follows the profile's own visibility                                                                                                                                                                                                                                                                              |
| Blocks, either way                                             | Refused                                                                                                                                                               | Refused (`blocked`)                                                                                                                                                                                                                                                                                                                                |
| A deleted account                                              | Its transfers were deleted both ways: a deleted sender took gifts back, a deleted recipient refunded the sender, and minerals passed on left a third account in debt  | The account columns are `ON DELETE SET NULL`: a transfer is permanent. A departed sender's note is erased with them; a row with neither account left is removed                                                                                                                                                                                    |
| A lookalike name                                               | The dialog showed the display name only                                                                                                                               | The dialog and the review show the recipient's picture, display name, @username, verified mark and "On uloggd since" (`GET /minerals/transfers/allowance`)                                                                                                                                                                                         |
| Notes for spam or abuse                                        | 1 to 140 characters in the table; the route allowed 280 and the excess failed as a generic error; links and control characters went through, each with a notification | One line (whitespace collapsed), at most 140 characters, no control or direction-override characters (`invalid_note`), **no links** (`note_links`): an unsolicited note arrives inside a notification, which is what a spammer wants. Comments allow links; notes do not, on purpose. The daily ceilings bound how many notes one account can push |
| No trail for moderation                                        | Only the two accounts could read a transfer                                                                                                                           | Moderators read every transfer and its items (SELECT policies on both tables); each transfer records `confirmed` (presence was proven) and its `request_key`                                                                                                                                                                                       |
| Unreadable refusals                                            | Free text (`not enough COPPER`) or "The rules refuse this."                                                                                                           | One stable code per rule, as `error.reason`, with what came with it (`mineral`, `retry_after`, `available_at`, `limit`, `confirm_from`)                                                                                                                                                                                                            |

Not covered yet: moderators have no screen for transfers (they can read them;
the console does not show them), no tool reverses a transfer, and nothing caps
what one account receives from everybody in a day (the per-sender and
per-pair ceilings, the account age and the confirmed email are the funnel
defence; a global receive cap would tell senders about the recipient's
inbox).

## The thresholds

All in `private.mineral_transfer_rules()`, read by the send and by the
allowance, so the dialog never promises what the send refuses.

| Rule                       | Value                              | Why                                                                                             |
| -------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| Minimum account age        | 7 days                             | Longer than a farm of new accounts is worth waiting for, nothing to somebody who joined to stay |
| Confirmed email            | required                           | The cheapest thing a throwaway account lacks                                                    |
| Per send                   | 10 minerals                        | More than most accounts hold; a gift never needs more                                           |
| Confirmation from          | 5 minerals, or any ruby            | A gift of a few is effortless; a ruby is two draws in a thousand                                |
| Sends per 24 hours         | 10                                 | Bounds notifications and notes from one account                                                 |
| Minerals per 24 hours      | 30                                 | A busy account's whole wallet over several days, not one                                        |
| To one person per 24 hours | 15                                 | Funnelling into one account takes days and shows in the ledger                                  |
| Note                       | 140 characters, one line, no links | As above                                                                                        |

Windows are rolling, so there is no midnight to line a burst up against and
no time zone to argue about; the wait in a refusal is the exact moment enough
of the window's own sends age out.

## Proving presence

The send never decides presence itself. `POST /api/v1/minerals/transfers`
tries the send; when the database answers `confirmation_required`, the route
asks `provePresence` (`src/server/api/presence-rules.ts`, the same check that
guards clearing data and deleting the account): the password; for an account
without one, a sign-in in the last few minutes, or an authenticator or
recovery code. Tries are limited per account (10 per 15 minutes). Only then
does it send again with `uloggd.presence_verified` set on that transaction,
which `private.current_presence_verified()` reads, as the identity's other
proofs are read. A small send never spends a try at the password. A key
cannot prove presence, and a session still owing its second factor is sent
to the code first (`mfa_required`).

## Receiving: the gift

A received transfer is in the balance at once; the wallet also shows it,
wrapped, at the top of the collection until its recipient opens it
(`opened_at`, set once by `public.open_mineral_gifts`, from
`POST /minerals/transfers/opened`). Opening plays the minerals coming out of
the box, one after another, with the note; it stays still for anybody who
asked for less motion (`useStill`). The mark is in PostgreSQL, so the reveal
plays once across devices and replicas. Transfers made before 0146 count as
opened. The recipient is also notified (`mineral_transfer`, leading to their
wallet), as before.

## Spending: the shop

Minerals are spent in the shop (`shop.md`, 0163) on consumables that help
the mission streak, each priced in one mineral. A purchase follows the
transfer's safety: the same lock order, READ COMMITTED only, a request key
that never charges twice, and the same trust rule as sending
(`private.mission_reward_wait_for`). A protection can be given to a mutual
follow under the sending rules. Nothing converts one mineral into another
or buys minerals back.

## Rolling compatibility

`public.send_minerals(recipient, items, note)` stays as a thin wrapper with no
key for the build that is still serving while 0146 rolls out; it answers the
same uuid under the new rules, and the old dialog shows its generic failure
for the new refusals. Drop it in the release after the one that ships 0146.

import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanTransferNote,
  needsConfirmation,
  noteHasLink,
  stepperCeiling,
  TRANSFER_REASONS,
  transferRefusalText,
} from "@/features/wallet/mineral-transfer";
import { readTransferRefusal } from "@/features/wallet/server/transfer-refusals";
import {
  closedGifts,
  type WalletTransfer,
} from "@/features/wallet/wallet-history";

/**
 * The send's contract between the database (migration 0146), the route and
 * the dialog. The database decides; these make sure each of its refusals
 * reaches the reader as the rule it was, in their language.
 */

test("each database refusal keeps its rule and what came with it", () => {
  assert.deepEqual(
    readTransferRefusal({
      code: "22023",
      message: "insufficient_balance",
      detail: "RUBY",
    }),
    {
      code: "invalid_request",
      said: "The account does not hold that much of mineral.",
      extra: { reason: "insufficient_balance", mineral: "RUBY" },
    },
  );
  assert.deepEqual(
    readTransferRefusal({ code: "53400", message: "daily_limit", hint: "3600" })
      ?.extra,
    { reason: "daily_limit", retry_after: 3600 },
  );
  assert.deepEqual(
    readTransferRefusal({
      code: "42501",
      message: "account_too_new",
      detail: "2026-12-12T10:00:00Z",
    })?.extra,
    { reason: "account_too_new", available_at: "2026-12-12T10:00:00Z" },
  );
  assert.deepEqual(
    readTransferRefusal({
      code: "42501",
      message: "confirmation_required",
      detail: "5",
    })?.extra,
    { reason: "confirmation_required", confirm_from: 5 },
  );
  assert.equal(
    readTransferRefusal({ code: "P0002", message: "recipient_not_found" })
      ?.code,
    "not_found",
  );
  assert.equal(
    readTransferRefusal({ code: "55006", message: "request_key_reused" })?.code,
    "conflict",
  );
});

test("a message under the wrong state, or an unknown one, is not a refusal of this", () => {
  // An unplanned error message is a description of the schema: only the
  // pairs raised on purpose are spoken.
  assert.equal(
    readTransferRefusal({ code: "XX000", message: "insufficient_balance" }),
    null,
  );
  assert.equal(
    readTransferRefusal({ code: "22023", message: "not enough COPPER" }),
    null,
  );
  assert.equal(
    readTransferRefusal({ code: "25001", message: "transfer_isolation" }),
    null,
  );
  assert.equal(readTransferRefusal(null), null);
  assert.equal(
    readTransferRefusal({ code: "42501", message: "toString" }),
    null,
  );
});

test("every reason has words in all three languages, and no dash", () => {
  for (const reason of TRANSFER_REASONS)
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const words = transferRefusalText(reason, lang, {
        mineralName: "Rubi",
        retryAfter: 5400,
        availableAt: "2026-12-12T10:00:00Z",
        limit: 10,
      });
      assert.ok(words.length > 10, `${reason} ${lang}`);
      assert.doesNotMatch(words, /\u2014/, `${reason} ${lang}`);
    }
  assert.match(
    transferRefusalText("daily_limit", "pt-BR", { retryAfter: 5400 }),
    /2 horas/,
  );
  assert.match(
    transferRefusalText("insufficient_balance", "en", { mineralName: "Ruby" }),
    /enough Ruby/,
  );
});

test("the steppers stop at the balance and at every ceiling left", () => {
  const allowance = {
    per_transfer: 10,
    day_minerals_left: 30,
    pair_minerals_left: 4,
  };
  assert.equal(stepperCeiling(7, 0, allowance), 4);
  assert.equal(stepperCeiling(7, 3, allowance), 1);
  assert.equal(stepperCeiling(7, 6, allowance), 0);
  assert.equal(
    stepperCeiling(2, 0, { ...allowance, pair_minerals_left: 15 }),
    2,
  );
  assert.equal(
    stepperCeiling(20, 4, { ...allowance, pair_minerals_left: 15 }),
    6,
  );
  // Before the allowance is read, only the balance.
  assert.equal(stepperCeiling(5, 0, null), 5);
});

test("five minerals or a ruby ask for confirmation, as the database does", () => {
  assert.equal(needsConfirmation({ COPPER: 4 }, 5), false);
  assert.equal(needsConfirmation({ COPPER: 3, IRON: 2 }, 5), true);
  assert.equal(needsConfirmation({ RUBY: 1 }, 5), true);
  assert.equal(needsConfirmation({ RUBY: 0, GOLD: 1 }, 5), false);
});

test("the note is checked for links the way the database checks it", () => {
  for (const linked of [
    "olha isso https://example.com",
    "entra em discord.gg/abcdef",
    "www.loja-de-minerios.com",
    "bit.ly/presente",
    "compre em minerios.shop",
  ])
    assert.ok(noteHasLink(linked), linked);
  for (const plain of [
    "valeu pela ajuda!",
    "e.g. um presente",
    "parabéns pelo 100%",
  ])
    assert.ok(!noteHasLink(plain), plain);
  assert.equal(
    cleanTransferNote("  valeu pela\n\n ajuda!  "),
    "valeu pela ajuda!",
  );
});

test("the wrapped gifts are the owner's received and unopened, oldest first", () => {
  const row = (
    id: string,
    sender: string,
    recipient: string,
    created_at: string,
    opened_at: string | null | undefined,
  ): WalletTransfer => ({
    id,
    sender_id: sender,
    recipient_id: recipient,
    note: null,
    created_at,
    opened_at,
    items: [{ mineral: "COPPER", amount: 1 }],
    sender_username: "a",
    sender_display_name: null,
    recipient_username: "b",
    recipient_display_name: null,
  });
  const gifts = closedGifts(
    [
      row("new", "x", "me", "2026-12-05T10:00:00Z", null),
      row("old", "y", "me", "2026-12-04T10:00:00Z", null),
      row("opened", "x", "me", "2026-12-03T10:00:00Z", "2026-12-03T11:00:00Z"),
      row("mine", "me", "x", "2026-12-05T11:00:00Z", null),
      // From a build before 0146: no field, no gift.
      row("legacy", "x", "me", "2026-12-02T10:00:00Z", undefined),
    ],
    "me",
  );
  assert.deepEqual(
    gifts.map((gift) => gift.id),
    ["old", "new"],
  );
});

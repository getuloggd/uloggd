import assert from "node:assert/strict";
import test from "node:test";
import {
  LIST_INVITATION_DAYS,
  LIST_PEOPLE_LIMIT,
  invitationDaysLeft,
  invitationRefusal,
} from "@/features/lists/list-invitations";
import { ApiError } from "@/shared/api/api-client";
import { isPushKind, pushMessage } from "@/features/notifications/push-copy";

/**
 * The contract of list invitations (0155) as the interface reads it: which
 * refusal the API's answer is, and how long an invitation has left. The
 * numbers match the database's (invite_list_collaborator and the table's
 * default), which tests/db/list-invitations holds.
 */

test("the limits are the database's", () => {
  assert.equal(LIST_PEOPLE_LIMIT, 20);
  assert.equal(LIST_INVITATION_DAYS, 30);
});

test("each refusal is told apart", () => {
  const refusal = (code: string, message: string, status = 400) =>
    invitationRefusal(new ApiError(code, message, status));
  assert.equal(refusal("invalid_request", "too many collaborators"), "limit");
  assert.equal(
    refusal(
      "rate_limited",
      "The account's own limit for this action is full.",
      429,
    ),
    "rate_limited",
  );
  assert.equal(refusal("conflict", "already collaborates", 409), "already");
  assert.equal(refusal("not_found", "profile not found", 404), "not_found");
  assert.equal(refusal("not_found", "invitation not found", 404), "not_found");
  assert.equal(refusal("forbidden", "The rules refuse this.", 403), "other");
  assert.equal(invitationRefusal(null), "other");
  assert.equal(invitationRefusal(new Error("network down")), "other");
});

test("days left round up and never go below zero", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.equal(invitationDaysLeft("2027-01-05T12:00:00Z", now), 30);
  assert.equal(invitationDaysLeft("2026-12-06T12:00:01Z", now), 1);
  assert.equal(invitationDaysLeft("2026-12-06T11:00:00Z", now), 0);
  assert.equal(invitationDaysLeft("not a date", now), 0);
});

test("the invitation and leaving notices have words in three languages", () => {
  for (const kind of [
    "list_invitation",
    "list_invitation_accepted",
    "list_collaborator_left",
  ]) {
    assert.ok(isPushKind(kind), `${kind} has no push copy`);
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const { title, body } = pushMessage(
        kind as "list_invitation",
        "Ana",
        "Lista dos amigos",
        lang,
      );
      assert.equal(title, "Lista dos amigos");
      assert.match(body, /^Ana \S/, `${kind} in ${lang} names who did it`);
      assert.doesNotMatch(body, /\u2014/);
    }
  }
});

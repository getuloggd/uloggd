import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@/shared/api/api-client";
import {
  commentErrorMessage,
  reasonOf,
} from "@/features/comments/components/comment-parts.tsx";

/**
 * A comment refused for the account's limit says so. The API answers every
 * limit as `rate_limited` in words of its own ("The account's own limit for
 * this action is full."), which no longer say "rate", and `reasonOf` passed
 * only those words on: a comment refused by the limit read "Não foi
 * possível concluir esta ação.", like a broken button.
 */

const LIMIT = new ApiError(
  "rate_limited",
  "The account's own limit for this action is full.",
  429,
  { retry_after: 60 },
);

test("a comment refused by the rate limit says to wait, in every language", () => {
  assert.equal(
    commentErrorMessage(reasonOf(LIMIT), "pt-BR"),
    "Você comentou muitas vezes. Aguarde um pouco.",
  );
  assert.equal(
    commentErrorMessage(reasonOf(LIMIT), "en"),
    "You are commenting too quickly. Please wait.",
  );
  assert.equal(
    commentErrorMessage(reasonOf(LIMIT), "es"),
    "Estás comentando demasiado rápido. Espera un poco.",
  );
});

test("other refusals keep their own words, and the unknown the generic one", () => {
  const blocked = new ApiError("forbidden", "interaction unavailable", 403);
  assert.equal(
    commentErrorMessage(reasonOf(blocked), "pt-BR"),
    "Vocês não podem interagir por causa de um bloqueio.",
  );
  const other = new ApiError("internal", "Something went wrong.", 500);
  assert.equal(
    commentErrorMessage(reasonOf(other), "pt-BR"),
    "Não foi possível concluir esta ação.",
  );
  assert.equal(
    commentErrorMessage(reasonOf(new Error("boom")), "en"),
    "Could not complete this action.",
  );
});

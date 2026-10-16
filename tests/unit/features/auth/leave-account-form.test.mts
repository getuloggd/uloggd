import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LeaveAccountForm,
  sendWithPushEndpoint,
} from "@/features/auth/components/leave-account-form.tsx";
import { PUSH_ENDPOINT_FIELD } from "@/features/notifications/push-endpoint.ts";

/**
 * "Sair" on the suspension page and in onboarding: one account leaves the
 * browser (`?scope=current`), and its push registration for this browser
 * goes with it. The route deletes it when the form carries the endpoint
 * (`tests/unit/server/auth/signout-push.test.mts`); this is the form side,
 * which used to send none, so a suspended account that had turned
 * notifications on here kept reaching this lock screen under the next
 * account.
 */

const ENDPOINT = "https://push.example/browser-endpoint";

test("the form posts this account's sign-out, with the endpoint field, without script", () => {
  const html = renderToStaticMarkup(
    createElement(
      LeaveAccountForm,
      { lang: "es", className: "flex" },
      createElement("button", { type: "submit" }, "Salir"),
    ),
  );
  assert.match(html, /<form [^>]*action="\/es\/auth\/signout\?scope=current"/);
  assert.match(html, /<form [^>]*method="post"/);
  assert.match(html, /<form [^>]*class="flex"/);
  assert.match(
    html,
    new RegExp(`<input type="hidden" name="${PUSH_ENDPOINT_FIELD}"/>`),
  );
  assert.match(html, /<button type="submit">Salir<\/button>/);
});

/** A form that records what its field held when it was sent. */
function form(field: { value: string } | null) {
  const sent: (string | null)[] = [];
  return {
    sent,
    form: { submit: () => void sent.push(field ? field.value : null) },
  };
}

test("with script, the browser's endpoint is in the field before the form goes", async () => {
  const field = { value: "" };
  const { sent, form: target } = form(field);
  await sendWithPushEndpoint(target, field, async () => ENDPOINT);
  assert.deepEqual(sent, [ENDPOINT]);
});

test("no subscription, a failed lookup or no field still signs out", async () => {
  for (const lookup of [
    async () => null,
    async () => {
      throw new Error("no service worker");
    },
  ]) {
    const field = { value: "" };
    const { sent, form: target } = form(field);
    await sendWithPushEndpoint(target, field, lookup);
    assert.deepEqual(sent, [""]);
  }
  const { sent, form: target } = form(null);
  await sendWithPushEndpoint(target, null, async () => ENDPOINT);
  assert.deepEqual(sent, [null]);
});

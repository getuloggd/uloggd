import assert from "node:assert/strict";
import test from "node:test";
import { renderAuthEmail } from "../../../../src/integrations/resend/auth-mailer.ts";

test("verification and recovery templates retain the token link in all supported locales", () => {
  for (const locale of ["pt-BR", "en", "es"] as const)
    for (const kind of ["verify-email", "reset-password"] as const) {
      const email = renderAuthEmail({
        to: "member@example.com",
        url: "https://uloggd.com/api/auth/verify-email?token=fixture&callbackURL=home",
        locale,
        kind,
      });
      assert.ok(email.subject.length > 10);
      assert.match(email.text, /token=fixture&callbackURL=home/);
      assert.match(email.html, /token=fixture&amp;callbackURL=home/);
      assert.ok(!email.html.includes("member@example.com"));
    }
});

test("the email action cannot inject HTML through its URL", () => {
  const email = renderAuthEmail({
    to: "member@example.com",
    url: 'https://uloggd.com/?token="<script>',
    locale: "en",
    kind: "reset-password",
  });
  assert.ok(!email.html.includes("<script>"));
  assert.match(email.html, /&quot;&lt;script&gt;/);
});

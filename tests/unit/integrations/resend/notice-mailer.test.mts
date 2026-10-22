import assert from "node:assert/strict";
import test from "node:test";
import { renderNoticeEmail } from "../../../../src/integrations/resend/notice-mailer.ts";

test("a notice with an action carries its link in both bodies", () => {
  const email = renderNoticeEmail({
    to: "owner@example.com",
    locale: "en",
    subject: "Approved",
    paragraphs: ["Your game is live."],
    action: { label: "Open", url: "https://uloggd.com/en/developers?a=1&b=2" },
  });
  assert.match(
    email.text,
    /Open: https:\/\/uloggd\.com\/en\/developers\?a=1&b=2$/,
  );
  assert.match(
    email.html,
    /href="https:\/\/uloggd\.com\/en\/developers\?a=1&amp;b=2"/,
  );
});

test("a message to the team has no action, and what a visitor wrote is escaped", () => {
  const email = renderNoticeEmail({
    to: "contact@uloggd.com",
    locale: "pt-BR",
    subject: "Contato: Outro, de <b>Ada</b>",
    paragraphs: ["De: Ada <ada@example.com>", '<img src=x onerror="alert(1)">'],
    replyTo: "ada@example.com",
  });
  assert.ok(!email.html.includes("<a "), "no button without an action");
  assert.ok(!email.text.includes("undefined"));
  assert.ok(email.text.endsWith('<img src=x onerror="alert(1)">'));
  assert.ok(!email.html.includes("<img"));
  assert.ok(!email.html.includes("<b>"));
  assert.match(email.html, /De: Ada &lt;ada@example\.com&gt;/);
});

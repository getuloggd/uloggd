import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Infractions } from "@/features/settings/components/account-settings";
import type { InfractionEntry } from "@/features/moderation/infractions";

/**
 * The infractions card used to say "2 registros" and nothing else. The
 * account state now carries the record behind the count, and the card lists
 * it: what each entry was, in the reader's language (the database stores the
 * kind in Portuguese), until when, and the moderator's words.
 */

const history: InfractionEntry[] = [
  {
    id: "i2",
    reason: "Suspensão",
    details: "Removido por violar as regras da comunidade.",
    expires_at: "2026-11-20T12:00:00.000Z",
    created_at: "2026-10-01T12:00:00.000Z",
  },
  {
    id: "i1",
    reason: "Aviso",
    details: "Spoiler sem aviso na avaliação.",
    expires_at: "2026-10-08T12:00:00.000Z",
    created_at: "2026-09-01T12:00:00.000Z",
  },
];

function card(
  props: Partial<{
    count: number | null;
    history: InfractionEntry[] | null;
    lang: "pt-BR" | "en" | "es";
  }>,
) {
  return renderToStaticMarkup(
    createElement(Infractions, {
      count: 2,
      history,
      appealHref: "/pt-BR/safety",
      lang: "pt-BR",
      ...props,
    }),
  ).replace(/<!-- -->/g, "");
}

test("the card lists the record behind the count", () => {
  const html = card({});
  assert.match(html, /2 registros/);
  const items = html.match(/<li[\s>]/g) ?? [];
  assert.equal(items.length, 2);
  // Newest first, as the API sends it, each kind in the reader's words.
  assert.ok(html.indexOf("Suspensão") < html.indexOf("Aviso"));
  // A suspension says until when; a warning has no end to speak of.
  assert.equal((html.match(/Até /g) ?? []).length, 1);
  assert.match(html, /Spoiler sem aviso na avaliação\./);
});

test("the stored Portuguese kinds and fallback read in each language", () => {
  const english = card({ lang: "en" });
  assert.match(english, />Suspension</);
  assert.match(english, />Warning</);
  assert.match(english, /Removed for breaking the community guidelines\./);
  const spanish = card({ lang: "es" });
  assert.match(spanish, />Suspensión</);
  assert.match(spanish, /Hasta el /);
});

test("without the history, or with a clean record, there is no list", () => {
  // A build of the API from before the field: the count alone, as before.
  assert.doesNotMatch(card({ history: null }), /<ol/);
  assert.doesNotMatch(card({ count: 0, history: [] }), /<ol/);
  assert.match(card({ count: 0, history: [] }), /Conta em situação regular/);
  // The count could not be read: no list, a way to try again.
  assert.match(
    card({ count: null, history: null }),
    /Recarregue a página para tentar de novo\./,
  );
});

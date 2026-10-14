import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ClaimPanel,
  reviewPlayHref,
} from "@/features/arcade/components/moderation/arcade-item";
import { arcadeFailure } from "@/features/arcade/components/moderation/arcade-request";
import { ReportTarget } from "@/features/moderation/components/report-target";
import { parseQueueState } from "@/features/moderation/queue-filters";
import type { ArcadeReviewItem } from "@/features/arcade/contracts";
import type { CaseTarget } from "@/features/moderation/types";
import type { UiLang } from "@/shared/i18n/ui-text";
import { PLAYER_PATH_PATTERNS } from "@/shared/security/content-security-policy";

/**
 * An Arcade game in the moderation console: removed from Arcade, it is still
 * the evidence of its case, with the store text a report can be about; a
 * review that left the queue under the reviewer is said in the reviewer's
 * words; the review page closes back to the review it was opened from; and
 * the play counter promises no cadence of its own.
 */

const APP = "4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";
const RELEASE = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";

function game(extra: Partial<CaseTarget> = {}): CaseTarget {
  return {
    kind: "ARCADE_APP",
    id: APP,
    exists: true,
    deleted: false,
    title: "Pixel Quest",
    slug: "pixel-quest",
    status: "listed",
    excerpt: "O jogo oficial do seu banco",
    body: "Digite a senha do banco para salvar o progresso.",
    entry_url: "https://pixel.studio.dev/",
    owner: { avatar_url: null, username: "studio", display_name: null },
    ...extra,
  } as CaseTarget;
}

function render(target: CaseTarget, full = true) {
  return renderToStaticMarkup(
    createElement(ReportTarget, {
      target,
      reason: "SCAM",
      lang: "pt-BR",
      full,
    }),
  ).replace(/<!-- -->/g, "");
}

test("a game removed from Arcade is still its case's evidence, not a deleted comment", () => {
  const html = render(game({ status: "removed", deleted: true }));
  assert.doesNotMatch(html, /Comentário/);
  assert.match(html, /data-arcade-evidence/);
  assert.match(html, /Removido/);
  assert.match(html, /arcade\/pixel-quest/);
  assert.match(html, /https:\/\/pixel\.studio\.dev\//);
});

test("the store text a report is about is shown: the description in a case, the tagline in the list", () => {
  const full = render(game());
  assert.match(full, /Digite a senha do banco para salvar o progresso\./);
  assert.match(full, /O jogo oficial do seu banco/);
  const preview = render(game(), false);
  assert.match(preview, /O jogo oficial do seu banco/);
  assert.doesNotMatch(preview, /Digite a senha/);
});

test("a review that left the queue under the reviewer is said in the reviewer's words", () => {
  for (const reason of ["release_locked", "listing_locked"]) {
    const said = arcadeFailure(
      { error: "refused", reason, retryAfter: null },
      "pt-BR",
    );
    assert.match(said, /saiu da revisão/);
    assert.doesNotMatch(said, /Crie um novo lançamento/);
  }
  assert.match(
    arcadeFailure(
      { error: "refused", reason: "release_locked", retryAfter: null },
      "es",
    ),
    /salió de la revisión/,
  );
});

test("the review page is the pinned path and carries the review it closes back to", () => {
  for (const [kind, id] of [
    ["release", RELEASE],
    ["rereview", APP],
  ] as const) {
    const href = reviewPlayHref("pt-BR", RELEASE, kind, id);
    const url = new URL(href, "https://uloggd.com");
    // The proxy pins its policy on the path alone.
    assert.match(url.pathname, PLAYER_PATH_PATTERNS.review);
    const item = url.searchParams.get("item");
    assert.equal(item, `${kind}:${id}`);
    // The console opens that review from the same parameter.
    assert.equal(
      parseQueueState(new URLSearchParams({ view: "arcade", item: item! }))
        .item,
      `${kind}:${id}`,
    );
  }
});

test("the play counter's hint names no cadence: how often a play is written is the heartbeat's", () => {
  // A reviewer's play is written on every beat; the hint once said every
  // 2 minutes, the write interval of a player's play, which it is not.
  const item = {
    item_kind: "release",
    id: RELEASE,
    release: { id: RELEASE },
    claim: {
      claimed_until: "2026-10-13T12:00:00.000Z",
      mine: true,
      persona: { subject: "persona", nickname: "Visitante 12" },
      played_seconds: 60,
    },
  } as unknown as ArcadeReviewItem;
  for (const lang of ["pt-BR", "en", "es"] as UiLang[]) {
    const html = renderToStaticMarkup(
      createElement(ClaimPanel, {
        lang,
        kind: "release",
        item,
        played: 60,
        pending: null,
        onClaim: () => {},
        onRelease: () => {},
      }),
    ).replace(/<!-- -->/g, "");
    assert.match(html, /data-arcade-played[^-]/);
    const hint = /data-arcade-played-hint="[^"]*">([^<]*)</.exec(html)?.[1];
    assert.ok(hint, lang);
    assert.doesNotMatch(hint, /\d/, lang);
  }
});

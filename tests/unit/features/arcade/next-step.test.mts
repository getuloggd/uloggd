import assert from "node:assert/strict";
import test from "node:test";
import type {
  ArcadeOwnerSummary,
  ArcadeOwnerView,
  Listing,
  Release,
} from "@/features/arcade/contracts";
import {
  arcadeNextStep,
  isActionable,
  summaryFromOwnerView,
  type NextStepKey,
} from "@/features/arcade/components/portal/next-step";

/**
 * What the portal tells a developer to do next with their Arcade game: one
 * sentence and one link for each state the apps list's summary can be in,
 * the first that holds winning, and the overview's owner view reduced to
 * the same summary, so the home and the overview never disagree.
 */

const APP = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";
const EM_DASH = String.fromCharCode(0x2014);

function summary(
  extra: Partial<Omit<ArcadeOwnerSummary, "listing" | "releases">> & {
    listing?: Partial<ArcadeOwnerSummary["listing"]>;
    releases?: Partial<ArcadeOwnerSummary["releases"]>;
  } = {},
): ArcadeOwnerSummary {
  const { listing, releases, ...rest } = extra;
  return {
    slug: "neon-run",
    status: "draft",
    hidden_reason: null,
    notice: null,
    live_release_number: null,
    data_events: { pending: 0, held: 0, failed: 0 },
    ...rest,
    listing: {
      approved: false,
      pending: null,
      draft: false,
      rejected: false,
      ...listing,
    },
    releases: {
      draft: 0,
      pending: 0,
      ready: 0,
      rejected_latest: false,
      ...releases,
    },
  };
}

const live = summary({
  status: "listed",
  live_release_number: 2,
  listing: { approved: true },
});

const STATES: [NextStepKey, ArcadeOwnerSummary, RegExp][] = [
  [
    "removed",
    summary({ status: "removed", listing: { approved: true } }),
    /^Removido do Arcade\.$/,
  ],
  [
    "suspended",
    summary({ ...live, status: "suspended", notice: "suspended" }),
    /^Suspenso pela moderação\.$/,
  ],
  ["flagged", summary({ ...live, notice: "flagged" }), /^Bloqueado/],
  [
    "hidden_reports",
    summary({
      ...live,
      status: "hidden",
      hidden_reason: "reports",
      notice: "hidden",
    }),
    /^Fora do ar enquanto a moderação analisa denúncias\.$/,
  ],
  [
    "hidden_invariant",
    summary({
      ...live,
      status: "hidden",
      hidden_reason: "invariant",
      notice: "hidden",
    }),
    /falhou duas vezes/,
  ],
  [
    "hidden_provider_change",
    summary({
      ...live,
      status: "hidden",
      hidden_reason: "provider_change",
      notice: "hidden",
    }),
    /provedor de hospedagem mudou/,
  ],
  [
    "data_events_failing",
    summary({ ...live, data_events: { pending: 2, held: 0, failed: 1 } }),
    /seu servidor não está recebendo/,
  ],
  ["no_listing", summary(), /preencher a página da loja/],
  [
    "no_release",
    summary({ listing: { draft: true } }),
    /criar um lançamento com a URL/,
  ],
  [
    "rejected",
    summary({
      listing: { pending: "submitted" },
      releases: { rejected_latest: true },
    }),
    /^Recusado na revisão/,
  ],
  [
    "draft_release",
    summary({ listing: { draft: true }, releases: { draft: 1 } }),
    /verificar a URL, testar e enviar/,
  ],
  [
    "listing_draft",
    summary({
      listing: { draft: true },
      releases: { draft: 1, pending: 0, ready: 0 },
      live_release_number: 1,
    }),
    /enviar a página da loja para revisão/,
  ],
  [
    "in_review",
    summary({ listing: { pending: "in_review" }, releases: { pending: 1 } }),
    /^Em revisão\./,
  ],
  [
    "approved",
    summary({ listing: { approved: true }, releases: { ready: 1 } }),
    /torne o lançamento ao vivo/,
  ],
  ["live", live, /^Tudo em dia\. .*novo lançamento\.$/],
];

test("each state gives its own step, in three languages, with one link", () => {
  for (const [key, state, words] of STATES) {
    const step = arcadeNextStep(state);
    assert.equal(step.key, key, `${key} gave ${step.key}`);
    assert.match(step.text[0], words, key);
    for (const text of [...step.text, ...step.action.label]) {
      assert.ok(text.trim().length > 0, key);
      assert.ok(!text.includes(EM_DASH), key);
    }
    assert.notEqual(step.text[0], step.text[1], `${key} is not translated`);
    assert.notEqual(step.text[1], step.text[2], `${key} is not translated`);
    const href = step.action.href("pt-BR", APP);
    assert.ok(href.startsWith("/pt-BR/"), href);
    assert.doesNotMatch(href, /\/play(\/|$)/, `${key} links a player: ${href}`);
  }
  assert.equal(new Set(STATES.map(([key]) => key)).size, STATES.length);
});

test("each step links where the work is", () => {
  const where = (state: ArcadeOwnerSummary) =>
    arcadeNextStep(state).action.href("en", APP);
  const base = `/en/developers/applications/${APP}/arcade`;
  assert.equal(where(summary()), `${base}/listing`);
  assert.equal(
    where(summary({ listing: { draft: true } })),
    `${base}/releases`,
  );
  // A live game with nothing waiting: the guide's part on what may change
  // behind its URL (its releases are the live release card's own link).
  assert.equal(
    where(live),
    "/en/developers/docs/arcade/hosting#what-may-change",
  );
  assert.equal(
    where(
      summary({ ...live, data_events: { pending: 0, held: 0, failed: 3 } }),
    ),
    `${base}/players`,
  );
  assert.equal(where(summary({ ...live, status: "suspended" })), base);
  // A refused store page goes to its reasons on the store page; a refused
  // release to the releases.
  assert.equal(
    where(
      summary({
        listing: { rejected: true },
        releases: { draft: 1 },
      }),
    ),
    `${base}/listing`,
  );
  assert.equal(
    where(
      summary({
        listing: { approved: true },
        releases: { rejected_latest: true },
      }),
    ),
    `${base}/releases`,
  );
  const labels = arcadeNextStep(live).action.label;
  assert.deepEqual(labels, [
    "O que pode mudar",
    "What can change",
    "Qué puede cambiar",
  ]);
});

test("a live game with nothing waiting says what a change would need, not where it is", () => {
  // Its state (on the air, at its address) is the pill's and the overview's
  // state card's to say; the step must not repeat it.
  const step = arcadeNextStep(live);
  assert.deepEqual(step.text, [
    "Tudo em dia. Mudanças além do que foi revisado pedem um novo lançamento.",
    "All set. Changes beyond what was reviewed need a new release.",
    "Todo en orden. Los cambios que van más allá de lo revisado requieren un nuevo lanzamiento.",
  ]);
  for (const text of step.text)
    assert.doesNotMatch(text, /No ar|Live at|En vivo|uloggd\.com\/arcade/);
  assert.equal(step.action.place, "guide");
  assert.equal(
    step.action.href("es", APP),
    "/es/developers/docs/arcade/hosting#what-may-change",
  );
  // Nothing waits on the developer, so the way there is not the main action.
  assert.notEqual(step.tone, "brand");
  assert.notEqual(step.tone, "success");
});

test("a blocked game is never live, whatever else holds", () => {
  for (const extra of [
    {},
    { releases: { ready: 2 } },
    { data_events: { pending: 0, held: 0, failed: 4 } },
  ]) {
    const step = arcadeNextStep(
      summary({ ...live, ...extra, notice: "flagged" }),
    );
    assert.equal(step.key, "flagged");
    assert.doesNotMatch(step.text.join(" "), /No ar|Live at|En vivo/);
    assert.notEqual(step.action.place, "store");
  }
});

test("only the steps that name the game's state have nothing to do", () => {
  // The overview draws no next step for these rare states: its state card,
  // right below, is the whole story. A live game keeps its step.
  const stateOnly = STATES.filter(
    ([, state]) => !isActionable(arcadeNextStep(state)),
  ).map(([key]) => key);
  assert.deepEqual(stateOnly, [
    "removed",
    "suspended",
    "flagged",
    "hidden_reports",
  ]);
});

test("a refused store page stops counting once a newer one is in review", () => {
  const step = arcadeNextStep(
    summary({
      ...live,
      listing: { approved: true, rejected: true, pending: "submitted" },
    }),
  );
  assert.equal(step.key, "in_review");
});

// --- The owner view, reduced -------------------------------------------

function listing(status: string, number: number): Listing {
  return { id: `listing-${number}`, number, status } as Listing;
}

function release(
  number: number,
  status: string,
  extra: Partial<Release> = {},
): Release {
  return {
    id: `release-${number}`,
    number,
    status,
    live: false,
    previous_live: false,
    ...extra,
  } as Release;
}

function view(extra: Partial<ArcadeOwnerView> = {}): ArcadeOwnerView {
  return {
    id: APP,
    slug: "neon-run",
    status: "draft",
    hidden_reason: null,
    created_at: "2026-10-01T12:00:00Z",
    listed_at: null,
    removed_at: null,
    live_release_id: null,
    previous_live_release_id: null,
    listing: { approved: null, pending: null, draft: null, rejected: null },
    releases: [],
    data_events: { pending: 0, failed: 0, oldest_pending_at: null },
    events: [],
    notice: null,
    ...extra,
  };
}

test("a release that was live before does not ask to be made live", () => {
  const reduced = summaryFromOwnerView(
    view({
      status: "listed",
      listed_at: "2026-10-03T12:00:00Z",
      live_release_id: "release-2",
      previous_live_release_id: "release-1",
      listing: {
        approved: listing("approved", 1),
        pending: null,
        draft: null,
        rejected: null,
      },
      releases: [
        release(2, "approved", { live: true }),
        release(1, "approved", { previous_live: true }),
      ],
    }),
  );
  assert.equal(reduced.releases.ready, 0);
  assert.equal(reduced.live_release_number, 2);
  assert.equal(arcadeNextStep(reduced).key, "live");

  // A newer approved one does.
  const newer = summaryFromOwnerView(
    view({
      status: "listed",
      live_release_id: "release-2",
      listing: {
        approved: listing("approved", 1),
        pending: null,
        draft: null,
        rejected: null,
      },
      releases: [
        release(3, "approved"),
        release(2, "approved", { live: true }),
        release(1, "approved"),
      ],
    }),
  );
  assert.equal(newer.releases.ready, 1);
  assert.equal(arcadeNextStep(newer).key, "approved");
});

test("the owner view reduces to the summary the apps list reads", () => {
  const fixtures: [ArcadeOwnerView, ArcadeOwnerSummary][] = [
    [view(), summary()],
    [
      view({
        listing: {
          approved: null,
          pending: listing("in_review", 2),
          draft: null,
          rejected: listing("rejected", 1),
        },
        releases: [
          release(3, "rejected"),
          release(2, "submitted"),
          release(1, "draft"),
        ],
        data_events: {
          pending: 1,
          held: 2,
          failed: 0,
          oldest_pending_at: null,
        },
      }),
      summary({
        listing: { pending: "in_review", rejected: true },
        releases: { draft: 1, pending: 1, rejected_latest: true },
        data_events: { pending: 1, held: 2, failed: 0 },
      }),
    ],
    [
      view({
        status: "hidden",
        hidden_reason: "provider_change",
        notice: {
          kind: "hidden",
          reason: "provider_change",
          at: "2026-10-12T12:00:00Z",
        },
        live_release_id: "release-1",
        listing: {
          approved: listing("approved", 1),
          pending: null,
          draft: listing("draft", 2),
          rejected: null,
        },
        releases: [
          release(2, "in_review"),
          release(1, "approved", { live: true }),
        ],
      }),
      summary({
        status: "hidden",
        hidden_reason: "provider_change",
        notice: "hidden",
        live_release_number: 1,
        listing: { approved: true, draft: true },
        releases: { pending: 1 },
      }),
    ],
    [
      view({
        status: "listed",
        notice: {
          kind: "flagged",
          reason: "Formulário falso",
          at: "2026-10-12T12:00:00Z",
        },
        live_release_id: "release-1",
        listing: {
          approved: listing("approved", 1),
          pending: null,
          draft: null,
          rejected: null,
        },
        releases: [release(1, "approved", { live: true })],
      }),
      summary({
        status: "listed",
        notice: "flagged",
        live_release_number: 1,
        listing: { approved: true },
      }),
    ],
  ];
  for (const [owner, expected] of fixtures) {
    const reduced = summaryFromOwnerView(owner);
    assert.deepEqual(reduced, expected);
    assert.equal(arcadeNextStep(reduced).key, arcadeNextStep(expected).key);
  }
});

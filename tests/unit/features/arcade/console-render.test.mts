import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ARCADE_HIDDEN_REASONS,
  ARCADE_PUBLISHED_STATES,
  ARCADE_REREVIEW_SOURCES,
  ARCADE_SETTING_RANGES,
  type ArcadeAccessOverview,
  type ArcadePublishedItem,
  type ArcadeReportHold,
  type ArcadeReportHoldCapStanding,
  type ArcadeReportHoldCaps,
  type ArcadeReportHoldMode,
  type ArcadeReviewNetwork,
} from "@/features/arcade/contracts";
import { ArcadeAccessCards } from "@/features/arcade/components/moderation/arcade-access";
import { networkMark } from "@/features/arcade/components/moderation/arcade-item";
import {
  hiddenReasonLabel,
  queueNetworkLabel,
  rereviewSourceLabel,
  timelineLabel,
  timelineSuffix,
} from "@/features/arcade/components/moderation/arcade-labels";
import {
  PublishedGame,
  publishedStateLabel,
} from "@/features/arcade/components/moderation/arcade-published";
import {
  arcadeAct,
  arcadeFailure,
  readArcadeDomain,
  readArcadeOpenReports,
  readArcadePublished,
} from "@/features/arcade/components/moderation/arcade-request";
import { ArcadeAccessSkeleton } from "@/features/arcade/components/moderation/arcade-skeletons";
import { ArcadeTimeline } from "@/features/arcade/components/moderation/arcade-timeline";
import {
  NetworkFacts,
  PublisherFacts,
  escapedHost,
} from "@/features/arcade/components/moderation/release-facts";
import {
  ReportHoldCapsNotice,
  ReportHoldCapsPill,
  releaseHoldOption,
  reportHoldCapLines,
  reportHoldCapsSummary,
  reportHoldState,
  reportHoldText,
} from "@/features/arcade/components/moderation/report-hold";

/**
 * The staff console's Arcade view for phase 2b, as it renders: Acesso with
 * open publishing locked until the approved terms are published, every new
 * setting in the range the database holds it to (the child safety cap
 * beside the volume one), the publisher blocks and the network denylist;
 * the review's network card, which shows an international host's decoded
 * form only escaped beside the ASCII one, and its publisher card;
 * Publicados with a game a report hold hid or is about to hide, its
 * sentence and its action; a daily cap that stopped the holds, in
 * Publicados and in Acesso; the hold's lines on the timeline; the reads'
 * shape guards and the refusals' `field` and `detail`, and the reviewer's
 * own words for a domain too young; the queue row's network label; and the
 * Acesso placeholder in the shape of its cards.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);
const render = (node: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(node).replace(/<!-- -->/g, "");

/** A cap no hold used today; a cap of 0 is full all the same, as 0132 says. */
const unusedCap = (cap: number) => ({
  used: 0,
  cap,
  full: cap === 0,
  room_at: null,
  stopped: 0,
  stopped_at: null,
});

function overview(
  settings: Partial<ArcadeAccessOverview["settings"]> = {},
): ArcadeAccessOverview {
  return {
    publishers: [],
    reviewers: [],
    denylist: [
      {
        pattern: "*.hwcdn.net",
        reason: "shared origin",
        active: true,
        added_at: "2026-10-01T12:00:00Z",
      },
    ],
    publisher_blocks: [
      {
        profile_id: "0f0e0d0c-0b0a-4908-8706-050403020100",
        username: "golpista",
        reason: `Contas clonadas${String.fromCharCode(0x202e)}exe`,
        added_at: "2026-10-10T12:00:00Z",
      },
    ],
    network_denylist: [
      {
        kind: "asn",
        value: "64500",
        action: "deny",
        reason: "Hospedagem de phishing",
        added_at: "2026-10-11T12:00:00Z",
      },
      {
        kind: "registrar",
        value: "Registrar Barato Ltda",
        action: "flag",
        reason: null,
        added_at: "2026-10-12T12:00:00Z",
      },
    ],
    settings: {
      require_staff_passkey: true,
      min_player_age: 16,
      terms_version: "2026-10-13",
      consent_version: "2026-10-13",
      rereview_sample_size: 3,
      open_publishing: false,
      open_publishing_min_terms: null,
      open_publisher_app_limit: 3,
      allow_idn: false,
      network_lookups: false,
      min_domain_age_days: 0,
      report_hold_mode: "off",
      report_hold_threshold: 3,
      report_hold_window_hours: 24,
      report_hold_daily_cap: 5,
      report_hold_child_safety_daily_cap: 5,
      ...settings,
    },
    global_kill: false,
    // No hold applied today, against the caps above (0132).
    report_holds: {
      mode: settings.report_hold_mode ?? "off",
      volume: unusedCap(settings.report_hold_daily_cap ?? 5),
      child_safety: unusedCap(settings.report_hold_child_safety_daily_cap ?? 5),
    },
  };
}

const access = (lang: (typeof LANGS)[number], value = overview()) =>
  render(
    createElement(ArcadeAccessCards, {
      lang,
      overview: value,
      onChanged: () => {},
    }),
  );

/** The `<input>` of a number setting, by its `data-setting`. */
function numberInput(html: string, name: string) {
  const form = new RegExp(`data-setting="${name}"[\\s\\S]*?<input[^>]*>`).exec(
    html,
  );
  assert.ok(form, `${name} is not drawn`);
  return form[0];
}

test("open publishing stays locked until the terms counsel approved are published", () => {
  const locked = {
    "pt-BR":
      "Bloqueada até a versão dos termos aprovada pela assessoria ser publicada.",
    en: "Locked until the terms version approved by counsel is published.",
    es: "Bloqueada hasta que se publique la versión de los términos aprobada por la asesoría.",
  };
  for (const lang of LANGS) {
    const html = access(lang);
    assert.ok(html.includes(locked[lang]), lang);
    assert.match(
      html,
      /data-setting="open_publishing"[\s\S]*?role="switch" aria-checked="false"[^>]*disabled=""/,
      lang,
    );
  }
  // Published at or after the approved version: the switch can be turned on.
  const ready = access(
    "pt-BR",
    overview({ open_publishing_min_terms: "2026-10-13" }),
  );
  assert.doesNotMatch(ready, /data-open-publishing-locked/);
  assert.doesNotMatch(
    ready,
    /data-setting="open_publishing"[\s\S]*?role="switch"[^>]*disabled=""/,
  );
  // A newer approved version than the one published keeps it locked.
  assert.match(
    access("pt-BR", overview({ open_publishing_min_terms: "2026-12-01" })),
    /data-open-publishing-locked/,
  );
  // Already on (a migration set it): it may always be turned off.
  const on = access("pt-BR", overview({ open_publishing: true }));
  assert.doesNotMatch(on, /data-open-publishing-locked/);
  assert.match(
    on,
    /data-setting="open_publishing"[\s\S]*?role="switch" aria-checked="true"/,
  );
});

test("every 2b setting is drawn in the range the database holds it to", () => {
  const html = access("pt-BR");
  for (const name of [
    "min_domain_age_days",
    "report_hold_threshold",
    "report_hold_window_hours",
    "report_hold_daily_cap",
    "report_hold_child_safety_daily_cap",
  ] as const) {
    const input = numberInput(html, name);
    const [min, max] = ARCADE_SETTING_RANGES[name];
    assert.match(input, new RegExp(`min="${min}"`), name);
    assert.match(input, new RegExp(`max="${max}"`), name);
    assert.match(input, /type="number"/, name);
  }
  // One decimal place for the threshold (numeric(4,1)); whole numbers else.
  assert.match(numberInput(html, "report_hold_threshold"), /step="0.1"/);
  assert.match(numberInput(html, "report_hold_daily_cap"), /step="1"/);
  // The child safety cap stands right after the volume cap, in one grid.
  const volume = html.indexOf('data-setting="report_hold_daily_cap"');
  const child = html.indexOf(
    'data-setting="report_hold_child_safety_daily_cap"',
  );
  assert.ok(volume > 0 && child > volume);
  assert.equal(
    html.slice(volume, child).match(/data-setting="/g)?.length,
    1,
    "nothing between the two caps",
  );
  // The switches and the menus, each with its current value.
  for (const name of [
    "allow_idn",
    "network_lookups",
    "report_hold_mode",
    "open_publisher_app_limit",
  ])
    assert.match(html, new RegExp(`data-setting="${name}"`), name);
  assert.match(html, /Desligada/);
  for (const lang of LANGS) {
    const said = access(lang);
    assert.ok(!said.includes(EM_DASH), lang);
    // No native tooltips: developer and staff text is shown, not hovered.
    assert.doesNotMatch(said, /\stitle="/, lang);
  }
});

test("the publisher blocks and the network denylist list their entries as text", () => {
  const html = access("pt-BR");
  const block = /data-publisher-block="golpista"[\s\S]*?<\/li>/.exec(html)?.[0];
  assert.ok(block);
  assert.match(block, /@golpista/);
  // The reason is staff's text, cleaned of what would reorder it.
  assert.match(block, /Contas clonadasexe/);
  assert.match(block, />Retirar</);
  const asn = /data-network-entry="asn:64500"[\s\S]*?<\/li>/.exec(html)?.[0];
  assert.ok(asn);
  assert.match(asn, />AS64500</);
  assert.match(asn, />Recusa</);
  assert.match(asn, /Hospedagem de phishing/);
  assert.match(
    html,
    /data-network-entry="registrar:Registrar Barato Ltda"[\s\S]*?Só marca/,
  );
  // The host denylist offers the whole domain of a host.
  assert.match(html, /data-access-card="host-denylist"[\s\S]*?Domínio inteiro/);
  assert.match(access("en"), /Whole domain/);
  assert.match(access("es"), /Dominio completo/);
});

test("the Acesso placeholder draws its nine cards in the grid they load into", () => {
  const skeleton = render(createElement(ArcadeAccessSkeleton));
  const loaded = access("pt-BR");
  const cards = (html: string) =>
    html.match(/rounded-12 border border-edge bg-panel p-3\.5 sm:p-4\.5/g)
      ?.length;
  assert.equal(cards(skeleton), 9);
  assert.equal(cards(loaded), 9);
  const grid = "grid min-w-0 gap-3 p-3 sm:p-4 lg:grid-cols-2";
  assert.ok(skeleton.includes(grid) && loaded.includes(grid));
  assert.match(skeleton, /skeleton-block/);
  // The placeholder never moves on its own (no entrance animation).
  assert.doesNotMatch(skeleton, /animate-|motion-safe:/);
});

const network: ArcadeReviewNetwork = {
  registrable_domain: "xn--pypal-4ve.com",
  host_unicode: "pаypal.com",
  registrar: "Registrar Barato Ltda",
  registered_at: "2026-10-01T00:00:00Z",
  domain_age_days: 14,
  asns: [{ asn: 13335, holder: "Cloudflare, Inc." }],
  flags: [
    { kind: "asn", value: "13335", action: "flag", reason: "Muitos golpes" },
  ],
  same_domain_accounts: 2,
  same_domain_banned: 1,
};

test("the network card shows a decoded host only escaped, beside its ASCII form", () => {
  assert.equal(escapedHost("pаypal.com"), "p\\u{430}ypal.com");
  assert.equal(escapedHost("plain.example"), "plain.example");
  assert.equal(escapedHost("a‮b"), "a\\u{202e}b");
  const html = render(
    createElement(NetworkFacts, {
      network,
      host: "xn--pypal-4ve.com",
      lang: "pt-BR",
    }),
  );
  // The look-alike never reaches the page as the name it imitates.
  assert.ok(!html.includes("pаypal"));
  assert.match(html, /p\\u\{430\}ypal\.com/);
  assert.match(html, /xn--pypal-4ve\.com/);
  assert.match(html, /Registrar Barato Ltda/);
  assert.match(html, /há 14 dias/);
  assert.match(html, />AS13335</);
  assert.match(html, /Cloudflare, Inc\./);
  assert.match(html, /data-network-flags[\s\S]*?Só marca[\s\S]*?Muitos golpes/);
  assert.match(html, /2 contas, 1 suspensa/);
  assert.doesNotMatch(html, /\stitle="/);
  // An ASCII host has nothing to decode, and a fact never looked up says so.
  const plain = render(
    createElement(NetworkFacts, {
      network: {
        ...network,
        host_unicode: null,
        registrar: null,
        registered_at: null,
        domain_age_days: null,
        asns: [],
        flags: [],
        same_domain_accounts: 0,
        same_domain_banned: 0,
      },
      host: "studio.dev",
      lang: "en",
    }),
  );
  assert.doesNotMatch(plain, /data-host-escaped/);
  assert.doesNotMatch(plain, /data-network-flags/);
  assert.match(plain, /Not known/);
  // RDAP's text is capped like any developer's.
  const long = render(
    createElement(NetworkFacts, {
      network: { ...network, registrar: "R".repeat(500) },
      host: null,
      lang: "es",
    }),
  );
  assert.ok(!long.includes("R".repeat(201)));
  assert.equal(networkMark(null), null);
  assert.equal(networkMark(network), "flag");
  assert.equal(
    networkMark({
      ...network,
      flags: [...network.flags, { ...network.flags[0], action: "deny" }],
    }),
    "deny",
  );
});

test("the publisher card says whether the developer was invited", () => {
  const card = (invited: boolean, open: boolean, lang: "pt-BR" | "en") =>
    render(
      createElement(PublisherFacts, {
        publisher: {
          invited,
          open_publishing: open,
          account_age_days: 45,
        },
        username: "estudio",
        lang,
      }),
    );
  assert.match(card(true, false, "pt-BR"), />Convidado</);
  assert.match(
    card(false, true, "pt-BR"),
    />Sem convite, pela publicação aberta</,
  );
  assert.match(card(false, false, "en"), />Not invited</);
  assert.match(card(true, true, "pt-BR"), /45 dias/);
  assert.match(card(true, true, "pt-BR"), /@estudio/);
});

const hold = (extra: Partial<ArcadeReportHold> = {}): ArcadeReportHold => ({
  state: "applied",
  kind: "volume",
  due_at: null,
  applied_at: "2026-10-15T10:00:00Z",
  released_at: null,
  reporters: 2,
  window_hours: 24,
  top_reason: "SCAM",
  ...extra,
});

function published(extra: Partial<ArcadePublishedItem>): ArcadePublishedItem {
  return {
    app_id: "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c",
    slug: "neon-run",
    name: "Neon Run",
    icon_url: null,
    status: "listed",
    hidden_reason: null,
    live_release_id: "7b4f3d2e-1c5e-4f8b-8d3c-2e1f6a7b8c9d",
    entry_url: "https://neon.studio.dev/",
    last_check: null,
    changed_since_approval: false,
    data_events: { pending: 0, failed: 0 },
    flagged: false,
    open_reports: 2,
    listed_at: "2026-09-01T12:00:00Z",
    timeline: [],
    last_reviewed_at: "2026-09-01T12:00:00Z",
    rereview: null,
    report_hold: null,
    ...extra,
  };
}

const game = (item: ArcadePublishedItem, lang: (typeof LANGS)[number]) =>
  render(
    createElement(PublishedGame, {
      lang,
      item,
      quarterDays: 90,
      onChanged: () => {},
    }),
  );

test("a game a report hold hid says so in Publicados, with Devolver ao ar", () => {
  const item = published({
    status: "hidden",
    hidden_reason: "reports",
    report_hold: hold(),
  });
  assert.equal(reportHoldState(item), "applied");
  const said = {
    "pt-BR": [
      "Escondido por denúncias",
      "Escondido automaticamente por denúncias de 2 pessoas em 24 horas, a maioria por golpe ou phishing. Volta ao ar só por decisão da moderação.",
      "Devolver ao ar",
    ],
    en: [
      "Hidden by reports",
      "Hidden automatically by reports from 2 people in 24 hours, most of them for scam or phishing. It returns only by a moderation decision.",
      "Relist",
    ],
    es: [
      "Oculto por denuncias",
      "Ocultado automáticamente por denuncias de 2 personas en 24 horas, la mayoría por estafa o phishing. Vuelve solo por decisión de la moderación.",
      "Volver a publicar",
    ],
  };
  for (const lang of LANGS) {
    const html = game(item, lang);
    const [pill, sentence, action] = said[lang];
    assert.match(html, new RegExp(`data-report-hold="applied"[^>]*>${pill}<`));
    assert.ok(html.includes(sentence), `${lang}: ${sentence}`);
    assert.match(
      html,
      new RegExp(`data-release-hold="applied"[\\s\\S]*?${action}<`),
    );
    assert.ok(!html.includes(EM_DASH), lang);
    assert.doesNotMatch(html, /\stitle="/, lang);
  }
  // The pill replaces "Oculto", which says less.
  assert.doesNotMatch(game(item, "pt-BR"), />Oculto</);
});

test("a hold that is only due says the game is about to hide, and can be cancelled", () => {
  const item = published({
    report_hold: hold({
      state: "due",
      applied_at: null,
      due_at: "2026-10-15T10:05:00Z",
    }),
  });
  assert.equal(reportHoldState(item), "due");
  const html = game(item, "pt-BR");
  // Still live: its own pill stays, with the hold's beside it.
  assert.match(html, />No ar</);
  assert.match(html, /data-report-hold="due"[^>]*>Ocultação pendente</);
  assert.match(html, /vão esconder o jogo em poucos minutos/);
  assert.match(html, /O desenvolvedor não é avisado\./);
  assert.match(html, /data-release-hold="due"[\s\S]*?Cancelar ocultação</);
  assert.match(game(item, "en"), /Hide pending/);
  assert.match(game(item, "es"), /Ocultación pendiente/);
  // No hold: neither the pill nor the action.
  const plain = game(published({}), "pt-BR");
  assert.doesNotMatch(plain, /data-report-hold|data-release-hold/);
  // A game hidden for its checks keeps its own reason, not the hold's.
  const failing = game(
    published({ status: "hidden", hidden_reason: "invariant" }),
    "pt-BR",
  );
  assert.match(failing, /data-hidden-reason="invariant"/);
  assert.doesNotMatch(failing, /data-release-hold/);
});

test("the hold's sentence reads well for one person, and without its numbers", () => {
  assert.equal(
    reportHoldText(
      "applied",
      hold({
        kind: "child_safety",
        reporters: 1,
        window_hours: 1,
        top_reason: "CHILD_SAFETY",
      }),
      "pt-BR",
    ),
    "Escondido automaticamente por denúncias de 1 pessoa em 1 hora, por segurança infantil. Volta ao ar só por decisão da moderação.",
  );
  // Reports dismissed meanwhile: the plain sentence.
  assert.equal(
    reportHoldText("applied", hold({ reporters: 0 }), "en"),
    hiddenReasonLabel("reports", "en"),
  );
  assert.equal(
    reportHoldText("applied", null, "es"),
    hiddenReasonLabel("reports", "es"),
  );
  assert.match(reportHoldText("due", null, "en"), /^A report hold will hide/);
});

test("ending a hold says it dismisses every open report of the game, ticked only where they are on screen", () => {
  // Publicados reads the reports when the action is sent and shows none of
  // them: the box starts empty, since a dismissal weighs against its
  // reporter in the next hold.
  assert.deepEqual(releaseHoldOption(null, "pt-BR"), {
    label: "Descartar todas as denúncias abertas do jogo",
    defaultChecked: false,
  });
  // The case lists them beside the action.
  assert.deepEqual(releaseHoldOption(["report-1"], "en"), {
    label: "Dismiss all of the game's open reports",
    defaultChecked: true,
  });
  assert.equal(
    releaseHoldOption(["report-1"], "es")?.label,
    "Descartar todas las denuncias abiertas del juego",
  );
  // Reports the reader may not decide: the hold ends, no box.
  assert.equal(releaseHoldOption([], "pt-BR"), undefined);
});

test("the published list filters by each state, said in three languages", () => {
  for (const lang of LANGS) {
    const labels = ARCADE_PUBLISHED_STATES.map((state) =>
      publishedStateLabel(state, lang),
    );
    assert.equal(new Set(labels).size, ARCADE_PUBLISHED_STATES.length, lang);
  }
  assert.equal(
    publishedStateLabel("report_hidden", "pt-BR"),
    "Escondidos por denúncias",
  );
  assert.equal(publishedStateLabel("reported", "en"), "With open reports");
  assert.equal(publishedStateLabel("suspended", "es"), "Suspendidos");
});

test("the new hidden reason, re-review source and timeline lines have words", async () => {
  for (const reason of ARCADE_HIDDEN_REASONS)
    for (const lang of LANGS)
      assert.ok(hiddenReasonLabel(reason, lang), `${reason} ${lang}`);
  for (const source of ARCADE_REREVIEW_SOURCES)
    for (const lang of LANGS)
      assert.ok(rereviewSourceLabel(source, lang), `${source} ${lang}`);
  // Every kind 0132's CHECK allows reads as words, not as its code. The
  // Portuguese is what tells a label from the fallback: an English label
  // may well be its code's own words ("Suspended").
  const sql = await readFile(
    path.join(
      process.cwd(),
      "db",
      "migrations",
      "0132_arcade_report_holds.sql",
    ),
    "utf8",
  );
  const check =
    /CONSTRAINT arcade_app_events_kind CHECK \(kind IN \(([^)]*)\)\)/.exec(sql);
  assert.ok(check, "0132's timeline CHECK was not found");
  const kinds = [...check[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(kinds.includes("report_hold_capped"));
  assert.ok(kinds.includes("report_hold_released"));
  for (const kind of kinds) {
    const words = kind.replaceAll("_", " ");
    assert.notEqual(
      timelineLabel(kind, "pt-BR"),
      words.charAt(0).toUpperCase() + words.slice(1),
      `${kind} has no label`,
    );
    const said = LANGS.map((lang) => timelineLabel(kind, lang));
    for (const text of said) assert.ok(!text.includes(EM_DASH), kind);
  }
  assert.equal(
    timelineLabel("report_hold_capped", "en"),
    "Auto-hide stopped by the daily cap",
  );
  assert.equal(
    timelineLabel("report_hold_released", "es"),
    "Ocultación pendiente cancelada",
  );
  // What a hold's lines add for staff: the kind, and that a restore
  // released a hold.
  assert.equal(
    timelineSuffix(
      "auto_hidden",
      { reason: "reports", hold: "volume" },
      "pt-BR",
    ),
    "por denúncias: volume de denúncias",
  );
  assert.equal(
    timelineSuffix("auto_hidden", { reason: "invariant" }, "en"),
    null,
  );
  assert.equal(
    timelineSuffix("restored", { release_hold: true, hold: "volume" }, "es"),
    "ocultación por denuncias retirada",
  );
  assert.equal(timelineSuffix("restored", { reason: "ok" }, "es"), null);
  assert.equal(
    timelineSuffix(
      "report_hold_capped",
      { holds: ["volume", "child_safety"], daily_cap: 5 },
      "en",
    ),
    "volume of reports, child safety",
  );
  assert.equal(
    timelineSuffix(
      "rereview_scheduled",
      { source: "domain_withheld" },
      "pt-BR",
    ),
    "domínio de uma conta suspensa",
  );
  const html = render(
    createElement(ArcadeTimeline, {
      lang: "pt-BR",
      staff: true,
      events: [
        {
          kind: "report_hold_capped",
          at: "2026-10-15T10:00:00Z",
          release_id: null,
          actor: null,
          metadata: {
            holds: ["child_safety"],
            daily_cap: 5,
            child_safety_daily_cap: 5,
          },
        },
      ],
    }),
  );
  assert.match(
    html,
    /Ocultação automática parada pelo limite do dia<span class="text-muted"> · segurança infantil<\/span>/,
  );
});

test("the reads keep their shapes, and refusals carry their field and detail", async () => {
  const original = globalThis.fetch;
  const asked: string[] = [];
  try {
    globalThis.fetch = async (input: string | URL | Request) => {
      asked.push(String(input));
      return Response.json({
        host: "jogos.exemplo.com",
        registrable_domain: "exemplo.com",
        pattern: "*.exemplo.com",
      });
    };
    const preview = await readArcadeDomain("jogos.exemplo.com");
    assert.ok(preview.ok);
    assert.equal(preview.data.pattern, "*.exemplo.com");
    assert.match(asked[0], /arcade=domain&host=jogos\.exemplo\.com/);

    // A body without the pattern is not the preview.
    globalThis.fetch = async () => Response.json({ host: "x.example" });
    const wrong = await readArcadeDomain("x.example");
    assert.equal(!wrong.ok && wrong.error, "invalid_response");

    // The route's refusal of a host it cannot read names the input.
    globalThis.fetch = async () =>
      Response.json(
        {
          error: {
            code: "invalid_request",
            reason: "fields_invalid",
            field: "host",
          },
        },
        { status: 400 },
      );
    const refused = await readArcadeDomain("x");
    assert.ok(!refused.ok);
    assert.equal(refused.reason, "fields_invalid");
    assert.equal(refused.field, "host");

    // The state is sent only when it narrows the list.
    asked.length = 0;
    globalThis.fetch = async (input: string | URL | Request) => {
      asked.push(String(input));
      return Response.json({ data: [], next: null });
    };
    await readArcadePublished("", null);
    await readArcadePublished("neon", null, "report_hidden");
    assert.doesNotMatch(asked[0], /state=/);
    assert.match(asked[1], /q=neon/);
    assert.match(asked[1], /state=report_hidden/);

    // An approval the network denylist stops says why, not only "refused".
    globalThis.fetch = async () =>
      Response.json(
        {
          error: "invalid_request",
          reason: "url_denied",
          field: "entry_url",
          detail: "network",
        },
        { status: 400 },
      );
    const denied = await arcadeAct({
      do: "arcade_denylist",
      pattern: "studio.dev",
      active: true,
      reason: null,
    });
    assert.ok(!denied.ok);
    assert.equal(denied.field, "entry_url");
    assert.equal(denied.detail, "network");
    assert.match(
      arcadeFailure(denied, "pt-BR"),
      /rede de hospedagem ou num registrador/,
    );
    assert.equal(
      arcadeFailure({ ...denied, detail: null }, "en"),
      "This domain is not accepted on Arcade.",
    );

    // The reports a release dismisses: the case's open ones, at most 100.
    globalThis.fetch = async () =>
      Response.json({
        case: {
          case: { key: "ARCADE_APP:x" },
          reports: [
            { id: "a", status: "OPEN" },
            { id: "b", status: "REVIEWING" },
            { id: "c", status: "DISMISSED" },
            ...Array.from({ length: 120 }, (_, index) => ({
              id: `open-${index}`,
              status: "OPEN",
            })),
          ],
        },
      });
    const open = await readArcadeOpenReports("x");
    assert.ok(open.ok);
    assert.deepEqual(open.data.slice(0, 3), ["a", "b", "open-0"]);
    assert.equal(open.data.length, 100);
    // A game nobody reported has no case: no report, not a failure.
    globalThis.fetch = async () =>
      Response.json({ error: "not_found" }, { status: 404 });
    const none = await readArcadeOpenReports("x");
    assert.ok(none.ok);
    assert.deepEqual(none.data, []);
  } finally {
    globalThis.fetch = original;
  }
});

const HOUR = 3_600_000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

/** A kind's standing: an unused cap of 5, changed by `over`. */
const standing = (
  over: Partial<ArcadeReportHoldCapStanding> = {},
): ArcadeReportHoldCapStanding => ({ ...unusedCap(5), ...over });

const holdCaps = (
  mode: ArcadeReportHoldMode,
  volume: Partial<ArcadeReportHoldCapStanding> = {},
  child: Partial<ArcadeReportHoldCapStanding> = {},
): ArcadeReportHoldCaps => ({
  mode,
  volume: standing(volume),
  child_safety: standing(child),
});

const capsNotice = (
  lang: (typeof LANGS)[number],
  caps: ArcadeReportHoldCaps | null,
) => render(createElement(ReportHoldCapsNotice, { caps, lang }));

const capsPill = (
  lang: (typeof LANGS)[number],
  caps: ArcadeReportHoldCaps | null,
) => render(createElement(ReportHoldCapsPill, { caps, lang }));

/** Acesso with these caps, the mode in the settings matching theirs. */
const accessWithCaps = (
  lang: (typeof LANGS)[number],
  caps: ArcadeReportHoldCaps,
) =>
  access(lang, {
    ...overview({ report_hold_mode: caps.mode }),
    report_holds: caps,
  });

/** What a person reads: no tags, nor the exact times said only to screen readers. */
const said = (html: string) =>
  html
    .replace(/<span class="sr-only">[\s\S]*?<\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

/** A cap of 5 the day filled: room again in 4 hours, two games left up. */
const filled = () => ({
  used: 5,
  full: true,
  room_at: fromNow(4 * HOUR),
  stopped: 2,
  stopped_at: fromNow(-2 * HOUR),
});

test("a report hold cap says nothing while the holds are off or have room", () => {
  // Off: no hold is ever scheduled, whatever the day's caps say.
  const off = holdCaps("off", filled(), filled());
  assert.deepEqual(reportHoldCapLines(off, Date.now()), []);
  assert.deepEqual(reportHoldCapLines(null, Date.now()), []);
  for (const lang of LANGS) {
    assert.equal(capsNotice(lang, off), "", lang);
    assert.equal(capsPill(lang, off), "", lang);
    assert.doesNotMatch(accessWithCaps(lang, off), /data-report-hold-caps/);
  }
  // Child safety only: a volume cap the day filled before the mode changed
  // hides nothing now, so it is not said.
  assert.equal(capsNotice("pt-BR", holdCaps("child_safety", filled())), "");
  // Both kinds on, both with room and nothing left up.
  assert.equal(capsNotice("pt-BR", holdCaps("all", { used: 4 })), "");
  // A full cap whose room came while the page was open, nothing left up.
  const passed = holdCaps("all", {
    used: 5,
    full: true,
    room_at: fromNow(-60_000),
  });
  assert.equal(capsNotice("pt-BR", passed), "");
  assert.equal(capsPill("pt-BR", passed), "");
  assert.doesNotMatch(accessWithCaps("pt-BR", passed), /data-report-hold-caps/);
});

test("a full cap says which kind stopped hiding games, when it has room again and what it left up", () => {
  const caps = holdCaps("child_safety", {}, filled());
  const expected = {
    "pt-BR": [
      "Ocultação por segurança infantil",
      "Limite cheio",
      "O limite de 5 em 24 horas está cheio, e nenhuma denúncia esconde um jogo por segurança infantil agora. Volta a ter vaga em 4 horas.",
      "Nas últimas 24 horas, o limite deixou 2 jogos denunciados no ar, o último há 2 horas. O histórico de cada jogo registra isso.",
    ],
    en: [
      "Child safety holds",
      "Cap full",
      "The cap of 5 in 24 hours is full, and no report hides a game for child safety now. There is room again in 4 hours.",
      "In the last 24 hours, the cap left 2 reported games up, the latest 2 hours ago. Each game's timeline records it.",
    ],
    es: [
      "Ocultación por seguridad infantil",
      "Límite lleno",
      "El límite de 5 en 24 horas está lleno, y ninguna denuncia oculta un juego por seguridad infantil ahora. Vuelve a haber cupo dentro de 4 horas.",
      "En las últimas 24 horas, el límite dejó 2 juegos denunciados publicados, el último hace 2 horas. El historial de cada juego lo registra.",
    ],
  };
  for (const lang of LANGS) {
    const html = accessWithCaps(lang, caps);
    // In the report holds card, above the mode that sets it.
    const card =
      /data-access-card="report-holds"[\s\S]*?data-setting="report_hold_mode"/.exec(
        html,
      )?.[0];
    assert.ok(card, lang);
    assert.match(card, /data-report-hold-caps="box"/, lang);
    assert.match(card, /role="status"/, lang);
    assert.match(
      card,
      /data-report-hold-cap="child_safety" data-cap-state="full"/,
      lang,
    );
    assert.doesNotMatch(card, /data-report-hold-cap="volume"/, lang);
    // The pill in the console's warning tone.
    assert.ok(
      card.includes(`bg-warning/10 text-warning">${expected[lang][1]}<`),
      lang,
    );
    const text = said(card);
    for (const part of expected[lang])
      assert.ok(text.includes(part), `${lang}: ${part}`);
    // The exact moments are there, for a screen reader and on hover.
    assert.equal(card.match(/<time dateTime=/g)?.length, 2, lang);
    assert.ok(!html.includes(EM_DASH), lang);
    assert.doesNotMatch(html, /\stitle="/, lang);
  }
});

test("a cap of 0 and a cap with room again say so, child safety first", () => {
  const caps = holdCaps("all", unusedCap(0), {
    used: 3,
    stopped: 1,
    stopped_at: fromNow(-30 * 60_000),
  });
  const expected = {
    "pt-BR": {
      child: [
        "Com vaga",
        "O limite tem vaga de novo. Nas últimas 24 horas, o limite deixou 1 jogo denunciado no ar há 30 minutos. O histórico do jogo registra isso.",
      ],
      volume: [
        "Limite em 0",
        "Com o limite em 0, nenhuma denúncia esconde um jogo por volume. Só mudar o limite abre vaga.",
      ],
    },
    en: {
      child: [
        "Has room",
        "The cap has room again. In the last 24 hours, the cap left 1 reported game up 30 minutes ago. The game's timeline records it.",
      ],
      volume: [
        "Cap at 0",
        "With the cap at 0, no report hides a game by volume. Only changing the cap makes room.",
      ],
    },
    es: {
      child: [
        "Con cupo",
        "El límite vuelve a tener cupo. En las últimas 24 horas, el límite dejó 1 juego denunciado publicado hace 30 minutos. El historial del juego lo registra.",
      ],
      volume: [
        "Límite en 0",
        "Con el límite en 0, ninguna denuncia oculta un juego por volumen. Solo cambiar el límite abre cupo.",
      ],
    },
  };
  for (const lang of LANGS) {
    const html = capsNotice(lang, caps);
    const child = html.indexOf('data-report-hold-cap="child_safety"');
    const volume = html.indexOf('data-report-hold-cap="volume"');
    assert.ok(child > 0 && volume > child, lang);
    assert.match(
      html,
      /data-report-hold-cap="child_safety" data-cap-state="room"/,
    );
    assert.match(html, /data-report-hold-cap="volume" data-cap-state="zero"/);
    const childText = said(html.slice(child, volume));
    const volumeText = said(html.slice(volume));
    for (const part of expected[lang].child)
      assert.ok(childText.includes(part), `${lang}: ${part}`);
    for (const part of expected[lang].volume)
      assert.ok(volumeText.includes(part), `${lang}: ${part}`);
    // A cap with room is a plain fact; a cap that stops holds, a warning.
    assert.ok(html.slice(child, volume).includes('text-muted">'), lang);
    assert.ok(
      html.slice(volume).includes('bg-warning/10 text-warning">'),
      lang,
    );
    assert.ok(!html.includes(EM_DASH), lang);
  }
  // A full cap whose room came while the page was open reads as room again,
  // with what it left up.
  const passed = holdCaps("all", {
    used: 5,
    full: true,
    room_at: fromNow(-60_000),
    stopped: 3,
    stopped_at: fromNow(-3 * HOUR),
  });
  assert.deepEqual(
    reportHoldCapLines(passed, Date.now()).map((line) => [
      line.kind,
      line.full,
    ]),
    [["volume", false]],
  );
  assert.ok(
    said(capsNotice("pt-BR", passed)).includes(
      "O limite tem vaga de novo. Nas últimas 24 horas, o limite deixou 3 jogos denunciados no ar, o último há 3 horas.",
    ),
  );
});

test("Publicados says a cap with a pill that opens its details, Acesso with a box", () => {
  // A strip under the toolbar arrived with the rows and pushed the list
  // and the pane down by its height (88px at 1440, CLS 0.030) whenever a
  // cap was full. The pill is one control, its details in a popover.
  const expected = {
    "pt-BR": {
      full: ["Ocultação", "Limite cheio"],
      zero: ["Ocultação", "Limite em 0"],
      room: ["Ocultação", "Com vaga"],
    },
    en: {
      full: ["Report holds", "Cap full"],
      zero: ["Report holds", "Cap at 0"],
      room: ["Report holds", "Has room"],
    },
    es: {
      full: ["Ocultación", "Límite lleno"],
      zero: ["Ocultación", "Límite en 0"],
      room: ["Ocultación", "Con cupo"],
    },
  };
  const cases = {
    full: holdCaps("child_safety", {}, filled()),
    // A cap of 0 stops holds by a setting; a full day's cap goes first.
    zero: holdCaps("all", unusedCap(0), {
      used: 3,
      stopped: 1,
      stopped_at: fromNow(-30 * 60_000),
    }),
    room: holdCaps("all", {
      used: 5,
      full: true,
      room_at: fromNow(-60_000),
      stopped: 3,
      stopped_at: fromNow(-3 * HOUR),
    }),
  };
  for (const lang of LANGS)
    for (const state of ["full", "zero", "room"] as const) {
      const html = capsPill(lang, cases[state]);
      assert.match(html, /^<button type="button"/, `${lang} ${state}`);
      assert.match(html, /data-report-hold-caps="pill"/, `${lang} ${state}`);
      assert.match(html, new RegExp(`data-cap-state="${state}"`), lang);
      // Its name, then its state, read with a space between them.
      assert.equal(
        said(html).trim(),
        expected[lang][state].join(" "),
        `${lang} ${state}`,
      );
      for (const part of expected[lang][state])
        assert.ok(html.includes(`>${part}</span>`), `${lang}: ${part}`);
      // A cap that stops holds is a warning; one with room, a plain fact.
      assert.equal(
        /border-warning\/40 bg-warning\/10/.test(html),
        state !== "room",
        `${lang} ${state}`,
      );
      assert.doesNotMatch(html, /\stitle="/, lang);
      assert.ok(!html.includes(EM_DASH), lang);
    }
  // A full cap and a cap of 0 together say "full".
  assert.equal(
    reportHoldCapsSummary(
      reportHoldCapLines(holdCaps("all", unusedCap(0), filled()), Date.now()),
      "pt-BR",
    ).state,
    "full",
  );
  const box = capsNotice("pt-BR", cases.full);
  assert.match(box, /^<div class="[^"]*rounded-8 border/);
  assert.match(box, /data-report-hold-caps="box"/);
});

test("Publicados' cap pill sits in the toolbar's row, the details in its popover", async () => {
  const read = (file: string) =>
    readFile(
      path.join(
        process.cwd(),
        "src/features/arcade/components/moderation",
        file,
      ),
      "utf8",
    );
  const published = await read("arcade-published.tsx");
  assert.doesNotMatch(published, /ReportHoldCapsNotice/);
  const search = published.indexOf('role="search"');
  const pill = published.indexOf("<ReportHoldCapsPill");
  const list = published.indexOf(
    "lg:grid lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]",
  );
  assert.ok(search > 0 && pill > search && list > pill);
  // Nothing but the toolbar's own closing tags between the pill and the
  // list: a row drawn after the rows land would push them down again.
  assert.match(
    published.slice(pill, list),
    /^<ReportHoldCapsPill[^>]*\/>\s*<\/div>\s*<\/div>\s*<div className="$/,
  );
  // The popover holds what the box does, kind by kind.
  const source = await read("report-hold.tsx");
  const component = source.slice(
    source.indexOf("export function ReportHoldCapsPill"),
  );
  assert.match(
    component,
    /<Popover\.Content[\s\S]*<CapLines lines=\{lines\} lang=\{lang\} \/>[\s\S]*<\/Popover\.Content>/,
  );
  assert.match(
    source.slice(source.indexOf("export function ReportHoldCapsNotice")),
    /<CapLines lines=\{lines\} lang=\{lang\} \/>/,
  );
});

test("a domain too young for an approval is said in the reviewer's words", () => {
  const young = {
    error: "conflict",
    reason: "domain_too_new",
    retryAfter: null,
  };
  assert.equal(
    arcadeFailure(young, "pt-BR"),
    "O domínio deste lançamento foi registrado há menos tempo do que o Arcade exige; a aprovação espera até ele atingir a idade mínima.",
  );
  assert.equal(
    arcadeFailure(young, "en"),
    "This release's domain was registered more recently than Arcade allows; approval waits until it reaches the minimum age.",
  );
  assert.equal(
    arcadeFailure(young, "es"),
    "El dominio de este lanzamiento se registró hace menos tiempo del que Arcade exige; la aprobación espera hasta que alcance la antigüedad mínima.",
  );
  // Not the developer's way out, which is not the reviewer's to take.
  for (const lang of LANGS)
    assert.doesNotMatch(
      arcadeFailure(young, lang),
      /mais antigo|older domain|más antiguo/,
    );
});

test("a queue row marks a network to check, not a flag it cannot tell from a denial", () => {
  assert.deepEqual(
    LANGS.map((lang) => queueNetworkLabel(lang)),
    ["Rede a conferir", "Network to check", "Red a revisar"],
  );
});

// Native tooltips are native-tooltips.test.mts's; the rendered cards above
// are checked for a `title` attribute too.
test("the console's 2b files carry no em dash", async () => {
  for (const file of [
    "arcade-access.tsx",
    "arcade-case-actions.tsx",
    "arcade-item.tsx",
    "arcade-labels.ts",
    "arcade-published.tsx",
    "arcade-queue.tsx",
    "arcade-request.ts",
    "arcade-skeletons.tsx",
    "release-facts.tsx",
    "report-hold.tsx",
    "staff-action-dialog.tsx",
  ]) {
    const source = await readFile(
      path.join(
        process.cwd(),
        "src/features/arcade/components/moderation",
        file,
      ),
      "utf8",
    );
    assert.ok(!source.includes(EM_DASH), file);
  }
});

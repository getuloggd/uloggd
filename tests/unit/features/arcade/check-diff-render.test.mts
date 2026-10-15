import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  ArcadeCheckDiff,
  ArcadeCheckSide,
  Signals,
} from "@/features/arcade/contracts";
import {
  CheckDiffBody,
  CheckDiffSection,
} from "@/features/arcade/components/moderation/check-diff";
import { diffChecks } from "@/features/arcade/components/moderation/check-diff-rules";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * "O que mudou" as staff see it. Everything on either side came from the
 * developer's site, so a hostile value must reach the console as capped,
 * cleaned text and nowhere else: no markup, no link to the developer, no
 * title. Older check on the left, newer on the right, and each state says
 * what it is in the three languages.
 */

const ORIGIN = "https://game.example.com";
const HOSTILE = "<img src=x onerror=alert(1)>";
const LANGS: UiLang[] = ["pt-BR", "en", "es"];

function signals(extra: Partial<Signals> = {}): Signals {
  return {
    script_origins: [],
    frame_origins: [],
    form_actions: [],
    connect_hints: [],
    meta_refresh: [],
    password_fields: 0,
    payment_fields: 0,
    clickfix: [],
    tracker_origins: [],
    undeclared_origins: [],
    uloggd_lookalike: false,
    sdk_version: "0.2.0",
    scripts_scanned: 1,
    script_hashes: [],
    ...extra,
  };
}

function side(
  extra: Partial<ArcadeCheckSide> = {},
  signalsExtra: Partial<Signals> = {},
): ArcadeCheckSide {
  return {
    id: "check-head",
    kind: "scheduled",
    checked_at: "2026-10-10T12:00:00Z",
    passed: true,
    proof_ok: true,
    redirect_ok: true,
    framing_ok: true,
    status_code: 200,
    location: null,
    content_type: "text/html",
    entry_sha256: "a".repeat(64),
    changed_since_approval: false,
    provider: "cloudflare",
    network: {
      addresses: ["203.0.113.5"],
      cname_chain: [],
      tls_issuer: "R11",
      tls_spki_sha256: "k".repeat(64),
      hsts: null,
    },
    signals: signals(signalsExtra),
    error: null,
    anchor: "latest",
    release_id: "release-2",
    release_number: 2,
    url: `${ORIGIN}/`,
    origin: ORIGIN,
    x_frame_options: null,
    frame_ancestors: null,
    data_events: null,
    declared_origins: [],
    is_approval: false,
    ...extra,
  };
}

function diff(
  base: ArcadeCheckSide | null,
  head: ArcadeCheckSide | null,
): ArcadeCheckDiff {
  return {
    release: {
      id: "release-2",
      app_id: "app-1",
      number: 2,
      status: "approved",
      entry_origin: ORIGIN,
      approved_at: "2026-09-01T12:00:00Z",
      approved_check_id: base?.id ?? null,
      live: true,
    },
    approval: {
      approved_at: "2026-09-01T12:00:00Z",
      check_kept: true,
      entry_sha256: base?.entry_sha256 ?? null,
      fingerprint: null,
    },
    base,
    head,
    history: [head, base]
      .filter((one): one is ArcadeCheckSide => one !== null)
      .map((one) => ({
        id: one.id,
        kind: one.kind,
        checked_at: one.checked_at,
        passed: one.passed,
        release_id: one.release_id,
        release_number: one.release_number,
        entry_sha256: one.entry_sha256,
        provider: one.provider,
        anchor: one.anchor,
      })),
  };
}

function body(data: ArcadeCheckDiff, lang: UiLang = "pt-BR") {
  const model =
    data.base && data.head ? diffChecks(data.base, data.head) : null;
  return renderToStaticMarkup(
    createElement(CheckDiffBody, { lang, data, model }),
  ).replace(/<!-- -->/g, "");
}

/** The markup of one row, from its opening tag to the next row's. */
function rowMarkup(html: string, key: string) {
  const start = html.indexOf(`data-diff-row="${key}"`);
  assert.ok(start >= 0, `no ${key} row`);
  const next = html.indexOf("data-diff-row=", start + 1);
  return html.slice(start, next < 0 ? undefined : next);
}

const hostile = () =>
  diff(
    side({
      id: "check-base",
      anchor: "approved",
      is_approval: true,
      checked_at: "2026-09-01T12:00:00Z",
      content_type: "text/old",
    }),
    side(
      {
        location: HOSTILE,
        content_type: "text/new",
        entry_sha256: "b".repeat(64),
      },
      {
        clickfix: [
          `${HOSTILE}: paste this`,
          `pwsh${String.fromCharCode(0x202e)}: run${String.fromCharCode(0x200b)}me`,
        ],
        meta_refresh: [HOSTILE, `${ORIGIN}/${"a".repeat(5000)}`],
        tracker_origins: ["https://tracker.example"],
      },
    ),
  );

test("a developer's markup is shown as text, cleaned and capped", () => {
  const html = body(hostile());
  assert.ok(!html.includes("<img"), "markup reached the console");
  // In the redirect location, the command instructions and the meta refresh.
  const escaped = "&lt;img src=x onerror=alert(1)&gt;";
  assert.ok(rowMarkup(html, "location").includes(escaped));
  assert.ok(rowMarkup(html, "clickfix").includes(escaped));
  assert.ok(rowMarkup(html, "meta_refresh").includes(escaped));
  // Controls that reorder or hide text are gone.
  assert.ok(!html.includes(String.fromCharCode(0x202e)));
  assert.ok(!html.includes(String.fromCharCode(0x200b)));
  assert.ok(html.includes("pwsh: runme"));
  // A 5000-character URL is cut down to the check view's cap.
  assert.ok(!html.includes("a".repeat(400)), "a long value was not capped");
  assert.ok(html.includes("…"));
});

test("nothing from the developer becomes a link, a title or an attribute", () => {
  const html = body(hostile());
  assert.ok(!/\shref=/.test(html), "a link to the developer's origin");
  assert.ok(!/\stitle=/.test(html), "a native title");
  // Attribute values are uloggd's own: no developer text inside quotes.
  assert.doesNotMatch(html, /="[^"]*onerror[^"]*"/);
  assert.doesNotMatch(html, /="[^"]*tracker\.example[^"]*"/);
  // The test hooks are there, with uloggd's own values.
  assert.match(html, /data-diff-row="location" data-changed="true"/);
  assert.match(html, /data-diff-headline="new_tracker"/);
  assert.match(html, /data-diff-headline="changed_since_review"/);
  assert.match(html, /data-diff-item="added"/);
});

test("the older check is on the left and the newer on the right", () => {
  const html = body(hostile());
  const row = rowMarkup(html, "content_type");
  const before = row.indexOf("text/old");
  const after = row.indexOf("text/new");
  assert.ok(before >= 0 && after >= 0, row);
  assert.ok(before < after, "the newer value came first");
  assert.ok(row.indexOf(">Antes<") < before);
  assert.ok(row.indexOf(">Depois<") < after);
});

test("one check, two identical checks and a failed read say so in three languages", () => {
  const one = {
    "pt-BR":
      "Só há uma verificação deste lançamento. Verificar agora faz outra para comparar.",
    en: "There is only one check of this release. Check now runs another to compare.",
    es: "Solo hay una verificación de este lanzamiento. Verificar ahora hace otra para comparar.",
  };
  const identical = {
    "pt-BR": "Nada mudou entre as duas verificações.",
    en: "Nothing changed between the two checks.",
    es: "Nada cambió entre las dos verificaciones.",
  };
  const failed = {
    "pt-BR": "A conexão caiu antes da resposta.",
    en: "The connection dropped before the answer.",
    es: "La conexión se cayó antes de la respuesta.",
  };
  for (const lang of LANGS) {
    assert.ok(body(diff(null, side()), lang).includes(one[lang]), lang);
    const same = body(diff(side({ id: "check-base" }), side()), lang);
    assert.ok(same.includes(identical[lang]), lang);
    assert.ok(!same.includes("data-diff-headline"), lang);

    const error = renderToStaticMarkup(
      createElement(CheckDiffSection, {
        lang,
        headingId: "diff",
        data: null,
        failure: { error: "network", reason: null, retryAfter: null },
      }),
    );
    assert.ok(error.includes(failed[lang]), lang);
    assert.match(error, /data-check-diff/);
  }
});

test("with no check at all the section is not drawn; while reading it holds its shape", () => {
  assert.equal(
    renderToStaticMarkup(
      createElement(CheckDiffSection, {
        lang: "pt-BR",
        headingId: "diff",
        data: diff(null, null),
        failure: null,
      }),
    ),
    "",
  );
  const waiting = renderToStaticMarkup(
    createElement(CheckDiffSection, {
      lang: "pt-BR",
      headingId: "diff",
      data: null,
      failure: null,
      busy: true,
    }),
  );
  assert.match(waiting, /O que mudou/);
  assert.match(waiting, /skeleton-block/);
  assert.match(waiting, /aria-busy="true"/);
});

test("unchanged rows wait in a closed fold, and a gone check of the approval is said", () => {
  const data = diff(
    side({ id: "check-base", content_type: "text/old" }),
    side({ content_type: "text/new" }),
  );
  data.approval = { ...data.approval!, check_kept: false };
  const html = body(data);
  assert.match(html, /<details[^>]*>/);
  assert.doesNotMatch(html, /<details[^>]*\sopen/);
  assert.match(html, /Sem mudança \(\d+\)/);
  assert.ok(
    html.includes(
      "A verificação que aprovou este lançamento não está mais guardada. A comparação usa a anterior.",
    ),
  );
  assert.match(html, /1 mudança/);
});

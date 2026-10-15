import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { UrlCheck } from "@/features/arcade/contracts";
import {
  CheckDetails,
  CheckGates,
  SIGNAL_ROWS,
  signalValue,
} from "@/features/arcade/components/moderation/check-result";

/**
 * One check as the portal and the console draw it. A gate that failed
 * links to how to fix it only where the caller says where that is (the
 * developer portal); the console passes nothing and shows no such link.
 * Comparing two checks is "O que mudou" now, so a check is one column.
 */

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function render(children: ReactNode) {
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, children),
  ).replace(/<!-- -->/g, "");
}

function check(extra: Partial<UrlCheck> = {}): UrlCheck {
  return {
    id: "check-1",
    kind: "manual",
    checked_at: "2026-10-13T12:00:00Z",
    passed: false,
    proof_ok: false,
    redirect_ok: true,
    framing_ok: false,
    status_code: 200,
    location: null,
    content_type: "text/html",
    entry_sha256: "a".repeat(64),
    changed_since_approval: false,
    provider: null,
    network: {
      addresses: [],
      cname_chain: [],
      tls_issuer: null,
      tls_spki_sha256: null,
      hsts: null,
    },
    signals: {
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
      sdk_version: null,
      scripts_scanned: 0,
    },
    error: null,
    ...extra,
  };
}

const guides = {
  proof: "/en/developers/docs/arcade/hosting#proof",
  redirect: "/en/developers/docs/arcade/hosting#redirect",
  framing: "/en/developers/docs/arcade/frame#framing",
};

const count = (html: string, text: string) => html.split(text).length - 1;

test("with guides, only a failed gate links to how to fix it", () => {
  const html = render(
    createElement(CheckGates, { check: check(), lang: "en", guides }),
  );
  assert.equal(count(html, "How to fix it"), 2);
  assert.ok(html.includes(`href="${guides.proof}"`));
  assert.ok(html.includes(`href="${guides.framing}"`));
  // The redirect gate passed: nothing to fix there.
  assert.ok(!html.includes(guides.redirect));
  assert.equal(count(html, "data-check-guide"), 2);

  const passing = render(
    createElement(CheckGates, {
      check: check({ passed: true, proof_ok: true, framing_ok: true }),
      lang: "pt-BR",
      guides,
    }),
  );
  assert.ok(!passing.includes("Como resolver"));
});

test("without guides, as the console draws it, no gate links anywhere", () => {
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = render(createElement(CheckGates, { check: check(), lang }));
    assert.ok(!html.includes("How to fix it"), lang);
    assert.ok(!html.includes("Como resolver"), lang);
    assert.ok(!html.includes("Cómo resolverlo"), lang);
    assert.ok(!/\shref=/.test(html), lang);
  }
});

test("the whole check passes its guides through, and draws one column", () => {
  const html = render(
    createElement(CheckDetails, {
      check: check(),
      lang: "pt-BR",
      guides,
    }),
  );
  assert.equal(count(html, "Como resolver"), 2);
  // No "previous" column any more: that comparison is the check diff's.
  assert.ok(!html.includes("Anterior"));
  assert.ok(!html.includes("sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)]"));
});

test("the signal rows the diff reuses leave the script hashes to it", () => {
  assert.ok(
    !SIGNAL_ROWS.some((row) => (row.key as string) === "script_hashes"),
  );
  const rows = Object.fromEntries(SIGNAL_ROWS.map((row) => [row.key, row]));
  const signals = check({
    signals: {
      ...check().signals,
      script_origins: ["https://xn--jog-una.example"],
      password_fields: 2,
      uloggd_lookalike: true,
    },
  }).signals;
  assert.equal(
    signalValue(signals, rows.script_origins, "en").text,
    "xn--jog-una.example",
  );
  assert.deepEqual(signalValue(signals, rows.password_fields, "en"), {
    present: true,
    text: "2",
  });
  assert.equal(signalValue(signals, rows.uloggd_lookalike, "es").text, "Sí");
});

test("every signal's label names its list on its own, in each language", () => {
  // The label is also the heading of the row in the check diff, where no
  // value follows it on the same line: "Scripts de" read as cut short.
  const dangling =
    /\s(?:de|da|do|para|em|com|from|to|for|of|by|posting to|hacia|en|con|por)$/i;
  for (const row of SIGNAL_ROWS) {
    assert.equal(row.label.length, 3, row.key);
    for (const label of row.label)
      assert.doesNotMatch(label, dangling, `${row.key}: "${label}"`);
  }
  const labels = Object.fromEntries(
    SIGNAL_ROWS.map((row) => [row.key, row.label]),
  );
  assert.deepEqual(labels.script_origins, [
    "Origens de scripts",
    "Script origins",
    "Orígenes de scripts",
  ]);
  assert.deepEqual(labels.frame_origins, [
    "Origens de frames",
    "Frame origins",
    "Orígenes de frames",
  ]);
  assert.deepEqual(labels.form_actions, [
    "Destinos de formulários",
    "Form destinations",
    "Destinos de formularios",
  ]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  STATUS_INDEX_URL,
  aggregateStateOf,
  createStatusReader,
  type SystemState,
} from "@/integrations/better-stack/status-page";
import {
  SystemStatusLink,
  systemStatusLabel,
} from "@/components/layout/system-status-link";

/**
 * The footer's status pill says what the public status page says, or only
 * offers a link to it. It must never claim "operational" when the state could
 * not be read, and a failure of the status page must never break a render.
 */

/** The shape Better Stack actually serves (trimmed), as text/html. */
function index(state: unknown) {
  return JSON.stringify({
    data: {
      id: "265976",
      type: "status_page",
      attributes: { company_name: "uloggd", aggregate_state: state },
    },
    included: [],
  });
}
function respond(body: string, status = 200) {
  return async () =>
    new Response(body, {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
}

test("each official aggregate state is read as itself", async () => {
  for (const state of [
    "operational",
    "degraded",
    "downtime",
    "maintenance",
  ] as const) {
    const read = createStatusReader({ fetch: respond(index(state)) });
    assert.equal(await read(), state);
  }
});

test("failures and surprises are unknown, never operational", async () => {
  const cases: Array<[string, () => Promise<Response>]> = [
    ["server error", respond(index("operational"), 500)],
    ["not found", respond("<html>404</html>", 404)],
    ["not json", respond("<html>status</html>")],
    ["empty body", respond("")],
    ["missing field", respond(JSON.stringify({ data: { attributes: {} } }))],
    ["unexpected state", respond(index("partial_outage"))],
    ["wrong type", respond(index(true))],
    ["null", respond("null")],
    [
      "network error",
      async () => {
        throw new TypeError("fetch failed");
      },
    ],
  ];
  for (const [name, fetch] of cases) {
    const read = createStatusReader({ fetch });
    assert.equal(await read(), "unknown", name);
  }
  assert.equal(aggregateStateOf(undefined), "unknown");
});

test("a slow status page times out to unknown", async () => {
  const read = createStatusReader({
    timeoutMs: 30,
    fetch: (_url, init) =>
      new Promise((_resolve, reject) =>
        init.signal.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        ),
      ),
  });
  const started = Date.now();
  assert.equal(await read(), "unknown");
  assert.ok(Date.now() - started < 1_000);
});

test("visitors share one answer for a short while", async () => {
  let calls = 0;
  let time = 0;
  let state: SystemState = "operational";
  const read = createStatusReader({
    now: () => time,
    freshMs: 45_000,
    failureMs: 15_000,
    fetch: async (url) => {
      calls++;
      assert.equal(url, STATUS_INDEX_URL);
      return new Response(index(state));
    },
  });
  // Concurrent renders share one request.
  assert.deepEqual(await Promise.all([read(), read(), read()]), [
    "operational",
    "operational",
    "operational",
  ]);
  assert.equal(calls, 1);
  time = 44_000;
  assert.equal(await read(), "operational");
  assert.equal(calls, 1);
  // Once stale, the next reader waits for the new answer, not the old one.
  state = "downtime";
  time = 46_000;
  assert.equal(await read(), "downtime");
  assert.equal(calls, 2);
});

test("after a failure the stale operational answer is not shown again", async () => {
  let time = 0;
  let fail = false;
  const read = createStatusReader({
    now: () => time,
    fetch: async () => {
      if (fail) throw new Error("down");
      return new Response(index("operational"));
    },
  });
  assert.equal(await read(), "operational");
  fail = true;
  time = 60_000;
  assert.equal(await read(), "unknown");
  // A failure is remembered briefly, then asked again.
  fail = false;
  time = 60_000 + 10_000;
  assert.equal(await read(), "unknown");
  time = 60_000 + 16_000;
  assert.equal(await read(), "operational");
});

test("labels in pt-BR, en and es", () => {
  const expected: Record<SystemState, [string, string, string]> = {
    operational: [
      "Todos os sistemas operacionais.",
      "All systems operational.",
      "Todos los sistemas funcionan con normalidad.",
    ],
    degraded: [
      "Alguns sistemas estão degradados.",
      "Some systems are degraded.",
      "Algunos sistemas están degradados.",
    ],
    downtime: [
      "Alguns sistemas estão indisponíveis.",
      "Some systems are unavailable.",
      "Algunos sistemas no están disponibles.",
    ],
    maintenance: [
      "Manutenção em andamento.",
      "Maintenance in progress.",
      "Mantenimiento en curso.",
    ],
    unknown: [
      "Ver status dos sistemas",
      "View system status",
      "Ver el estado de los sistemas",
    ],
  };
  for (const [state, [pt, en, es]] of Object.entries(expected))
    assert.deepEqual(
      [
        systemStatusLabel(state as SystemState, "pt-BR"),
        systemStatusLabel(state as SystemState, "en"),
        systemStatusLabel(state as SystemState, "es"),
      ],
      [pt, en, es],
    );
});

test("the pill is one accessible link to the status page in a new tab", () => {
  for (const state of [
    "operational",
    "degraded",
    "downtime",
    "maintenance",
    "unknown",
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(SystemStatusLink, { state, lang: "en" }),
    );
    assert.match(html, /^<a [^>]*href="https:\/\/status\.uloggd\.com"/);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.match(html, new RegExp(`data-state="${state}"`));
    assert.match(
      html,
      new RegExp(
        `aria-label="${systemStatusLabel(state, "en").replace(/\./g, "\\.")} Opens the status page in a new tab\\."`,
      ),
    );
    // The dot is decoration; the sentence carries the meaning.
    assert.match(html, /<span class="system-status-dot" aria-hidden="true">/);
    // One link, nothing else focusable inside it.
    assert.equal(html.match(/<a /g)?.length, 1);
    assert.doesNotMatch(html, /<button|tabindex/);
  }
  const unknown = renderToStaticMarkup(
    createElement(SystemStatusLink, { state: "unknown", lang: "pt-BR" }),
  );
  assert.doesNotMatch(unknown, /operaciona/);
});

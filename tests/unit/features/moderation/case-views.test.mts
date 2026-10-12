import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseDetail } from "@/features/moderation/components/case-detail";
import { CaseList } from "@/features/moderation/components/case-list";
import { OverviewStrip } from "@/features/moderation/components/overview-strip";
import { QueueSkeleton } from "@/features/moderation/components/console-skeletons";
import { QueueToolbar } from "@/features/moderation/components/queue-toolbar";
import { DEFAULT_QUEUE_STATE } from "@/features/moderation/queue-filters";
import type {
  CaseHistoryLine,
  CaseReport,
  ModerationCase,
  ModerationCaseDetail,
  ModerationParty,
} from "@/features/moderation/types";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The case list, the case and the numbers above them, drawn on the server
 * the way the page first sends them: what each state offers, what it never
 * offers, and that every word is there in the three languages.
 */

const ME = "00000000-0000-4000-8000-00000000f001";
const AUTHOR = "00000000-0000-4000-8000-00000000a001";
const REVIEW = "00000000-0000-4000-8000-00000000b001";
const R1 = "00000000-0000-4000-8000-00000000c001";
const R2 = "00000000-0000-4000-8000-00000000c002";

const party = (
  id: string,
  username: string,
  role: "USER" | "MODERATOR" = "USER",
): NonNullable<ModerationParty> => ({
  id,
  username,
  display_name: `Nome ${username}`,
  avatar_url: null,
  role,
  suspended: false,
});

function item(patch: Partial<ModerationCase> = {}): ModerationCase {
  return {
    case_key: `REVIEW:${REVIEW}`,
    content_type: "REVIEW",
    content_id: REVIEW,
    target_profile_id: AUTHOR,
    status: "OPEN",
    open_count: 2,
    report_count: 2,
    reporter_count: 2,
    reasons: [
      { reason: "HARASSMENT", count: 1 },
      { reason: "SPAM", count: 1 },
    ],
    critical: false,
    priority: 60,
    priority_level: "high",
    first_reported_at: "2026-10-01T00:00:00.000Z",
    last_reported_at: "2026-10-02T00:00:00.000Z",
    claimed_by: null,
    claimed_by_me: false,
    report_ids: [R1, R2],
    report_statuses: ["OPEN", "OPEN"],
    decided_at: null,
    target: {
      kind: "REVIEW",
      id: REVIEW,
      exists: true,
      public_id: "Rev12345",
      excerpt: "texto cortado",
      game_name: "Hades",
    },
    author: party(AUTHOR, "diego"),
    author_open_cases: 1,
    author_upheld_90d: 2,
    ...patch,
  };
}

const report = (id: string, reason: string, details: string): CaseReport => ({
  id,
  reason,
  details,
  status: "OPEN",
  created_at: "2026-10-01T00:00:00.000Z",
  updated_at: null,
  moderator_note: null,
  reviewed_at: null,
  reviewer: null,
  decider: null,
  decided_at: null,
  reporter: party(`${id.slice(0, -1)}9`, `rep${id.slice(-1)}`),
  reporter_stats: { filed: 5, resolved: 4, dismissed: 1 },
});

function detail(base = item()): ModerationCaseDetail {
  return {
    case: {
      ...base,
      target: { ...base.target, body: "o texto inteiro da avaliação" },
    },
    reports: [
      report(R1, "HARASSMENT", "me xingou"),
      report(R2, "SPAM", "propaganda"),
    ],
    history: [],
    author_record: {
      profile_id: AUTHOR,
      username: "diego",
      display_name: "Nome diego",
      avatar_url: null,
      role: "USER",
      verified: false,
      created_at: "2026-01-01T00:00:00.000Z",
      account_age_days: 300,
      suspended: false,
      banned_at: null,
      banned_until: null,
      ban_reason: null,
      warning_count: 1,
      ban_count: 1,
      unban_count: 1,
      removal_count: 0,
      upheld_90d: 2,
      reports_received: 3,
      open_reports_against: 2,
    },
    author_other_cases: [],
  };
}

function drawCase(
  one: ModerationCase,
  options: {
    lang?: UiLang;
    decidable?: boolean;
    read?: ModerationCaseDetail | null;
  } = {},
) {
  return renderToStaticMarkup(
    createElement(CaseDetail, {
      lang: options.lang ?? "pt-BR",
      item: one,
      detail: options.read === undefined ? detail(one) : options.read,
      loading: false,
      failed: false,
      onRetry: () => {},
      viewerId: ME,
      actorRole: "MODERATOR",
      now: Date.parse("2026-10-03T00:00:00.000Z"),
      decidable: options.decidable ?? true,
      note: "",
      onNote: () => {},
      noteOpen: false,
      onNoteOpen: () => {},
      pendingKey: null,
      busy: false,
      error: null,
      onDecide: () => {},
      onRemove: () => {},
      onAct: () => {},
      onOpenCase: () => {},
      onAccounts: () => {},
    }),
  ).replace(/<!-- -->/g, "");
}

test("an open case shows the whole text, every report, the author, and the decision", () => {
  const html = drawCase(item());
  assert.match(html, /Avaliação de Hades/);
  // The whole text, not the list's excerpt.
  assert.match(html, /o texto inteiro da avaliação/);
  assert.doesNotMatch(html, /texto cortado/);
  // Each report with its reporter's record.
  assert.equal((html.match(/data-case-report=/g) ?? []).length, 2);
  assert.match(html, /me xingou/);
  assert.match(html, /5 denúncias · 4 procedentes · 1 descartada/);
  // The author's standing: suspensions counted, not the unban that ended one.
  assert.match(html, /Suspensões<\/dt><dd[^>]*>1</);
  // The decision, with Resolver the one solid button, and the removal.
  for (const control of [
    'data-triage="resolve"',
    'data-triage="dismiss"',
    'data-triage="take"',
    'data-triage="note"',
    'data-triage="remove"',
    'data-triage="warn"',
    'data-triage="ban"',
  ])
    assert.ok(html.includes(control), control);
  assert.match(html, /bg-brand text-white[^"]*"[^>]*data-triage="resolve"/);
  // Harassment is no spoiler question.
  assert.doesNotMatch(html, /Marcar como spoiler/);
  // Nothing that sends the reader back.
  assert.doesNotMatch(html, /Voltar/);
});

test("a spoiler report offers the spoiler mark", () => {
  const html = drawCase(item({ reasons: [{ reason: "SPOILER", count: 2 }] }));
  assert.match(html, /Marcar como spoiler/);
});

test("a case the reader may not decide says who decides instead", () => {
  const html = drawCase(item({ target_profile_id: ME }), { decidable: false });
  assert.match(
    html,
    /Este caso é sobre você\. Outra pessoa da equipe decide\./,
  );
  assert.doesNotMatch(
    html,
    /data-triage="resolve"|data-triage="remove"|data-triage="ban"/,
  );
});

test("a closed case says how it ended, with nothing left to press", () => {
  const closed = item({
    status: "RESOLVED",
    decided_at: "2026-10-02T12:00:00.000Z",
  });
  const read = detail(closed);
  read.reports = read.reports.map((one) => ({
    ...one,
    status: "RESOLVED",
    decider: party(ME, "eu", "MODERATOR"),
    decided_at: "2026-10-02T12:00:00.000Z",
    moderator_note: "checado",
  }));
  const html = drawCase(closed, { read });
  assert.match(html, /Resolvido por @eu/);
  assert.match(html, /checado/);
  assert.doesNotMatch(html, /data-triage="resolve"|data-triage="take"/);
});

test("the case opens before its read lands, from its row", () => {
  const html = drawCase(item(), { read: null });
  // The head and the preview are the row's; the reports wait.
  assert.match(html, /Avaliação de Hades/);
  assert.match(html, /texto cortado/);
  assert.match(html, /skeleton-block/);
});

test("the case speaks the reader's language", () => {
  const en = drawCase(item(), { lang: "en" });
  assert.match(en, /Review of Hades/);
  assert.match(en, />Resolve</);
  assert.match(en, /5 reports · 4 upheld · 1 dismissed/);
  const es = drawCase(item(), { lang: "es" });
  assert.match(es, /Reseña de Hades/);
  assert.match(es, />Resolver</);
  assert.match(es, /Descartar/);
});

function drawList(rows: ModerationCase[], lang: UiLang = "pt-BR") {
  return renderToStaticMarkup(
    createElement(CaseList, {
      lang,
      state: DEFAULT_QUEUE_STATE,
      rows,
      total: rows.length,
      page: 1,
      pageCount: 1,
      navigating: false,
      now: Date.parse("2026-10-03T00:00:00.000Z"),
      selectedKey: rows[0]?.case_key ?? null,
      checked: new Set<string>(),
      isCheckable: () => true,
      hrefFor: (key) => `/pt-BR/moderation?case=${encodeURIComponent(key)}`,
      onOpen: () => {},
      onCheck: () => {},
      onCheckAll: () => {},
      onPage: () => {},
      onNavigate: () => {},
      onAudit: () => {},
      listRef: null,
      bulk: {
        cases: 0,
        reports: 0,
        note: "",
        onNote: () => {},
        pending: null,
        busy: false,
        onDecide: () => {},
        onCancel: () => {},
      },
    }),
  ).replace(/<!-- -->/g, "");
}

test("a row says what, why, how many, whose and how long, and only critical is red", () => {
  const critical = item({
    case_key: `PROFILE:${AUTHOR}`,
    content_type: "PROFILE",
    content_id: null,
    reasons: [{ reason: "SELF_HARM", count: 1 }],
    critical: true,
    priority_level: "critical",
    report_count: 1,
    target: {
      kind: "PROFILE",
      id: AUTHOR,
      exists: true,
      username: "diego",
      title: "Nome diego",
    },
  });
  const html = drawList([critical, item()]);
  assert.equal((html.match(/data-case-key=/g) ?? []).length, 2);
  // The open case's row is marked, and links to itself.
  assert.match(html, /aria-current="true"/);
  assert.match(html, /href="\/pt-BR\/moderation\?case=PROFILE%3A/);
  // Why: the worst reason, and how many others.
  assert.match(html, /Assédio<span class="text-muted"> \+1<\/span>/);
  // How long: overdue past a day, said in words too.
  assert.match(html, /2 d<span class="sr-only"> \(mais de um dia\)<\/span>/);
  // Red only for the critical row's reason and mark.
  const rows = html.split("data-case-key=").slice(1);
  assert.match(rows[0], /text-danger/);
  assert.doesNotMatch(rows[1], /text-danger/);
  assert.match(html, /2 casos/);
});

test("an empty queue points somewhere, and no match is not a success", () => {
  const clean = drawList([]);
  assert.match(clean, /Nada aberto\. A fila está limpa\./);
  assert.match(clean, /Ver os resolvidos/);
  const filtered = renderToStaticMarkup(
    createElement(CaseList, {
      lang: "pt-BR",
      state: { ...DEFAULT_QUEUE_STATE, reason: "SPAM" },
      rows: [],
      total: 0,
      page: 1,
      pageCount: 1,
      navigating: false,
      now: 0,
      selectedKey: null,
      checked: new Set<string>(),
      isCheckable: () => true,
      hrefFor: () => "",
      onOpen: () => {},
      onCheck: () => {},
      onCheckAll: () => {},
      onPage: () => {},
      onNavigate: () => {},
      onAudit: () => {},
      listRef: null,
      bulk: {
        cases: 0,
        reports: 0,
        note: "",
        onNote: () => {},
        pending: null,
        busy: false,
        onDecide: () => {},
        onCancel: () => {},
      },
    }),
  );
  assert.match(filtered, /Nenhum caso com estes filtros\./);
  assert.match(filtered, /Limpar filtros/);
  assert.doesNotMatch(filtered, /text-success/);
});

test("the overview counts what is waiting, and colours only what is urgent", () => {
  const html = renderToStaticMarkup(
    createElement(OverviewStrip, {
      lang: "pt-BR",
      overview: {
        open_cases: 12,
        open_reports: 19,
        critical_open: 2,
        oldest_open_at: "2026-01-01T00:00:00.000Z",
        mine_reviewing: 1,
        resolved_today: 5,
        dismissed_today: 3,
        median_decision_seconds_7d: 7200,
        per_day: null,
      },
    }),
  );
  assert.equal((html.match(/data-metric=/g) ?? []).length, 7);
  assert.match(html, /Casos abertos/);
  assert.match(html, />12</);
  assert.match(html, /19 denúncias/);
  assert.match(html, /text-danger[^>]*>2</);
  assert.match(html, /text-warning/);
  assert.match(html, />2 h</);
  const none = renderToStaticMarkup(
    createElement(OverviewStrip, {
      lang: "en",
      overview: {
        open_cases: 0,
        open_reports: 0,
        critical_open: 0,
        oldest_open_at: null,
        mine_reviewing: 0,
        resolved_today: 0,
        dismissed_today: 0,
        median_decision_seconds_7d: null,
      },
    }),
  );
  assert.doesNotMatch(none, /text-danger|text-warning/);
  assert.match(none, /no data/);
});

test("what a number counts sits under it, in every tile, as the skeleton draws it", () => {
  // Beside the number, "mediana, 7 dias" and "20 denúncias" were cut at
  // 1024 to 1440 in all three languages, and "3 h" wrapped.
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = renderToStaticMarkup(
      createElement(OverviewStrip, {
        lang,
        overview: {
          open_cases: 18,
          open_reports: 1234,
          critical_open: 0,
          oldest_open_at: null,
          mine_reviewing: 0,
          resolved_today: 0,
          dismissed_today: 0,
          median_decision_seconds_7d: 10,
        },
      }),
    );
    const tiles = html.split("data-metric=").slice(1);
    assert.equal(tiles.length, 7);
    for (const tile of tiles) {
      // The label, then the number and the line under it, stacked.
      assert.match(tile, /<dd class="m-0 grid /, lang);
      assert.match(tile, /class="truncate text-18 /, lang);
      assert.match(tile, /class="block h-4 truncate text-11 leading-4 /, lang);
    }
    assert.match(
      tiles[6],
      /h-4[^>]*>(mediana, 7 dias|median, 7 days|mediana, 7 días)</,
    );
  }
  // The skeleton has the same three lines in each of its seven tiles.
  const skeleton = renderToStaticMarkup(createElement(QueueSkeleton));
  const overview = skeleton.slice(0, skeleton.indexOf("border-b border-line"));
  assert.equal((overview.match(/<span class="h-4"><\/span>/g) ?? []).length, 7);
});

/** A line of the case's history, as `moderation_case` sends it. */
function historyLine(
  id: number,
  action: string,
  at: string,
  patch: Partial<CaseHistoryLine> = {},
): CaseHistoryLine {
  return {
    id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
    moderator_id: ME,
    moderator_username: "eu",
    moderator_display_name: "Eu",
    moderator_avatar_url: null,
    moderator_deleted: false,
    target_profile_id: AUTHOR,
    target_username: "diego",
    target_display_name: "Nome diego",
    target_avatar_url: null,
    report_id: null,
    action,
    reason: "Spam em massa.",
    metadata: null,
    created_at: at,
    content: null,
    count: 1,
    report_ids: [],
    ...patch,
  };
}

test("a case resolved in one go reads as one line in its history", () => {
  // A warning over a case of 130 reports, as the database folds it (0124):
  // the warning, then one line of the 130 reports it resolved, after an
  // earlier take of 40 of them.
  const t = "2026-10-02T12:00:00.000Z";
  const closed = item({ status: "RESOLVED", decided_at: t });
  const read = detail(closed);
  read.history = [
    historyLine(1, "USER_WARNED", t),
    historyLine(2, "REPORT_RESOLVED", t, { count: 130 }),
    historyLine(3, "REPORT_REVIEWING", "2026-10-02T11:00:00.000Z", {
      count: 40,
      reason: null,
    }),
  ];
  for (const [lang, warned, many, taken] of [
    [
      "pt-BR",
      "Avisou uma conta",
      "Resolveu 130 denúncias",
      "Assumiu 40 denúncias",
    ],
    ["en", "Warned an account", "Resolved 130 reports", "Took 40 reports"],
    [
      "es",
      "Avisó a una cuenta",
      "Resolvió 130 denuncias",
      "Asumió 40 denuncias",
    ],
  ] as const) {
    const html = drawCase(closed, { read, lang });
    const history = html.slice(html.indexOf("-history"));
    assert.equal(history.split(many).length - 1, 1, lang);
    assert.match(history, new RegExp(taken), lang);
    // In the database's order: the warning, then what it resolved.
    assert.ok(history.indexOf(warned) < history.indexOf(many), lang);
    assert.doesNotMatch(
      history,
      /Resolveu uma denúncia|Resolved a report|Resolvió una denuncia/,
    );
  }
  // Fewer lines than the database sends: nothing said about older ones.
  assert.doesNotMatch(drawCase(closed, { read }), /linhas mais recentes/);
  // As many as it sends: the history says it shows the newest only.
  read.history = Array.from({ length: 100 }, (_, i) =>
    historyLine(10 + i, "USER_WARNED", t),
  );
  assert.match(
    drawCase(closed, { read }),
    /Mostrando as 100 linhas mais recentes do histórico\./,
  );
});

test("a search too short to look for says so, and is not a filter", () => {
  // `?find=😀`: one character to the database, which the page does not look
  // for. The box kept it and offered "Limpar filtros" over the whole queue.
  const draw = (find: string, lang: UiLang = "pt-BR") =>
    renderToStaticMarkup(
      createElement(QueueToolbar, {
        lang,
        state: { ...DEFAULT_QUEUE_STATE, find },
        overview: null,
        pending: false,
        onNavigate: () => {},
      }),
    );
  const short = draw("😀");
  assert.match(short, /Digite pelo menos 2 caracteres para buscar\./);
  assert.doesNotMatch(short, /Limpar filtros/);
  // The hint is the box's description and a live region, there before it
  // fills.
  const id = /aria-describedby="([^"]+)"/.exec(short)?.[1];
  assert.ok(id);
  assert.match(short, new RegExp(`id="${id}"[^>]*role="status"`));
  assert.match(draw("😀", "en"), /Type at least 2 characters to search\./);
  assert.match(draw("😀", "es"), /Escribe al menos 2 caracteres para buscar\./);
  // A real search is a filter, with nothing said under it.
  const found = draw("ana");
  assert.match(found, /Limpar filtros/);
  assert.doesNotMatch(found, /pelo menos 2 caracteres/);
  assert.match(found, /id="[^"]+"[^>]*role="status"><\/p>/);
});

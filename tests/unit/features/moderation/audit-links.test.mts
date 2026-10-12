import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuditLog } from "@/features/moderation/components/audit-log";
import { auditContentLink } from "@/features/moderation/components/report-target";
import type {
  ModerationAction,
  ModerationTarget,
} from "@/features/moderation/types";

/**
 * A line of the audit log said what somebody did and to whom, and led
 * nowhere: no way to the report it decided or to the thing it was about. The
 * database now names both (`report_id`, and `content` in a report target's
 * shape), and the line links whatever can still be opened.
 */

const REPORT = "4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";

test("a line opens its content while that content can still be opened", () => {
  const review: ModerationTarget = {
    kind: "REVIEW",
    id: "r1",
    exists: true,
    public_id: "Rev12345",
  };
  assert.deepEqual(auditContentLink(review, "pt-BR"), {
    href: "/pt-BR/review/Rev12345",
    removed: false,
  });
  // A live comment opens inside its thread.
  const comment: ModerationTarget = {
    kind: "CONTENT_COMMENT",
    id: "c1",
    exists: true,
    deleted: false,
    public_id: "Com12345",
    posted_on: { kind: "LIST", id: "l1", exists: true, public_id: "List1234" },
  };
  assert.deepEqual(auditContentLink(comment, "en"), {
    href: "/en/lists/List1234#comment-Com12345",
    removed: false,
  });
  // A comment taken down opens the post it was on.
  assert.deepEqual(
    auditContentLink(
      { ...comment, deleted: true, removed_by_staff: true },
      "es",
    ),
    { href: "/es/lists/List1234", removed: true },
  );
  // A wall comment taken down opens the wall.
  assert.deepEqual(
    auditContentLink(
      {
        kind: "PROFILE_COMMENT",
        id: "c2",
        exists: true,
        deleted: true,
        posted_on: { kind: "PROFILE", id: "p1", exists: true, username: "ana" },
      },
      "pt-BR",
    ),
    { href: "/pt-BR/u/ana", removed: true },
  );
});

test("nothing is linked that is gone or already linked", () => {
  // A removed review is deleted: no row, no public id.
  assert.equal(
    auditContentLink({ kind: "REVIEW", id: "r1", exists: false }, "pt-BR"),
    null,
  );
  assert.equal(
    auditContentLink(
      {
        kind: "SCREENSHOT",
        id: "s1",
        exists: true,
        deleted: true,
        public_id: "Shot1234",
      },
      "pt-BR",
    ),
    null,
  );
  // The line already links the account by its handle.
  assert.equal(
    auditContentLink(
      { kind: "PROFILE", id: "p1", exists: true, username: "ana" },
      "pt-BR",
    ),
    null,
  );
  // USER_* lines carry no content.
  assert.equal(auditContentLink(null, "pt-BR"), null);
});

function line(overrides: Partial<ModerationAction>): ModerationAction {
  return {
    id: "a1",
    moderator_id: "m1",
    moderator_username: "mod",
    moderator_display_name: null,
    moderator_avatar_url: null,
    moderator_deleted: false,
    target_profile_id: "p1",
    target_username: "ana",
    target_display_name: null,
    target_avatar_url: null,
    report_id: null,
    action: "REPORT_DISMISSED",
    reason: null,
    metadata: null,
    created_at: "2026-10-01T12:00:00.000Z",
    content: null,
    ...overrides,
  };
}

function render(actions: ModerationAction[]) {
  return renderToStaticMarkup(
    createElement(AuditLog, {
      lang: "pt-BR",
      actions,
      staff: [],
      filters: { by: null, action: null, who: "" },
      page: 1,
      pageCount: 1,
      total: actions.length,
      busy: false,
      onGo: () => {},
      onFilter: () => {},
      onOpenReport: () => {},
    }),
  ).replace(/<!-- -->/g, "");
}

test("an audit line offers its case and its content", () => {
  const html = render([
    line({
      report_id: REPORT,
      content: {
        kind: "LIST",
        id: "l1",
        exists: true,
        public_id: "List1234",
      },
    }),
  ]);
  // The report it decided is opened as its case, beside the queue.
  assert.match(html, />Ver o caso</);
  // In a new tab, like every other link out of the console.
  assert.match(
    html,
    /<a target="_blank"[^>]*href="\/pt-BR\/lists\/List1234">Abrir o conteúdo/,
  );
  // A decision about an account has neither.
  const account = render([line({ action: "USER_WARNED" })]);
  assert.doesNotMatch(account, /Ver o caso|Abrir o conteúdo/);
});

test("the console reads 'Meus' and a report's case from the database", async () => {
  const source = await readFile(
    path.join(process.cwd(), "src/features/moderation/server/console-read.ts"),
    "utf8",
  );
  // "Meus" is the database's MINE, beside the tab it narrows.
  assert.match(source, /case_status=>\$\{caseStatusParam\(state\)\}::text/);
  const filters = await readFile(
    path.join(process.cwd(), "src/features/moderation/queue-filters.ts"),
    "utf8",
  );
  assert.match(filters, /return state\.mine \? "MINE" : state\.status;/);
  // A named report is read in whatever state it is, whatever reason or kind
  // the address still names, so a filter left on cannot make it read as gone,
  // and its case opens beside the list.
  assert.match(
    source,
    /moderation_reports\(report_status=>\$\{"ALL"\}::text,page_limit=>\$\{1\},page_offset=>\$\{0\},report_ids=>\$\{sql\.param\(\[report\]\)\}::uuid\[\]\)/,
  );
  assert.match(
    source,
    /state\.caseKey \?\?\s+\(state\.report \? await caseOfReport\(db, state\.report\) : null\)/,
  );
  const consoleSource = await readFile(
    path.join(
      process.cwd(),
      "src/features/moderation/components/moderation-console.tsx",
    ),
    "utf8",
  );
  assert.match(
    consoleSource,
    /function openReport\(reportId: string\) \{[\s\S]{0,200}report: reportId, caseKey: null/,
  );
});

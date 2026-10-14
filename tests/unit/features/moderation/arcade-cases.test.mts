import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parseCaseKey } from "@/features/moderation/case-key";
import { caseTitle } from "@/features/moderation/cases";
import {
  ARCADE_MODERATION_ACTIONS,
  AUDIT_ACTIONS,
  MODERATION_ACTIONS,
  MODERATION_CONTENT_TYPES,
  moderationActionLabel,
  reportContentLabel,
} from "@/features/moderation/moderation";
import {
  DEFAULT_QUEUE_STATE,
  MODERATION_VIEWS,
  parseQueueState,
  queueSearch,
} from "@/features/moderation/queue-filters";
import {
  ARCADE_REPORT_KIND,
  ARCADE_REPORT_REASONS,
  CRITICAL_REPORT_REASONS,
  MODERATION_REPORT_REASONS,
  REPORT_REASONS,
  reportReasonIcon,
  reportReasonLabel,
  reportReasonsFor,
} from "@/features/moderation/report-reasons";

/**
 * An Arcade game as a kind of case (arcade.md 9.4): it parses, it has a
 * name and a title, its reasons start with a scam, and the console's address
 * holds its Arcade view.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const APP = "4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";

test("an Arcade game is a kind of case, named in three languages", () => {
  assert.ok(
    (MODERATION_CONTENT_TYPES as readonly string[]).includes("ARCADE_APP"),
  );
  assert.deepEqual(parseCaseKey(`arcade_app:${APP.toUpperCase()}`), {
    key: `ARCADE_APP:${APP}`,
    kind: "ARCADE_APP",
    id: APP,
  });
  const names = LANGS.map((lang) => reportContentLabel("ARCADE_APP", lang));
  assert.equal(new Set(names).size, 3);
  assert.ok(!names.includes("ARCADE_APP"));
  const title = caseTitle(
    {
      content_type: "ARCADE_APP",
      author: null,
      target: {
        kind: "ARCADE_APP",
        id: APP,
        exists: true,
        title: "Gato Espacial",
        slug: "gato-espacial",
      },
    },
    "pt-BR",
  );
  assert.equal(title, "Jogo “Gato Espacial” no Arcade");
});

test("a scam has words and a mark, and leads what a player can say about a game", () => {
  for (const lang of LANGS)
    assert.notEqual(reportReasonLabel("SCAM", lang), "SCAM");
  assert.notEqual(reportReasonIcon("SCAM"), reportReasonIcon("NOT_A_REASON"));
  const reasons = reportReasonsFor(ARCADE_REPORT_KIND);
  assert.equal(reasons[0], "SCAM");
  assert.equal(reasons.at(-1), "OTHER");
  assert.deepEqual(reasons, ARCADE_REPORT_REASONS);
  for (const critical of CRITICAL_REPORT_REASONS)
    assert.ok((reasons as readonly string[]).includes(critical), critical);
  // A game is not a post: nobody reports it for a spoiler.
  assert.ok(!(reasons as readonly string[]).includes("SPOILER"));
  // The console's filter offers every value, SCAM included; the site's own
  // posts keep theirs, each with a rule in the guidelines.
  assert.deepEqual(
    [...MODERATION_REPORT_REASONS].sort(),
    [...REPORT_REASONS, "SCAM"].sort(),
  );
  assert.ok(!(REPORT_REASONS as readonly string[]).includes("SCAM"));
});

test("Arcade's audit lines are written in words and offered by the filter", async () => {
  for (const action of ARCADE_MODERATION_ACTIONS)
    for (const lang of LANGS)
      assert.notEqual(
        moderationActionLabel(action, lang),
        action.replaceAll("_", " ").toLowerCase(),
        `${action} has no ${lang} label`,
      );
  assert.deepEqual(AUDIT_ACTIONS, [
    ...MODERATION_ACTIONS,
    ...ARCADE_MODERATION_ACTIONS,
  ]);
  // Once 0128 states the constraint, the console names every Arcade action
  // it allows, and no other.
  const root = path.join(process.cwd(), "db", "migrations");
  const files = (await readdir(root))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  let allowed: string[] | null = null;
  for (const name of files) {
    const sql = await readFile(path.join(root, name), "utf8");
    const check =
      /moderation_actions_type_check\s+CHECK\s*\(\s*action\s+IN\s*\(([^)]+)\)/i.exec(
        sql,
      );
    if (check)
      allowed = [...check[1].matchAll(/'([A-Z_]+)'/g)].map((one) => one[1]);
  }
  if (allowed?.some((one) => one.startsWith("ARCADE_")))
    assert.deepEqual(
      allowed.filter((one) => one.startsWith("ARCADE_")).sort(),
      [...ARCADE_MODERATION_ACTIONS].sort(),
    );
});

test("the Arcade view, its tab, its review and its game live in the address", () => {
  assert.ok((MODERATION_VIEWS as readonly string[]).includes("arcade"));
  const address = `?view=arcade&arcade=published&item=release%3A${APP}&app=${APP}`;
  const state = parseQueueState(new URLSearchParams(address));
  assert.equal(state.view, "arcade");
  assert.equal(state.arcade, "published");
  assert.equal(state.item, `release:${APP}`);
  assert.equal(state.app, APP);
  assert.equal(queueSearch(state), address);
  // The defaults stay out of the address, and nonsense falls back.
  assert.equal(
    queueSearch({ ...DEFAULT_QUEUE_STATE, view: "arcade" }),
    "?view=arcade",
  );
  const bad = parseQueueState(
    new URLSearchParams("view=arcade&arcade=nope&item=post:1&app=x"),
  );
  assert.equal(bad.arcade, "queue");
  assert.equal(bad.item, null);
  assert.equal(bad.app, null);
  // A scam is a reason the queue can be narrowed by.
  assert.equal(
    parseQueueState(new URLSearchParams("reason=scam")).reason,
    "SCAM",
  );
});

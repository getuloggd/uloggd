import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  CRITICAL_REPORT_REASONS,
  REPORT_DETAILS_MAX,
  REPORT_KINDS,
  REPORT_OTHER_MIN,
  REPORT_REASONS,
  reportDetailsProblem,
  reportReasonIcon,
  reportReasonLabel,
  reportReasonsFor,
} from "@/features/moderation/report-reasons";
import {
  guidelineAnchor,
  GUIDELINES_ID,
} from "@/features/moderation/guidelines";

/**
 * Which reasons each kind of thing can be reported for, decided in one
 * place. Every surface used to choose its own four or five, so a screenshot
 * could not be reported for child safety or violence and nothing offered
 * self-harm at all.
 */

test("every kind offers the reasons the queue puts first", () => {
  for (const kind of REPORT_KINDS)
    for (const critical of CRITICAL_REPORT_REASONS)
      assert.ok(
        reportReasonsFor(kind).includes(critical as never),
        `${kind} cannot be reported for ${critical}`,
      );
});

test("a spoiler is something posts and comments contain, never an account", () => {
  // The database refuses a SPOILER report about a profile (23514).
  assert.ok(!reportReasonsFor("PROFILE").includes("SPOILER"));
  for (const kind of REPORT_KINDS.filter((one) => one !== "PROFILE"))
    assert.ok(reportReasonsFor(kind).includes("SPOILER"), kind);
});

test("only an account can be reported for impersonation", () => {
  assert.ok(reportReasonsFor("PROFILE").includes("IMPERSONATION"));
  for (const kind of REPORT_KINDS.filter((one) => one !== "PROFILE"))
    assert.ok(!reportReasonsFor(kind).includes("IMPERSONATION"), kind);
});

test("what an image shows comes first on a screenshot", () => {
  assert.deepEqual(reportReasonsFor("SCREENSHOT").slice(0, 3), [
    "SEXUAL_CONTENT",
    "VIOLENCE",
    "CHILD_SAFETY",
  ]);
});

test("every offered reason is a value the database accepts, with words and a mark", () => {
  for (const kind of REPORT_KINDS) {
    const reasons = reportReasonsFor(kind);
    assert.equal(new Set(reasons).size, reasons.length, `${kind} repeats one`);
    assert.equal(reasons.at(-1), "OTHER", `${kind} does not end with Outro`);
    for (const reason of reasons) {
      assert.ok(REPORT_REASONS.includes(reason), reason);
      for (const lang of ["pt-BR", "en", "es"] as const)
        assert.notEqual(reportReasonLabel(reason, lang), reason);
    }
  }
  const fallback = reportReasonIcon("NOT_A_REASON");
  for (const reason of ["SELF_HARM", "VIOLENCE", "SPOILER"])
    assert.notEqual(
      reportReasonIcon(reason),
      fallback,
      `${reason} has no icon`,
    );
});

test("Outro asks for a sentence, and every report has one limit", () => {
  assert.equal(reportDetailsProblem(null, "anything"), "reason");
  assert.equal(reportDetailsProblem("OTHER", ""), "required");
  assert.equal(reportDetailsProblem("OTHER", " ".repeat(30)), "required");
  assert.equal(
    reportDetailsProblem("OTHER", "x".repeat(REPORT_OTHER_MIN)),
    null,
  );
  assert.equal(reportDetailsProblem("SPAM", ""), null);
  assert.equal(
    reportDetailsProblem("SPAM", "x".repeat(REPORT_DETAILS_MAX + 1)),
    "too_long",
  );
});

test("every reason a report can name points at a rule in the guidelines", async () => {
  const page = await readFile(
    path.join(process.cwd(), "src/features/about/components/safety-page.tsx"),
    "utf8",
  );
  for (const reason of REPORT_REASONS.filter((one) => one !== "OTHER")) {
    const anchor = guidelineAnchor(reason);
    assert.notEqual(anchor, GUIDELINES_ID, `${reason} has no rule of its own`);
  }
  // The anchors are drawn from the same reasons on the page.
  assert.match(page, /id=\{guidelineAnchor\(rule\.reason\)\}/);
  assert.equal(guidelineAnchor("OTHER"), GUIDELINES_ID);
});

async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(full)));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
}

test("one report dialog: nothing else posts a report", async () => {
  const offenders: string[] = [];
  for (const file of await sources(path.join(process.cwd(), "src"))) {
    const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
    if (rel === "src/components/shared/report-dialog.tsx") continue;
    if (rel.startsWith("src/app/api/")) continue;
    const source = await readFile(file, "utf8");
    if (/api\.post[^(]*\(\s*["'`]\/reports["'`]/.test(source))
      offenders.push(rel);
  }
  assert.deepEqual(
    offenders,
    [],
    "these post a report themselves instead of opening ReportDialog",
  );
});

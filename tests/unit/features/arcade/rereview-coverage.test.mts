import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { overdueForQuarter } from "@/features/arcade/components/moderation/arcade-published";
import { ArcadeCoverageSkeleton } from "@/features/arcade/components/moderation/arcade-skeletons";

/**
 * The quarter's re-review coverage in the staff console: the strip at the
 * top of Re-revisões and the age of a game's last review in Publicados. The
 * strip's placeholder stands in the strip's own line boxes, and both say a
 * game is overdue by the quarter the server counts with.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

test("the coverage strip waits in the strip's own line boxes, without the list's toggle", async () => {
  const html = renderToStaticMarkup(createElement(ArcadeCoverageSkeleton));
  // Four figures, each its number's line (17px, snug) over its name's
  // (11px, snug), 2px apart, as `Figure` draws them.
  assert.equal(
    html.match(/flex h-\[1\.375em\] items-center text-17/g)?.length,
    4,
  );
  assert.equal(
    html.match(/flex h-\[1\.375em\] items-center text-11/g)?.length,
    4,
  );
  assert.equal(html.match(/class="grid min-w-0 gap-0\.5"/g)?.length, 4);
  // The draw's line at 12px, normal leading: one line, and a second on a
  // phone, where the sentence wraps.
  assert.match(
    html,
    /<span class="grid text-12" data-coverage-draw-skeleton="true"><span class="flex h-\[1\.5em\] items-center">/,
  );
  assert.match(html, /flex h-\[1\.5em\] items-center sm:hidden/);
  // The toggle for the list exists only with a game coming due: not drawn.
  assert.doesNotMatch(html, /pointer-coarse:h-10|h-8/);

  // The strip still sets its text in those sizes and leadings; a change
  // there has to move the placeholder with it.
  const strip = await read(
    "src/features/arcade/components/moderation/arcade-coverage.tsx",
  );
  assert.match(strip, /"flex min-w-0 flex-col-reverse gap-0\.5"/);
  assert.match(strip, /<dt className="text-11 leading-snug text-muted">/);
  assert.match(strip, /"m-0 text-17 leading-snug font-semibold tabular-nums"/);
  assert.match(
    strip,
    /className="m-0 text-12 leading-normal text-muted"\s+data-coverage-draw/,
  );
});

test("a published game is overdue by the server's quarter, counted as the coverage strip counts it", () => {
  const now = Date.parse("2026-10-14T12:00:00Z");
  const ago = (days: number, extra = 0) =>
    new Date(now - days * 86_400_000 - extra).toISOString();
  // Never reviewed counts as overdue, as in `arcade_rereview_coverage`.
  assert.equal(overdueForQuarter(null, 90, now), true);
  assert.equal(overdueForQuarter(ago(89), 90, now), false);
  // Overdue past the quarter to the millisecond (the strip's
  // `last_reviewed_at < now() - interval '90 days'`), not by whole days.
  assert.equal(overdueForQuarter(ago(90), 90, now), false);
  assert.equal(overdueForQuarter(ago(90, 1), 90, now), true);
  // Whatever quarter the server answers with.
  assert.equal(overdueForQuarter(ago(61), 60, now), true);
  assert.equal(overdueForQuarter(ago(61), 90, now), false);
});

test("Publicados reads its quarter from the server's answer, not a number of its own", async () => {
  const published = await read(
    "src/features/arcade/components/moderation/arcade-published.tsx",
  );
  assert.match(published, /readArcadeCoverage\(controller\.signal\)/);
  assert.match(published, /setQuarterDays\(answer\.data\.quarter_days\)/);
  assert.match(
    published,
    /overdueForQuarter\(item\.last_reviewed_at, quarterDays, now\)/,
  );
  assert.doesNotMatch(published, /\b90\b/);
});

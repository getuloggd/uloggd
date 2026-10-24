import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * The moderation console and the suspension screen, held to the shape their
 * pages draw and to the styling rule they were migrated under.
 */

const ROOT = process.cwd();
const APP = "src/app/[lang]/(platform)";
const COMPONENTS = "src/features/moderation/components";
// As LF: the slices below look for "\n  }\n", and a core.autocrlf
// checkout (every worktree on Windows) has CRLF on disk.
const read = async (file: string) =>
  (await readFile(path.join(ROOT, file), "utf8")).replace(/\r\n/g, "\n");

test("the console's skeleton draws its sections, the queue's tabs and the view asked for", async () => {
  const loading = await read(`${APP}/moderation/loading.tsx`);
  const skeletons = await read(`${COMPONENTS}/console-skeletons.tsx`);
  // The four sections in the title row (reports, accounts, audit and
  // Arcade), then the six tabs of the queue (four states, "Meus" and
  // "Todos"), as the shared tab boxes.
  assert.match(skeletons, /<TabBarSkeleton\s+count=\{4\}/);
  assert.match(skeletons, /<TabBarSkeleton count=\{6\}/);
  // It reads the view, and the Arcade view's tab, from the address, like the
  // page, and draws that one.
  assert.match(
    loading,
    /const \{ view, arcade \} = parseQueueState\(useSearchParams\(\)\)/,
  );
  assert.match(loading, /<ViewSkeleton view=\{view\} arcade=\{arcade\} \/>/);
  assert.match(skeletons, /<ArcadeViewSkeleton tab=\{arcade\} \/>/);
  // The same frame as the console, which fills the window for the queue.
  assert.match(loading, /className=\{consoleFrameClass\(view\)\}/);
  const console = await read(`${COMPONENTS}/moderation-console.tsx`);
  assert.match(console, /className=\{consoleFrameClass\(view\)\}/);
  // No side rail: the console shows one section at a time.
  assert.doesNotMatch(loading, /rail/);
  assert.match(loading, /aria-busy="true"/);
  // The rows the old skeleton drew were wider than a phone's panel: every
  // bar now sits in a box that can shrink.
  assert.doesNotMatch(
    skeletons,
    /className="skeleton-block[^"]*(?<![\w:-])w-(72|64)\b(?![^"]*max-w-full)/,
  );
});

test("the suspension screen waits in its own card, not the lists' form", async () => {
  const loading = await read(`${APP}/suspended/loading.tsx`);
  assert.doesNotMatch(loading, /form-loading-card/);
  assert.match(loading, /w-\[min\(560px,100%\)\]/);
  assert.match(loading, /aria-busy="true"/);
  // The countdown starts from the server's clock, so its first text matches.
  const page = await read(`${APP}/suspended/page.tsx`);
  assert.match(page, /renderedAt=\{/);
  const countdown = await read(`${APP}/suspended/countdown.tsx`);
  assert.match(countdown, /useState\(renderedAt\)/);
  assert.doesNotMatch(countdown, /useNow\(/);
});

async function files(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await files(full)));
    else found.push(full);
  }
  return found;
}

test("moderation has no stylesheet left and no class that points at one", async () => {
  const all = [
    ...(await files(path.join(ROOT, "src/features/moderation"))),
    ...(await files(path.join(ROOT, APP, "moderation"))),
    ...(await files(path.join(ROOT, APP, "suspended"))),
  ];
  assert.deepEqual(
    all.filter((file) => file.endsWith(".css")),
    [],
    "a moderation stylesheet is back",
  );
  for (const file of all.filter((one) => one.endsWith(".tsx"))) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(
      source,
      /className="(moderation|suspension)-/,
      path.relative(ROOT, file),
    );
  }
});

test("the console reads the tokens: no hard-coded colour, no weight of its own", async () => {
  // The removal control that sits over a picture keeps its scrim (white and
  // black over artwork are the styling rule's exception); the console itself
  // draws only with the theme's colours and weights.
  const console = [
    ...(await files(path.join(ROOT, COMPONENTS))).filter(
      (file) => !file.endsWith("staff-remove.tsx"),
    ),
    ...(await files(path.join(ROOT, APP, "moderation"))),
  ];
  for (const file of console.filter((one) => /\.tsx?$/.test(one)))
    assert.doesNotMatch(
      await readFile(file, "utf8"),
      /text-\[#|bg-\[#|bg-black\/|font-\[\d+\]/,
      path.relative(ROOT, file),
    );
});

test("the console page is named in the tab", async () => {
  const page = await read(`${APP}/moderation/page.tsx`);
  assert.match(page, /export async function generateMetadata/);
  assert.match(page, /privatePageMetadata/);
  assert.match(page, /tri\(lang, "Moderação", "Moderation", "Moderación"\)/);
});

test("a refusal from the database is answered by what it was", async () => {
  const route = await read("src/app/api/moderation/route.ts");
  // A stale decision is a conflict that says what the report is now, not
  // the 403 every failure used to be.
  assert.match(route, /code === "55006"[\s\S]*status: 409/);
  assert.match(route, /error: "conflict", current: hint/);
  assert.match(route, /code === "P0002"[\s\S]*status: 404/);
  // A case that does not exist (any more) is not found, not refused.
  assert.match(
    route,
    /error\?\.code === "P0002" \|\| \(!error && !data\)\)\s*return Response\.json\(\{ error: "not_found" \}, \{ status: 404/,
  );
  // The route is still the session's alone, checked for its origin.
  assert.match(route, /if \(!sameOrigin\(request\)\)/);
});

test("taking and deciding are requests the route accepts, against a status", async () => {
  // "Assumir análise" sent REVIEWING to a schema that only took RESOLVED
  // and DISMISSED, so every take came back refused.
  const actions = await read(
    "src/features/moderation/server/moderation-actions.ts",
  );
  assert.match(
    actions,
    /const reportStatus = z\.enum\(MODERATION_REPORT_STATE_VALUES\)/,
  );
  assert.match(
    actions,
    /do: z\.literal\("report"\),[\s\S]*status: reportStatus/,
  );
  assert.match(actions, /expected_status=>/);
  // A case is every one of its reports, each against the status it was seen
  // in, in one call, up to a page of cases.
  assert.match(
    actions,
    /do: z\.literal\("decide"\),[\s\S]*expected: reportStatus\.nullable\(\)[\s\S]*\.max\(MODERATION_BULK_LIMIT\),\s*status: reportStatus/,
  );
  assert.match(
    actions,
    /public\.moderate_reports\(target_reports=>[\s\S]*expected_statuses=>/,
  );
  const states = await read("src/features/moderation/moderation.ts");
  assert.match(states, /"OPEN",\s*"REVIEWING",\s*"RESOLVED",\s*"DISMISSED"/);
  assert.match(states, /export const MODERATION_BULK_LIMIT = 100;/);
});

test("a warning, a suspension or a removal from a case resolves its reports with it", async () => {
  // Warning from a report card left the report open, with no report on the
  // audit line. The dialogs name the case's reports and the database
  // resolves them in the same transaction (0124's `target_reports`).
  const dialogs = await read(`${COMPONENTS}/moderation-dialogs.tsx`);
  assert.match(dialogs, /do: "profile",[\s\S]{0,200}reports,\s*\}\)/);
  for (const kind of ["comment", "screenshot", "spoiler", "post"])
    assert.match(
      dialogs,
      new RegExp(`do: "${kind}",[\\s\\S]{0,160}reports,`),
      kind,
    );
  const actions = await read(
    "src/features/moderation/server/moderation-actions.ts",
  );
  for (const fn of [
    "moderate_profile",
    "moderate_content_comment",
    "moderate_profile_comment",
    "moderate_screenshot",
    "moderate_post",
    "moderate_spoiler",
  ])
    assert.match(
      actions,
      new RegExp(`public\\.${fn}\\([^\`]*target_reports=>`),
      fn,
    );
  // The case is called resolved only when the database says its reports
  // are: the named ones by where all of them stand (never by whichever row
  // came first), the rest by whether `resolveRest` closed them.
  assert.match(actions, /return namedReportsStatus\(rows\.map\(/);
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  assert.match(
    queue,
    /let resolved = Boolean\(key\) && report === "RESOLVED";[\s\S]{0,200}const rest = await decisions\.resolveRest\(key, target\.rest, reason\);\s+resolved = rest\.closed;[\s\S]{0,80}if \(key && resolved\) decisions\.land\(key, "RESOLVED", null, committed\)/,
  );
  assert.match(
    queue,
    /let resolved = Boolean\(key\) && outcome\.report === "RESOLVED";[\s\S]{0,200}const rest = await decisions\.resolveRest\(key, target\.rest, note\);\s+resolved = rest\.closed;[\s\S]{0,80}if \(key && resolved\) decisions\.land\(key, "RESOLVED", note, committed\)/,
  );
});

test("a case reported by a crowd is decided in parts, never refused for its size", async () => {
  // More open reports than one call may carry got a 400 on every attempt:
  // decisions go in parts of 100, and a sanction or a removal names up to
  // 1000 (what the database resolves with it in one transaction) and
  // resolves any rest after it.
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  for (const name of [
    "decideCase",
    "undoDecision",
    "decideSelected",
    "resolveRest",
  ]) {
    const start = hook.indexOf(`async function ${name}(`);
    assert.ok(start > 0, name);
    const body = hook.slice(start, hook.indexOf("\n  }\n", start));
    assert.match(body, /decideInChunks\(/, name);
    assert.match(body, /MODERATION_BULK_LIMIT/, name);
    assert.doesNotMatch(body, /await moderate\(/, name);
  }
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  assert.match(
    queue,
    /reports: open\.length\s+\? open\.slice\(0, MODERATION_CASE_ACTION_LIMIT\)/,
  );
  assert.match(queue, /rest: open\.slice\(MODERATION_CASE_ACTION_LIMIT\)/);
  assert.match(
    queue,
    /reports: next\.reports\.slice\(0, MODERATION_CASE_ACTION_LIMIT\)/,
  );
  assert.match(
    queue,
    /rest: next\.reports\.slice\(MODERATION_CASE_ACTION_LIMIT\)/,
  );
  assert.doesNotMatch(queue, /MODERATION_BULK_LIMIT/);
  // The route takes as many as the database does for an action from a case,
  // and a decision stays at 100.
  const actions = await read(
    "src/features/moderation/server/moderation-actions.ts",
  );
  assert.match(
    actions,
    /const caseReports = z\s+\.array\(z\.uuid\(\)\)\s+\.max\(MODERATION_CASE_ACTION_LIMIT\)/,
  );
  assert.match(
    actions,
    /do: z\.literal\("decide"\),[\s\S]{0,240}\.max\(MODERATION_BULK_LIMIT\)/,
  );
  const limits = await read("src/features/moderation/moderation.ts");
  assert.match(limits, /export const MODERATION_BULK_LIMIT = 100;/);
  assert.match(limits, /export const MODERATION_CASE_ACTION_LIMIT = 1000;/);
  // The bulk bar no longer refuses a selection for its size.
  const bar = await read(`${COMPONENTS}/bulk-bar.tsx`);
  assert.doesNotMatch(bar, /MODERATION_BULK_LIMIT|Desmarque alguns casos/);
});

test("a search the database refuses empties the list, not the page", async () => {
  const reader = await read("src/features/moderation/server/console-read.ts");
  assert.match(reader, /const search = caseSearch\(state\.find\)/);
  assert.match(
    reader,
    /if \(search\) await db\.execute\(sql`savepoint case_search`\)/,
  );
  assert.match(
    reader,
    /if \(!search \|\| databaseCode\(error\) !== "22023"\) throw error;\s+await db\.execute\(sql`rollback to savepoint case_search`\);\s+return \{ cases: \[\], total: 0, page: 1, pageCount: 1 \};/,
  );
  // The zone is checked for its shape only, PostgreSQL judges the name.
  assert.doesNotMatch(reader, /supportedValuesOf/);
  assert.match(reader, /savepoint overview_zone/);
});

test("the selected case keeps its mark under the pointer, and only critical is red", async () => {
  const row = await read(`${COMPONENTS}/case-row.tsx`);
  // The mark of the open case is an inset edge no hover replaces; the card
  // that was here lost its state colour to a hover border.
  assert.match(
    row,
    /selected &&\s+"bg-raised shadow-\[inset_2px_0_0_var\(--brand-blurple\)\] hover:bg-raised"/,
  );
  assert.doesNotMatch(row, /hover:shadow|hover:border/);
  // Red in a row is the critical reason and the critical mark, nothing else.
  assert.equal((row.match(/text-danger/g) ?? []).length, 1);
  const mark = await read(`${COMPONENTS}/priority-mark.tsx`);
  assert.match(mark, /if \(level === "critical"\)[\s\S]*text-danger/);
  assert.equal((mark.match(/text-danger/g) ?? []).length, 1);
});

test("a case offers no decision the database would refuse", async () => {
  const detail = await read(`${COMPONENTS}/case-detail.tsx`);
  // The note and the decision row are behind the rule; without it the case
  // says who decides instead.
  const start = detail.indexOf("{decidable ? (");
  const instead = detail.indexOf("Este caso é sobre você.", start);
  assert.ok(start > 0 && instead > start, "the footer is behind `decidable`");
  const offered = detail.slice(start, instead);
  for (const control of [
    'data-triage="note"',
    'data-triage="take"',
    'data-triage="resolve"',
    'data-triage="dismiss"',
  ])
    assert.ok(offered.includes(control), control);
  assert.match(detail.slice(start), /Outra pessoa da equipe decide\./);
  assert.match(detail.slice(start), /Quem decide é um admin\./);
  // The removal and the account's buttons follow the same rule.
  assert.match(detail, /const removal =\s+open && decidable \?/);
  assert.match(detail, /decidable=\{decidable && open\}/);
  const author = await read(`${COMPONENTS}/case-author.tsx`);
  assert.match(author, /\{author && decidable && \(/);
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  // The same rule picks what a bulk decision may select.
  assert.match(queue, /mayDecideReport\(item, role, viewerId, actorRole\)/);
  assert.match(queue, /isOpenStatus\(item\.status\) && mayDecide\(item\)/);
});

test("a refused decision is said once, by the alert where it is drawn", async () => {
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  // Whatever goes to a case's alert or the one at the foot of the window
  // does not also go to the polite status region: every refusal used to be
  // read out twice.
  const shown = new Set<string>();
  for (const match of hook.matchAll(
    /(?:caseError\([^,]+, |setDecisionError\()(\w+)\)/g,
  ))
    shown.add(match[1]);
  shown.delete("null");
  assert.ok(shown.size > 0, "no alert found to check");
  for (const name of shown)
    assert.doesNotMatch(
      hook,
      new RegExp(`announce\\(${name}\\)`),
      `${name} is drawn as an alert and announced as well`,
    );
});

test("a decision refused because the case moved on is said where it outlives the refresh", async () => {
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  const decide = hook.slice(
    hook.indexOf("async function decideCase("),
    hook.indexOf("async function undoDecision("),
  );
  assert.ok(decide.length > 0, "decideCase() not found");
  // Somebody got there first, or the case is gone: the refresh takes the
  // case away (or redraws it decided, without the footer its alert sat in),
  // so a message on the case lasted one round trip.
  const moved = decide.slice(decide.indexOf("if (!done.length) {"));
  const branch = moved.slice(0, moved.indexOf("return false;"));
  assert.match(branch, /conflictMessage\(/);
  assert.match(branch, /goneMessage\(\)/);
  assert.match(branch, /setDecisionError\(refusal\)/);
  assert.match(branch, /refreshQueue\(\)/);
  assert.doesNotMatch(branch, /caseError\(/);
  // Focus stays on the case if the refresh keeps it, or goes to its neighbour.
  assert.match(branch, /onLeave\(item\.case_key, true\)/);
  // A dropped connection or any other refusal keeps its case, and says it
  // there; neither message is one of the two that moved.
  const failed = decide.slice(
    decide.indexOf("if (!answer.ok && !answer.outcomes.length) {"),
    decide.indexOf("if (!done.length) {"),
  );
  assert.ok(failed.length > 0, "the failed branch was not found");
  assert.match(failed, /caseError\(item\.case_key, message\)/);
  assert.doesNotMatch(failed, /conflictMessage|goneMessage/);
  // A part that failed after others landed: said on the case, which stays
  // open with the rest of its reports, and not drawn as decided.
  const stopped = failed.slice(failed.indexOf("if (!answer.ok) {"));
  assert.match(stopped, /caseError\(\s*item\.case_key,\s*stoppedMessage\(/);
  assert.match(stopped, /refreshQueue\(\)/);
  assert.doesNotMatch(
    stopped.slice(0, stopped.indexOf("return false;")),
    /land\(/,
  );
  // A message left by an earlier refusal goes with the next try.
  assert.ok(
    decide.indexOf("setDecisionError(null)") > 0 &&
      decide.indexOf("setDecisionError(null)") <
        decide.indexOf("await decideInChunks("),
    "decideCase() does not clear the earlier refusal before trying",
  );
});

/**
 * Deciding a report somebody else had decided took its card away and said so
 * in the alert at the top of the console: on a phone 337 to 865px above the
 * screen, where the moderator had scrolled to the card. The undo and the bulk
 * decision, pressed at the foot of the window, said their refusals up there
 * too.
 */
test("a refused decision is said at the foot of the window, in view wherever the queue is", async () => {
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  // The decisions, the undo and the bulk decision say their refusals in
  // their own alert; there is no top alert in the queue at all.
  assert.doesNotMatch(hook, /setError\(/);
  assert.ok((hook.match(/setDecisionError\(/g) ?? []).length >= 6);
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  // Drawn in the stack fixed to the foot of the window, with the undo and
  // the bulk bar below a desktop, as an alert that can be put away.
  const foot = queue.slice(queue.indexOf("{(decisions.decisionError ||"));
  assert.match(
    foot,
    /^\{\(decisions\.decisionError \|\|\s+decisions\.undo \|\|\s+\(!wide && picked\.length > 0\)\) && \(\s*<div className="pointer-events-none fixed /,
  );
  // On a desktop it sits over the list, clear of the case's own buttons.
  assert.match(foot, /lg:left-\[calc\(var\(--sidebar-width\)\+2rem\)\]/);
  const alert = foot.slice(0, foot.indexOf("{decisions.undo && ("));
  assert.match(
    alert,
    /\{decisions\.decisionError && \(\s*<div className="pointer-events-auto [^"]*bg-overlay[^"]*">[\s\S]*?<p className="[^"]*" role="alert">\s*\{decisions\.decisionError\}\s*<\/p>/,
  );
  assert.match(
    alert,
    /onClick=\{\(\) => decisions\.setDecisionError\(null\)\}/,
  );
  assert.match(alert, /<Tooltip label=\{t\.close\}>/);
  // The top alert stays for the account search, which is drawn under it.
  const accounts = await read(`${COMPONENTS}/account-panel.tsx`);
  assert.match(
    accounts,
    /\{error && \(\s*<p\s+className="[^"]*"\s+role="alert"/,
  );
});

test("a write that met another on the same rows says to try again", async () => {
  const request = await read(`${COMPONENTS}/moderation-request.ts`);
  for (const said of [
    "Outra ação estava mexendo nos mesmos dados, e nada foi gravado. Tente de novo.",
    "Another action was changing the same data, and nothing was saved. Try again.",
    "Otra acción estaba modificando los mismos datos y no se guardó nada. Inténtalo de nuevo.",
  ])
    assert.ok(request.includes(said), said);
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  // On the case a single decision was about, which stays.
  assert.match(hook, /: error === "busy"\s*\? busyMessage\(lang\)/);
  const decide = hook.slice(
    hook.indexOf("async function decideCase("),
    hook.indexOf("async function undoDecision("),
  );
  assert.match(decide, /failedMessage\(answer\.error\)/);
  // An undo that met another write is offered again, with the alert saying
  // so; nothing changed, so nothing is read again.
  const undo = hook.slice(
    hook.indexOf("async function undoDecision("),
    hook.indexOf("async function decideSelected("),
  );
  const busyUndo = undo.slice(
    undo.indexOf('if (answer.error === "busy") {'),
    undo.indexOf("return;", undo.indexOf('if (answer.error === "busy") {')),
  );
  assert.match(
    busyUndo,
    /setUndo\(\{ key, status, reports, n: Date\.now\(\) \}\)/,
  );
  assert.match(busyUndo, /setDecisionError\(/);
  assert.doesNotMatch(busyUndo, /refreshQueue/);
  // A bulk decision says the cases are still selected to try again.
  const bulk = hook.slice(hook.indexOf("async function decideSelected("));
  assert.match(bulk, /answer\.error === "busy"\s*\? tri\(/);
  assert.match(bulk, /continuam selecionados para tentar de novo/);
  assert.match(bulk, /still selected to try again/);
  assert.match(bulk, /siguen seleccionados para intentarlo de nuevo/);
  // And the two dialogs that write say it too, not "refused".
  const dialogs = await read(`${COMPONENTS}/moderation-dialogs.tsx`);
  assert.equal(
    (dialogs.match(/answer\.error === "busy"\s*\? busyMessage\(lang\)/g) ?? [])
      .length,
    2,
  );
});

test("the decisions drawn by hand wait for every refresh asked after a write", async () => {
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  // Two decisions inside one refresh brought the second card back as open:
  // the first read could be taken before the second decision committed. Then
  // a decided case came back as open because the refresh's transition ended
  // before the refreshed page landed. Each decision is held by time now: the
  // server says when it committed, every read when it started, and the
  // decision is let go only by a read that started after it.
  assert.match(hook, /const \[refreshing, startRefresh\] = useTransition\(\)/);
  assert.match(hook, /const held = heldDecisions\(decisions, readAt\)/);
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  assert.match(queue, /readAt: data\.readAt \?\? null/);
  const reader = await read("src/features/moderation/server/console-read.ts");
  assert.match(
    reader,
    /const readAt = new Date\(\)\.toISOString\(\);\s+const read = await ownedDatabase\(/,
  );
  const route = await read("src/app/api/moderation/route.ts");
  assert.match(
    route,
    /await runModerationAction\(user, parsed\.data\);[\s\S]{0,240}at: new Date\(\)\.toISOString\(\)/,
  );
  // Every decision lands with the time its write committed.
  for (const call of hook.matchAll(/\bland\(([^)]*)\);/g))
    assert.match(call[1], /answer\.at$/, `land(${call[1]})`);
  assert.match(hook, /if \(held !== decisions\) setDecisions\(held\)/);
  assert.match(hook, /startRefresh\(\(\) => router\.refresh\(\)\)/);
  // No refresh outside a transition the console watches: the write paths go
  // through refreshQueue(), and "Atualizar a fila" through its navigation.
  for (const file of [
    "use-case-decisions.ts",
    "moderation-console.tsx",
    "queue-view.tsx",
  ]) {
    const source = await read(`${COMPONENTS}/${file}`);
    for (const match of source.matchAll(/router\.refresh\(\)/g)) {
      const before = source.slice(Math.max(0, match.index - 80), match.index);
      assert.match(
        before,
        /(startRefresh|startNavigation)\(\(\) =>( \{)?\s*$/,
        `a bare router.refresh() in ${file} at ${match.index}`,
      );
    }
  }
  // And no decision is tied to the read it was made against any more.
  const filters = await read("src/features/moderation/queue-filters.ts");
  assert.doesNotMatch(filters, /basis:/);
});

test("arrow keys in the queue's tabs move focus with the selection", async () => {
  const toolbar = await read(`${COMPONENTS}/queue-toolbar.tsx`);
  const handler = toolbar.slice(
    toolbar.indexOf('role="tablist"'),
    toolbar.indexOf("count !== null && count > 0"),
  );
  assert.match(handler, /selectTab\(tabs\[target\]\.id\)/);
  assert.match(
    handler,
    /querySelectorAll<HTMLElement>\('\[role="tab"\]'\)\s*\[target\]\?\.focus\(\)/,
  );
});

test("the shortcuts button is there on every pointer", async () => {
  const console = await read(`${COMPONENTS}/moderation-console.tsx`);
  // It showed only on a fine pointer, which a tablet with a keyboard is not
  // (R7 of the console's redesign); "?" opens the same panel.
  const button = console.slice(
    console.indexOf('"Atalhos do teclado (?)"'),
    console.indexOf("<Keyboard size"),
  );
  assert.match(button, /aria-label=\{tri\(\s*lang,\s*"Atalhos do teclado"/);
  assert.doesNotMatch(button, /pointer-fine|hidden/);
});

test("the console says when its keys work, for the specs that press them", async () => {
  const console = await read(`${COMPONENTS}/moderation-console.tsx`);
  assert.match(
    console,
    /mainRef\.current\?\.setAttribute\("data-hydrated", "true"\)/,
  );
  const spec = await read("tests/e2e/moderation.spec.ts");
  const keys = spec.slice(spec.indexOf('"the keyboard works the queue"'));
  assert.ok(
    keys.indexOf('data-hydrated="true"') < keys.indexOf('keyboard.press("?")'),
    "the spec presses keys before the console is hydrated",
  );
});

test("each view reads only what it draws", async () => {
  const reader = await read("src/features/moderation/server/console-read.ts");
  assert.match(reader, /queue:\s*view === "reports"\s*\? await queueData\(/);
  assert.match(
    reader,
    /accounts: view === "accounts" \? await accountsData\(db, state\) : null/,
  );
  assert.match(
    reader,
    /audit: view === "audit" \? await auditData\(db, state\) : null/,
  );
  // The case open beside the queue is read in a transaction of its own: an
  // unknown key is the function refusing, which would spoil the queue's.
  const after = reader.slice(reader.indexOf("if (!read) return null;"));
  assert.match(after, /readCaseDetail\(owner, selectedKey\)/);
  // Opening a case puts it in the address through the router, which reads
  // the page with that case in it. The route still answers one case alone.
  const route = await read("src/app/api/moderation/route.ts");
  assert.match(route, /readCaseDetail\(user, key\)/);
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  assert.match(queue, /onChoose\(key, how\)/);
  const shell = await read(`${COMPONENTS}/moderation-console.tsx`);
  assert.match(
    shell,
    /router\.replace\(\s*onItsWay\(addressNow\.current\(\{ caseKey: key, report: null \}\)\)/,
  );
});

/**
 * A case picked while the address still named the one before: every other
 * address (a tab, a filter, a page) was built from the committed address,
 * named the case before, and its navigation replaced the pick's. The pick
 * stayed drawn, waiting for a read nothing would make. And a held j read the
 * whole console once per key repeat.
 */
test("a picked case rides on every address, and keyboard steps write it once", async () => {
  const shell = await read(`${COMPONENTS}/moderation-console.tsx`);
  assert.match(shell, /const base = addressBase\(live, settled\);/);
  assert.match(
    shell,
    /queueSearch\(\{ \.\.\.base, view, q: searched, \.\.\.next \}\)/,
  );
  assert.match(
    shell,
    /chosenAfterRead\(chosen, addressKey, \{\s+read: queueRead,\s+moved: addressMoved,\s+address,\s+\}\)/,
  );
  assert.match(shell, /trailingCall<string \| null>\(KEY_STEP_MS,/);
  assert.match(
    shell,
    /if \(how === "step"\) caseWriter\.current\?\.schedule\(key\);\s+else caseWriter\.current\?\.now\(key\);/,
  );
  // Moving anywhere else (a tab, a filter, "Ver em Contas") carries a step
  // still waiting, which is then not written again after it.
  const pushed = shell.indexOf("router.push(onItsWay(addressFor(next))");
  assert.ok(pushed > 0, "navigate pushes the address it notes as on its way");
  const navigate = shell.slice(shell.indexOf("function navigate("), pushed);
  assert.match(
    navigate,
    /caseWriter\.current\?\.waiting\(\)[\s\S]*caseWriter\.current\.cancel\(\)/,
  );
  assert.equal(shell.match(/router\.push\(/g)?.length, 1);
  // Every address the console hands the router is noted as on its way, so a
  // pick knows which reads were asked for before it (`ChosenCase.behind`).
  const calls = [...shell.matchAll(/router\.(push|replace)\(\s*([^,]+)/g)];
  // The pick, the tab or filter, the report's case, the account search and
  // the Arcade view's address.
  assert.ok(calls.length >= 5, "the console's navigations were not found");
  for (const call of calls)
    assert.match(call[2], /^onItsWay\(/, `${call[0]} is not noted`);
  assert.match(shell, /\{ key, sent: true, behind \}/);
  // j and k on a wide console are steps; a click is not.
  const queue = await read(`${COMPONENTS}/queue-view.tsx`);
  assert.match(queue, /openCase\(key, "row", "step"\)/);
  assert.doesNotMatch(queue, /router\.replace\(/);
});

/**
 * Back and Forward: a pick sent over an address (`ChosenCase.behind`) held
 * on when the history brought that very address back, and `sending` was
 * trimmed only when the console's own addresses landed, so a navigation the
 * router dropped stayed noted as on its way and was counted in every pick
 * after it.
 */
test("Back and Forward make the address the truth again", async () => {
  const shell = await read(`${COMPONENTS}/moderation-console.tsx`);
  const listen = shell.indexOf(
    'window.addEventListener("popstate", restored);',
  );
  assert.ok(listen > 0, "the console does not listen for Back and Forward");
  const handler = shell.slice(shell.indexOf("function restored("), listen);
  // The pick, a step still waiting and the addresses on their way all go.
  assert.match(handler, /sending\.current = \[\];/);
  assert.match(handler, /caseWriter\.current\?\.cancel\(\);/);
  assert.match(handler, /setChosen\(null\);/);
  assert.match(
    shell.slice(listen),
    /^window\.addEventListener\("popstate", restored\);\s*return \(\) => window\.removeEventListener\("popstate", restored\);\s*\}, \[\]\);/,
  );
  // Only for the entries the router restores: it skips one without its
  // state (a fragment link's), which changes nothing on screen, and so
  // does the console.
  assert.match(handler, /if \(!event\.state\) return;/);
  const router = await read(
    "node_modules/next/dist/client/components/app-router.js",
  );
  const onPopState = router.slice(router.indexOf("const onPopState ="));
  assert.ok(
    /if \(!event\.state\) \{[\s\S]*?return;/.test(onPopState) &&
      onPopState.indexOf("if (!event.state)") <
        onPopState.indexOf("dispatchTraverseAction"),
    "Next's router no longer skips a history entry without its state",
  );
});

/**
 * A decision the server gave no time for was timed by the browser's clock,
 * which may be minutes off the server's: held by the read instead.
 */
test("no decision is timed by the browser's clock", async () => {
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  const request = await read(`${COMPONENTS}/moderation-request.ts`);
  // Where a decision's time comes from: the answer, as the route sent it.
  assert.doesNotMatch(request, /new Date\(|Date\.now\(/);
  const land = hook.slice(
    hook.indexOf("function land("),
    hook.indexOf("\n  }\n", hook.indexOf("function land(")),
  );
  assert.ok(land.length > 0, "land() not found");
  assert.doesNotMatch(land, /new Date\(|Date\.now\(/);
  assert.match(land, /readBefore: currentReadAt\.current/);
  // Every caller passes the answer's own time.
  for (const call of hook.match(/\bland\([^)]*\)/g) ?? [])
    if (!call.startsWith("land(\n")) assert.match(call, /answer\.at\)$/, call);
});

/**
 * Closing or advancing a case rewrote the address with
 * `history.replaceState`. In this Next that is a restore: the router renders
 * the page it last had for the address from its back/forward cache, and
 * discards a refresh on its way. A case decided from an open case came back
 * as open until a reload.
 */
test("the console changes the address only through the router", async () => {
  const sources = [
    ...(await files(path.join(ROOT, "src/features/moderation"))),
    ...(await files(path.join(ROOT, APP, "moderation"))),
  ].filter((file) => /\.tsx?$/.test(file));
  for (const file of sources)
    assert.doesNotMatch(
      (await readFile(file, "utf8")).replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""),
      /history\.(replaceState|pushState)\(/,
      path.relative(ROOT, file),
    );
  // A row's link is not prefetched: every row is the same page with another
  // case in its address.
  const row = await read(`${COMPONENTS}/case-row.tsx`);
  assert.match(row, /prefetch=\{false\}/);
});

test("the moderation spec tears its accounts down one at a time", async () => {
  const spec = await read("tests/e2e/moderation.spec.ts");
  const teardown = spec.slice(
    spec.indexOf("test.afterAll("),
    spec.indexOf("async function promote"),
  );
  // In parallel, deleting a moderator and the account they acted on lock the
  // same audit rows and deadlock.
  assert.doesNotMatch(teardown, /Promise\.all/);
  assert.match(teardown, /for \(const account of order\) await destroyAccount/);
  // The class the bell's count had before it became the shared badge.
  assert.doesNotMatch(spec, /notification-badge/);
});

test("a permanent suspension is not described as lasting a while", async () => {
  const page = await read(`${APP}/suspended/page.tsx`);
  const visibility = page.slice(
    page.indexOf("icon: EyeOff"),
    page.indexOf("icon: MessageSquareOff"),
  );
  const [permanentCase, temporaryCase] = visibility.split(/\n\s*: tri\(/);
  assert.match(visibility, /text: permanent\s*\?/);
  assert.doesNotMatch(
    permanentCase,
    /enquanto durar|while the suspension lasts|mientras dure/,
  );
  assert.match(temporaryCase, /enquanto durar a suspensão/);
});

test("the safety page's anchors land clear of the sticky header", async () => {
  const page = await read("src/features/about/components/safety-page.tsx");
  // /safety#safety-guidelines put the heading flush against the top.
  assert.match(
    page,
    /<main className=\{cn\(pageColumnClass, "\[&_\[id\]\]:scroll-mt-24"\)\}>/,
  );
});

test("what the browser run found stays fixed", async () => {
  const hook = await read(`${COMPONENTS}/use-case-decisions.ts`);
  // A case with nothing left to decide said nothing when pressed.
  const decide = hook.slice(
    hook.indexOf("async function decideCase("),
    hook.indexOf("async function undoDecision("),
  );
  const nothing = decide.slice(
    decide.indexOf("if (!targets.length) {"),
    decide.indexOf("return false;", decide.indexOf("if (!targets.length) {")),
  );
  assert.match(
    nothing,
    /caseError\(item\.case_key, nothingToDecide\(next, item\)\)/,
  );
  assert.match(nothing, /refreshQueue\(\)/);
  // A read that lands after the reader switched to Contas no longer empties
  // what they started typing: only a read for a search replaces anything.
  const accounts = await read(`${COMPONENTS}/account-panel.tsx`);
  assert.match(accounts, /if \(data && addressTerm\.length >= 2\) \{/);
  assert.match(
    accounts,
    /if \(fromElsewhere \|\| term\.trim\(\) === searchedTerm\) setTerm\(addressTerm\)/,
  );
  // The case is laid out by its own width: beside the list at 1024px the
  // decision row ran past the pane when it followed the window's.
  const detail = await read(`${COMPONENTS}/case-detail.tsx`);
  assert.match(detail, /@container\/case/);
  assert.match(
    detail,
    /grid-cols-2 gap-2 @xl\/case:flex @xl\/case:items-center/,
  );
  assert.doesNotMatch(detail, /\bsm:flex sm:items-center\b|\b2xl:grid-cols/);
  // The header's counts are of the same reports, with the open ones apart.
  assert.match(detail, /item\.open_count < item\.report_count/);
});

test("a comment's case is titled by words the server read", async () => {
  // The reading (`commentFirstLine`, the comment dialect's Markdown) runs in
  // the console's read; the title only quotes the words, so the console's
  // bundle does not carry the reading.
  const reader = await read("src/features/moderation/server/console-read.ts");
  assert.match(
    reader,
    /\{ \.\.\.target, excerpt_words: commentFirstLine\(target\.excerpt\) \}/,
  );
  const cases = await read("src/features/moderation/cases.ts");
  assert.match(cases, /const words = firstLine\(target\.excerpt_words\);/);
  assert.doesNotMatch(cases, /comment-text|commentPlainText|plain-text/);
});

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
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("the console's skeleton draws its switcher and flat status tabs", async () => {
  const loading = await read(`${APP}/moderation/loading.tsx`);
  // The three sections, then the six tabs of the status row (four statuses,
  // "Minhas" and "Todas"), as the shared tab boxes.
  assert.match(
    loading,
    /<TabBarSkeleton count=\{3\} className="mt-5 mb-4\.5 sm:mt-7"/,
  );
  assert.match(loading, /<TabBarSkeleton count=\{6\} wrap className="mb-3\.5"/);
  // It reads the view from the address, like the page.
  assert.match(loading, /parseQueueState\(useSearchParams\(\)\)\.view/);
  // No side rail: the console shows one section at a time.
  assert.doesNotMatch(loading, /rail/);
  assert.match(loading, /aria-busy="true"/);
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
});

test("taking a report is a request the route accepts, against a status", async () => {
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
  const states = await read("src/features/moderation/moderation.ts");
  assert.match(states, /"OPEN",\s*"REVIEWING",\s*"RESOLVED",\s*"DISMISSED"/);
});

test("a report card keeps its state colour on the left when hovered", async () => {
  const card = await read("src/features/moderation/components/report-card.tsx");
  // The left border is the report's state; a hover colour on every side
  // replaced it with grey under the pointer.
  assert.match(card, /border-l-3/);
  assert.match(card, /hover:border-y-line-strong hover:border-r-line-strong/);
  const article = card.slice(
    card.indexOf("<article"),
    card.indexOf("data-report-id"),
  );
  assert.doesNotMatch(article, /hover:border-(line|edge|control)/);
});

test("a card offers no decision the database would refuse", async () => {
  const card = await read("src/features/moderation/components/report-card.tsx");
  // The note, the removal row and the decision row are all behind the rule;
  // without it the card says who decides instead.
  const start = card.indexOf("{decidable ? (");
  const instead = card.indexOf("Esta denúncia é sobre você.", start);
  assert.ok(start > 0 && instead > start, "the footer is behind `decidable`");
  const offered = card.slice(start, instead);
  const footer = card.slice(start);
  for (const control of [
    'data-triage="note"',
    'data-triage="take"',
    'data-triage="resolve"',
    'data-triage="dismiss"',
    "onRemove(",
  ])
    assert.ok(offered.includes(control), control);
  assert.match(footer, /Outra pessoa da equipe decide\./);
  assert.match(footer, /Quem decide é um admin\./);
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  // The same rule picks what a bulk decision may select.
  assert.match(console, /mayDecideReport\(report, role, viewerId, actorRole\)/);
  assert.match(
    console,
    /decidable=\{decidable\}\s*selectable=\{open && decidable\}/,
  );
  assert.match(
    console,
    /\(report\.status === "OPEN" \|\| report\.status === "REVIEWING"\) &&\s*mayDecide\(report\)/,
  );
});

test("a refused decision is said once, by the alert where it is drawn", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  // Whatever goes to a card's alert, the top alert or the one at the foot of
  // the window does not also go to the polite status region: every refusal
  // used to be read out twice.
  const shown = new Set<string>();
  for (const match of console.matchAll(
    /(?:cardError\([^,]+, |setError\(|setDecisionError\()(\w+)\)/g,
  ))
    shown.add(match[1]);
  shown.delete("null");
  assert.ok(shown.size > 0, "no alert found to check");
  for (const name of shown)
    assert.doesNotMatch(
      console,
      new RegExp(`announce\\(${name}\\)`),
      `${name} is drawn as an alert and announced as well`,
    );
});

test("a decision refused because the report moved on is said where it outlives the refresh", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  const decide = console.slice(
    console.indexOf("async function decide("),
    console.indexOf("async function undoDecision("),
  );
  assert.ok(decide.length > 0, "decide() not found");
  // The refresh after a conflict or a report that is gone takes the card
  // away (or redraws it decided, without the footer its alert sat in), so a
  // message on the card lasted one round trip and a screen reader lost it.
  const moved = decide.slice(
    decide.indexOf(
      'answer.error === "conflict" || answer.error === "not_found"',
    ),
  );
  const branch = moved.slice(0, moved.indexOf("return;"));
  assert.match(branch, /conflictMessage\(answer\.current\)/);
  assert.match(branch, /goneMessage\(\)/);
  assert.match(branch, /setDecisionError\(refusal\)/);
  assert.match(branch, /refreshQueue\(\)/);
  assert.doesNotMatch(branch, /cardError\(/);
  // Focus stays on the card if the refresh keeps it, or goes to its neighbour.
  assert.match(
    branch,
    /focusNext\.current = \[report\.id, \.\.\.neighbour\(report\.id\)\]/,
  );
  // A dropped connection or any other refusal keeps its card, and says it
  // there; neither message is one of the two that moved.
  const rest = moved.slice(moved.indexOf("return;"));
  assert.match(rest, /cardError\(report\.id, message\)/);
  assert.doesNotMatch(
    rest.slice(0, rest.indexOf("cardError(report.id, message)")),
    /conflictMessage|goneMessage/,
  );
  // A message left by an earlier refusal goes with the next try.
  assert.ok(
    decide.indexOf("setDecisionError(null)") > 0 &&
      decide.indexOf("setDecisionError(null)") <
        decide.indexOf("await moderate("),
    "decide() does not clear the earlier refusal before trying",
  );
});

/**
 * Deciding a report somebody else had decided took its card away and said so
 * in the alert at the top of the console: on a phone 337 to 865px above the
 * screen, where the moderator had scrolled to the card. They saw the card go
 * with no word. The undo and the bulk decision, pressed at the foot of the
 * window, said their refusals up there too.
 */
test("a refused decision is said at the foot of the window, in view wherever the queue is", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  // The decisions, the undo and the bulk decision say their refusals in
  // their own alert; only the search uses the top one.
  const writes = console.slice(
    console.indexOf("async function decide("),
    console.indexOf("async function runSearch("),
  );
  assert.doesNotMatch(writes, /setError\(/);
  assert.ok((writes.match(/setDecisionError\(/g) ?? []).length >= 6);
  // Drawn in the stack fixed to the foot of the window, with the undo and
  // the bulk bar, as an alert that can be put away.
  const foot = console.slice(
    console.indexOf("{(decisionError || undo || selected.length > 0) && ("),
  );
  assert.match(
    foot,
    /^\{\(decisionError \|\| undo \|\| selected\.length > 0\) && \(\s*<div className="pointer-events-none fixed /,
  );
  const alert = foot.slice(0, foot.indexOf("{undo && ("));
  assert.match(
    alert,
    /\{decisionError && \(\s*<div className="pointer-events-auto [^"]*bg-overlay[^"]*">[\s\S]*?<p className="[^"]*" role="alert">\s*\{decisionError\}\s*<\/p>/,
  );
  assert.match(alert, /onClick=\{\(\) => setDecisionError\(null\)\}/);
  assert.match(alert, /<Tooltip label=\{t\.close\}>/);
  // The top alert stays for the search, which is drawn under it.
  assert.match(
    console,
    /\{error && \(\s*<p\s+className="[^"]*"\s+role="alert"/,
  );
});

test("a write that met another on the same rows says to try again", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  const request = await read(
    "src/features/moderation/components/moderation-request.ts",
  );
  for (const said of [
    "Outra ação estava mexendo nos mesmos dados, e nada foi gravado. Tente de novo.",
    "Another action was changing the same data, and nothing was saved. Try again.",
    "Otra acción estaba modificando los mismos datos y no se guardó nada. Inténtalo de nuevo.",
  ])
    assert.ok(request.includes(said), said);
  // On the card a single decision was about, which stays.
  const decide = console.slice(
    console.indexOf("async function decide("),
    console.indexOf("async function undoDecision("),
  );
  assert.match(decide, /: answer\.error === "busy"\s*\? busyMessage\(lang\)/);
  // An undo that met another write is offered again, with the alert saying
  // so; nothing changed, so nothing is read again.
  const undo = console.slice(
    console.indexOf("async function undoDecision("),
    console.indexOf("async function decideSelected("),
  );
  const busyUndo = undo.slice(
    undo.indexOf('if (answer.error === "busy") {'),
    undo.indexOf("return;", undo.indexOf('if (answer.error === "busy") {')),
  );
  assert.match(busyUndo, /setUndo\(\{ reportId, status, n: Date\.now\(\) \}\)/);
  assert.match(busyUndo, /setDecisionError\(/);
  assert.doesNotMatch(busyUndo, /refreshQueue/);
  // A bulk decision says the rest are still selected to try again.
  const bulk = console.slice(
    console.indexOf("async function decideSelected("),
    console.indexOf("async function runSearch("),
  );
  assert.match(bulk, /answer\.error === "busy"\s*\? tri\(/);
  assert.match(bulk, /continuam selecionadas para tentar de novo/);
  assert.match(bulk, /still selected to try again/);
  assert.match(bulk, /siguen seleccionadas para intentarlo de nuevo/);
  // And the two dialogs that write say it too, not "refused".
  const dialogs = await read(
    "src/features/moderation/components/moderation-dialogs.tsx",
  );
  assert.equal(
    (dialogs.match(/answer\.error === "busy"\s*\? busyMessage\(lang\)/g) ?? [])
      .length,
    2,
  );
});

test("the decisions drawn by hand wait for every refresh asked after a write", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  // Two decisions inside one refresh brought the second card back as open:
  // the first read could be taken before the second decision committed. The
  // refreshes run in a transition, and the decisions are let go only once
  // none of them is on its way.
  assert.match(
    console,
    /const \[refreshing, startRefresh\] = useTransition\(\)/,
  );
  assert.match(console, /const held = heldDecisions\(decisions, refreshing\)/);
  assert.match(console, /if \(held !== decisions\) setDecisions\(held\)/);
  assert.match(console, /startRefresh\(\(\) => router\.refresh\(\)\)/);
  // No refresh outside a transition the console watches: the write paths go
  // through refreshQueue(), and "Atualizar a fila" through its navigation.
  for (const match of console.matchAll(/router\.refresh\(\)/g)) {
    const before = console.slice(Math.max(0, match.index - 80), match.index);
    assert.match(
      before,
      /(startRefresh|startNavigation)\(\(\) =>( \{)?\s*$/,
      `a bare router.refresh() at ${match.index}`,
    );
  }
  // And no decision is tied to the read it was made against any more.
  const filters = await read("src/features/moderation/queue-filters.ts");
  assert.doesNotMatch(filters, /basis:/);
});

test("arrow keys in the status tabs move focus with the selection", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  const handler = console.slice(
    console.indexOf('role="tablist"'),
    console.indexOf("tabCount(id) > 0"),
  );
  assert.match(handler, /selectTab\(tabs\[target\]\.id\)/);
  assert.match(
    handler,
    /querySelectorAll<HTMLElement>\('\[role="tab"\]'\)\s*\[target\]\?\.focus\(\)/,
  );
});

test("the shortcuts button stays off touch-only phones", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  // A phone with no keyboard has nothing to press; it showed there.
  assert.match(
    console,
    /"ml-auto hidden px-3 sm:pointer-fine:\[@media\(hover:hover\)\]:inline-flex"/,
  );
});

test("the console says when its keys work, for the specs that press them", async () => {
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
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

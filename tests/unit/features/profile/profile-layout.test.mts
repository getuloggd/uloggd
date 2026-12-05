import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCKS,
  BLOCK_TYPES,
  createBlock,
  type FlowSection,
  type LayoutSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  LAYOUT_LIMITS,
  resolveSectionGrid,
  sectionStacksOn,
} from "@/features/profile/layout/profile-layout.ts";
import {
  readStoredLayout,
  validateLayout,
} from "@/features/profile/layout/layout-validation.ts";
import {
  addBlock,
  addSection,
  cannotAdd,
  duplicateBlock,
  findBlock,
  moveBlock,
  removeBlock,
  removeSection,
  resizeColumns,
  setBlockHidden,
  setBlockVisibility,
  setSectionSpans,
  stepBlock,
  stepSection,
  updateBlockConfig,
  type Outcome,
} from "@/features/profile/layout/layout-operations.ts";

/**
 * The layout document and every edit to it.
 *
 * The server trusts only `validateLayout`, the public page only
 * `readStoredLayout`, and the editor only the operations, so these are the
 * three places a broken profile could come from: a document the server let
 * through, a stored one the page could not read, or an edit that produced
 * something neither would accept.
 */

function ok(outcome: Outcome): ProfileLayout {
  if (!outcome.ok)
    assert.fail(`refused: ${outcome.reason} ${outcome.detail ?? ""}`);
  assert.equal(validateLayout(outcome.layout).ok, true, "result must validate");
  return outcome.layout;
}

function refused(outcome: Outcome, reason: string) {
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.reason, reason);
}

/** A default layout as untyped JSON, for documents a client could send. */
const loose = () => JSON.parse(JSON.stringify(defaultLayout()));

/** The columns of a section that has them; these layouts are flow sections. */
function columnsOf(section: LayoutSection): FlowSection["columns"] {
  if (section.kind !== "flow") throw new Error(`${section.id} is a canvas`);
  return section.columns;
}

const order = (layout: ProfileLayout) =>
  layout.sections.flatMap((section) =>
    columnsOf(section).flatMap((column) =>
      column.blocks.map((block) => block.id),
    ),
  );

test("the default layout is valid and reproduces the classic profile", () => {
  const layout = defaultLayout();
  assert.equal(validateLayout(layout).ok, true);
  assert.deepEqual(order(layout), [
    "identity",
    "shortcuts",
    "showcase",
    "recentgames",
    "badges",
    "activity",
    "recentlists",
    "comments",
  ]);
  // Fresh each call: the editor mutates nothing, but a shared object would
  // turn one profile's edit into everybody's default.
  assert.notEqual(defaultLayout(), defaultLayout());
});

test("every registered type has valid defaults and a name in three languages", () => {
  for (const type of BLOCK_TYPES) {
    const definition = BLOCKS[type];
    assert.equal(definition.type, type);
    assert.equal(definition.name.length, 3);
    assert.ok(definition.max >= 1);
    const layout = defaultLayout();
    if (type !== "identity" && definition.max > 1) {
      columnsOf(layout.sections[1])[0].blocks.push(
        createBlock(type, `extra${type}`.slice(0, 16)),
      );
      assert.equal(validateLayout(layout).ok, true, type);
    }
  }
});

test("unknown block types and unexpected keys are refused", () => {
  const layout = loose();
  layout.sections[1].columns[0].blocks.push({
    id: "scriptblock",
    type: "script",
    visibility: { mobile: true, tablet: true, desktop: true },
    style: BLOCKS.text.style,
    config: { src: "https://evil.example/x.js" },
  });
  assert.equal(validateLayout(layout).ok, false);

  const extra = loose();
  extra.sections[0].columns[0].blocks[0].config.onclick = "alert(1)";
  assert.equal(validateLayout(extra).ok, false);

  const html = loose();
  html.sections[0].html = "<script>";
  assert.equal(validateLayout(html).ok, false);
});

test("malformed documents are refused with reasons", () => {
  for (const input of [
    null,
    [],
    "x",
    1,
    {},
    { schema: 1 },
    { schema: 2 },
    { schema: 3, page: {}, sections: [] },
  ]) {
    const result = validateLayout(input);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.length > 0);
  }
  const badSpans = defaultLayout();
  columnsOf(badSpans.sections[0])[0].span = 8;
  const result = validateLayout(badSpans);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.issues[0].code, "spans");
});

test("configs are validated per type", () => {
  const layout = defaultLayout();
  ok(updateBlockConfig(layout, "recentgames", { count: 24, source: "liked" }));
  refused(updateBlockConfig(layout, "recentgames", { count: 99 }), "invalid");
  refused(
    updateBlockConfig(layout, "recentgames", { source: "everything" }),
    "invalid",
  );
  refused(
    updateBlockConfig(layout, "recentgames", { slugs: ["Bad Slug!"] }),
    "invalid",
  );
  refused(
    updateBlockConfig(layout, "recentgames", { slugs: ["a", "a"] }),
    "invalid",
  );
  refused(updateBlockConfig(layout, "recentgames", { extra: true }), "invalid");
  refused(updateBlockConfig(layout, "shortcuts", { items: [] }), "invalid");
  const text = ok(addBlock(layout, "text"));
  const id = order(text).at(-1)!;
  refused(
    updateBlockConfig(text, id, {
      body: "x".repeat(LAYOUT_LIMITS.textBody + 1),
    }),
    "invalid",
  );
});

test("control characters are refused before they reach the database", () => {
  const layout = defaultLayout();
  // NUL cannot be stored in jsonb: accepted here it became a 500 and an
  // autosave that retried forever.
  refused(
    updateBlockConfig(layout, "recentgames", { title: "a\u0000b" }),
    "invalid",
  );
  refused(
    updateBlockConfig(layout, "recentgames", { title: "two\nlines" }),
    "invalid",
  );
  refused(
    updateBlockConfig(layout, "recentgames", { title: "bell\u0007" }),
    "invalid",
  );
  ok(
    updateBlockConfig(layout, "recentgames", { title: "Zerados em 2026 é 🎮" }),
  );
  const added = addBlock(layout, "text");
  const text = ok(added);
  const id = added.ok ? added.focus! : "";
  ok(updateBlockConfig(text, id, { body: "# Oi\n\n\tlista\r\n- item" }));
  refused(updateBlockConfig(text, id, { body: "x\u0000" }), "invalid");
  refused(updateBlockConfig(text, id, { body: "x\u001b[31m" }), "invalid");
  const heading = ok(addBlock(layout, "heading"));
  const headingId = [...columnsOf(heading.sections.at(-1)!).at(-1)!.blocks].at(
    -1,
  )!.id;
  refused(
    updateBlockConfig(heading, headingId, { text: "x\u0085" }),
    "invalid",
  );
});

test("the identity block is required, single and always visible", () => {
  const layout = defaultLayout();
  refused(removeBlock(layout, "identity"), "required");
  refused(duplicateBlock(layout, "identity"), "max_of_type");
  refused(addBlock(layout, "identity"), "max_of_type");
  refused(setBlockVisibility(layout, "identity", "mobile", false), "required");
  refused(setBlockHidden(layout, "identity", true), "required");
  refused(removeSection(layout, "headersection"), "required");

  const missing = defaultLayout();
  columnsOf(missing.sections[0])[0].blocks.shift();
  const result = validateLayout(missing);
  assert.equal(result.ok, false);
  if (!result.ok)
    assert.ok(result.issues.some((issue) => issue.code === "required_missing"));

  const hidden = defaultLayout();
  columnsOf(hidden.sections[0])[0].blocks[0].visibility.mobile = false;
  assert.equal(validateLayout(hidden).ok, false);
});

test("singletons cannot be added twice; multi-instance types stop at their maximum", () => {
  let layout = defaultLayout();
  refused(addBlock(layout, "activity"), "max_of_type");
  refused(duplicateBlock(layout, "comments"), "max_of_type");
  assert.equal(cannotAdd(layout, "games"), null);
  for (let count = 1; count < BLOCKS.games.max; count++)
    layout = ok(addBlock(layout, "games"));
  assert.equal(cannotAdd(layout, "games"), "max_of_type");
  refused(duplicateBlock(layout, "recentgames"), "max_of_type");
});

test("adding, duplicating and removing keep identities stable and unique", () => {
  const layout = defaultLayout();
  const added = addBlock(layout, "heading", {
    columnId: "maincolumn",
    index: 1,
  });
  const withHeading = ok(added);
  assert.ok(added.ok && added.focus);
  const headingId = added.ok ? added.focus! : "";
  assert.equal(order(withHeading)[3], headingId);
  // The input is untouched: the editor keeps it as the undo step.
  assert.equal(order(layout).includes(headingId), false);

  const duplicated = duplicateBlock(withHeading, headingId);
  const twice = ok(duplicated);
  const copyId = duplicated.ok ? duplicated.focus! : "";
  assert.notEqual(copyId, headingId);
  assert.equal(order(twice)[4], copyId);

  const removed = ok(removeBlock(twice, headingId));
  assert.equal(order(removed).includes(headingId), false);
  assert.equal(order(removed).includes(copyId), true);
});

test("moving a block keeps its identity and lands where it was dropped", () => {
  let layout = ok(addSection(defaultLayout(), [4, 8], 1));
  const section = layout.sections[1];
  const [side, main] = columnsOf(section);
  const games = findBlock(layout, "recentgames")!.block;
  layout = ok(
    moveBlock(layout, "recentgames", { columnId: main.id, before: null }),
  );
  layout = ok(
    moveBlock(layout, "shortcuts", { columnId: side.id, before: null }),
  );
  layout = ok(
    moveBlock(layout, "activity", { columnId: main.id, before: "recentgames" }),
  );
  assert.deepEqual(
    columnsOf(layout.sections[1]).map((column) =>
      column.blocks.map((block) => block.id),
    ),
    [["shortcuts"], ["activity", "recentgames"]],
  );
  // Same object identity in the document's terms: same id, same config.
  assert.deepEqual(findBlock(layout, "recentgames")!.block, games);
  refused(
    moveBlock(layout, "recentgames", { columnId: "nowhere", before: null }),
    "not_found",
  );
  refused(
    moveBlock(layout, "recentgames", { columnId: main.id, before: "ghost" }),
    "not_found",
  );
});

test("stepping moves through columns in reading order and stops at the edges", () => {
  let layout = ok(addSection(defaultLayout(), [6, 6], 1));
  const [left, right] = columnsOf(layout.sections[1]);
  layout = ok(stepBlock(layout, "shortcuts", 1));
  assert.deepEqual(
    columnsOf(layout.sections[1])[0].blocks.map((b) => b.id),
    ["shortcuts"],
  );
  layout = ok(stepBlock(layout, "shortcuts", 1));
  assert.equal(findBlock(layout, "shortcuts")!.column.id, right.id);
  layout = ok(stepBlock(layout, "shortcuts", -1));
  assert.equal(findBlock(layout, "shortcuts")!.column.id, left.id);
  layout = ok(stepBlock(layout, "identity", 1));
  assert.deepEqual(
    columnsOf(layout.sections[0])[0].blocks.map((b) => b.id),
    [],
  );
  layout = ok(stepBlock(layout, "identity", -1));
  refused(stepBlock(layout, "identity", -1), "edge");
  refused(stepBlock(layout, "comments", 1), "edge");
});

test("column templates change without losing blocks", () => {
  let layout = ok(setSectionSpans(defaultLayout(), "mainsection", [4, 4, 4]));
  assert.equal(columnsOf(layout.sections[1]).length, 3);
  assert.equal(columnsOf(layout.sections[1])[0].id, "maincolumn");
  const before = order(layout);
  layout = ok(
    moveBlock(layout, "comments", {
      columnId: columnsOf(layout.sections[1])[2].id,
      before: null,
    }),
  );
  layout = ok(setSectionSpans(layout, "mainsection", [12]));
  assert.deepEqual(order(layout).sort(), before.sort());
  assert.equal(columnsOf(layout.sections[1]).length, 1);
  refused(setSectionSpans(layout, "mainsection", [2, 10]), "span");
  refused(setSectionSpans(layout, "mainsection", [6, 5]), "span");
  refused(setSectionSpans(layout, "mainsection", [3, 3, 3, 3]), "span");
});

test("resizing moves twelfths across a divider and respects the minimum", () => {
  let layout = ok(setSectionSpans(defaultLayout(), "mainsection", [6, 6]));
  layout = ok(resizeColumns(layout, "mainsection", 0, -2));
  assert.deepEqual(
    columnsOf(layout.sections[1]).map((c) => c.span),
    [4, 8],
  );
  layout = ok(resizeColumns(layout, "mainsection", 0, -5));
  assert.deepEqual(
    columnsOf(layout.sections[1]).map((c) => c.span),
    [3, 9],
  );
  refused(resizeColumns(layout, "mainsection", 0, -1), "span");
  refused(resizeColumns(layout, "mainsection", 1, 1), "not_found");
  layout = ok(resizeColumns(layout, "mainsection", 0, 100));
  assert.deepEqual(
    columnsOf(layout.sections[1]).map((c) => c.span),
    [9, 3],
  );
});

test("sections reorder and are removable unless they hold the header", () => {
  let layout = ok(addSection(defaultLayout(), [12], 0));
  const id = layout.sections[0].id;
  layout = ok(stepSection(layout, id, 1));
  assert.equal(layout.sections[1].id, id);
  refused(stepSection(layout, layout.sections[2].id, 1), "edge");
  layout = ok(removeSection(layout, id));
  assert.equal(layout.sections.length, 2);
});

test("limits on blocks, columns and sections hold", () => {
  let layout = defaultLayout();
  while (layout.sections.length < LAYOUT_LIMITS.sections)
    layout = ok(addSection(layout));
  refused(addSection(layout), "limit");

  let column = defaultLayout();
  while (
    columnsOf(column.sections[1])[0].blocks.length <
    LAYOUT_LIMITS.blocksPerColumn
  )
    column = ok(addBlock(column, "divider", { columnId: "maincolumn" }));
  refused(addBlock(column, "spacer", { columnId: "maincolumn" }), "limit");
});

test("an oversized document is refused before the database would", () => {
  let layout = defaultLayout();
  for (let index = 0; index < 8; index++) {
    const outcome = addBlock(layout, "text");
    layout = ok(outcome);
    const id = outcome.ok ? outcome.focus! : "";
    const filled = updateBlockConfig(layout, id, {
      body: "é".repeat(LAYOUT_LIMITS.textBody),
    });
    if (!filled.ok) {
      assert.equal(filled.reason, "too_large");
      return;
    }
    layout = filled.layout;
  }
  assert.fail("eight full text blocks should exceed the byte limit");
});

test("responsive resolution: desktop spans, tablet when it fits, phones stack", () => {
  const sidebar = {
    tablet: "columns" as const,
    stackOrder: "natural" as const,
    columns: [{ span: 3 }, { span: 9 }],
  };
  const [side, main] = resolveSectionGrid(sidebar);
  assert.deepEqual(side.desktop, { span: 3, order: 0 });
  assert.deepEqual(side.tablet, { span: 4, order: 0 });
  assert.deepEqual(main.tablet, { span: 8, order: 1 });
  assert.deepEqual(side.mobile, { span: 12, order: 0 });

  // Three columns become thirds on a tablet, the middle one giving way.
  const thirds = resolveSectionGrid({
    tablet: "columns",
    stackOrder: "natural",
    columns: [{ span: 3 }, { span: 6 }, { span: 3 }],
  });
  assert.deepEqual(
    thirds.map((placement) => placement.tablet.span),
    [4, 4, 4],
  );
  // Asked to stack, a tablet stacks whatever the spans.
  const stacked = {
    tablet: "stack" as const,
    stackOrder: "natural" as const,
    columns: [{ span: 6 }, { span: 6 }],
  };
  assert.equal(sectionStacksOn(stacked, "tablet"), true);
  assert.equal(sectionStacksOn(stacked, "desktop"), false);
  assert.equal(sectionStacksOn(stacked, "mobile"), true);

  const reversed = resolveSectionGrid({
    tablet: "stack",
    stackOrder: "reverse",
    columns: [{ span: 8 }, { span: 4 }],
  });
  assert.deepEqual(
    reversed.map((p) => p.mobile.order),
    [1, 0],
  );
  assert.deepEqual(
    reversed.map((p) => p.tablet),
    [
      { span: 12, order: 1 },
      { span: 12, order: 0 },
    ],
  );
  assert.deepEqual(
    reversed.map((p) => p.desktop.order),
    [0, 1],
  );
});

test("a stored document is read leniently: unknown blocks drop, broken structure falls back", () => {
  const stored = loose();
  stored.sections[1].columns[0].blocks.splice(1, 0, {
    id: "fromthefuture",
    type: "hologram",
    visibility: { mobile: true, tablet: true, desktop: true },
    style: BLOCKS.text.style,
    config: {},
  });
  const read = readStoredLayout(stored);
  assert.ok(read);
  assert.deepEqual(order(read!), order(defaultLayout()));

  assert.equal(readStoredLayout(null), null);
  assert.equal(readStoredLayout({ schema: 99, sections: [] }), null);
  const headless = loose();
  headless.sections[0].columns[0].blocks[0].type = "unknown";
  assert.equal(readStoredLayout(headless), null);
});

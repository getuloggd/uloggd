import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ALIGNED_BOX,
  ALIGNED_COLUMN,
  ALIGNED_ROW,
  LayoutBlockFrame,
  blockFrameClass,
} from "@/features/profile/components/layout/layout-grid.tsx";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCKS,
  BLOCK_TYPES,
  blockStyleApplies,
  createBlock,
  drawnBlockStyle,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  BLOCK_STYLE_ADDITIONS,
  blockBorder,
  type BlockStyle,
} from "@/features/profile/layout/profile-layout.ts";
import { BlockStyleForm } from "@/features/profile/studio/block-forms.tsx";

/**
 * Every style option the editor offers does what its label says on every
 * block that offers it (2026-12-06): no border means none even on a panel,
 * an outline keeps its line, the radius left alone is the surface's own,
 * alignment reaches rows and grids through the frame's variables, and a type
 * that cannot be aligned neither offers nor draws it.
 */

const all = { mobile: true, tablet: true, desktop: true };
const plain: BlockStyle = {
  surface: "none",
  padding: "none",
  align: "start",
  height: "auto",
  ...BLOCK_STYLE_ADDITIONS,
};
const tokens = (style: Partial<BlockStyle>) =>
  blockFrameClass({ ...plain, ...style }, all).split(" ");

test("border none draws no border, even on a panel", () => {
  const panel = tokens({ surface: "panel" });
  assert.ok(panel.includes("bg-panel") && panel.includes("rounded-12"));
  assert.ok(!panel.includes("border") && !panel.includes("border-line"));
  const subtle = tokens({ surface: "panel", border: "subtle" });
  assert.ok(subtle.includes("border") && subtle.includes("border-line"));
  const strong = tokens({ surface: "panel", border: "strong" });
  assert.ok(
    strong.includes("border-line-strong") && !strong.includes("border-line"),
  );
  assert.ok(tokens({ border: "subtle" }).includes("border-line"));
});

test("an outline is its line: with no border of its own it keeps the subtle one", () => {
  assert.equal(blockBorder({ surface: "outline", border: "none" }), "subtle");
  assert.equal(blockBorder({ surface: "outline", border: "strong" }), "strong");
  assert.equal(blockBorder({ surface: "panel", border: "none" }), "none");
  const outline = tokens({ surface: "outline" });
  assert.ok(outline.includes("border") && outline.includes("border-line"));
  assert.ok(!outline.includes("bg-panel"));
});

test("a block made framed names its line, so new and default panels look as they did", () => {
  for (const type of BLOCK_TYPES) {
    const style = BLOCKS[type].style;
    if (style.surface === "panel") assert.equal(style.border, "subtle", type);
    else assert.equal(style.border, "none", type);
  }
  const badges = defaultLayout()
    .sections.flatMap((section) => section.columns)
    .flatMap((column) => column.blocks)
    .find((block) => block.type === "badges")!;
  const drawn = blockFrameClass(badges.style, all).split(" ");
  for (const token of ["rounded-12", "border", "border-line", "bg-panel"])
    assert.ok(drawn.includes(token), token);
});

test("the radius left alone is the surface's; any other replaces it and tells the picture", () => {
  assert.ok(tokens({ surface: "panel" }).includes("rounded-12"));
  assert.ok(!tokens({}).some((token) => token.startsWith("rounded")));
  const sharp = tokens({ surface: "panel", radius: "sm" });
  assert.ok(sharp.includes("rounded-6") && !sharp.includes("rounded-12"));
  assert.ok(sharp.includes("[--block-radius:var(--radius-6)]"));
  assert.ok(tokens({ radius: "xl" }).includes("[--block-radius:24px]"));
  assert.ok(!tokens({}).some((token) => token.includes("--block-radius")));
});

test("alignment sets the text and the variables rows, grids and boxes read", () => {
  assert.equal(blockFrameClass(plain, all), "@container/block min-w-0");
  const center = tokens({ align: "center" });
  for (const token of [
    "text-center",
    "[--block-x:safe_center]",
    "[--block-fill:auto-fit]",
    "[--block-track:0px]",
    "[--block-ms:auto]",
  ])
    assert.ok(center.includes(token), token);
  const end = tokens({ align: "end" });
  for (const token of [
    "text-end",
    "[--block-x:safe_end]",
    "[--block-ms:auto]",
    "[--block-me:0px]",
  ])
    assert.ok(end.includes(token), token);
});

test("the views read the variables through classes Tailwind generates", () => {
  // `justify-[var(...)]` and `items-[var(...)]` compile to nothing in this
  // Tailwind; arbitrary properties always do.
  assert.equal(ALIGNED_ROW, "[justify-content:var(--block-x,normal)]");
  assert.equal(ALIGNED_COLUMN, "[align-items:var(--block-x,normal)]");
  assert.equal(
    ALIGNED_BOX,
    "ms-[var(--block-ms,0px)] me-[var(--block-me,auto)]",
  );
});

test("alignment is offered and drawn only where it can apply", () => {
  const fixed = BLOCK_TYPES.filter((type) => !blockStyleApplies(type, "align"));
  assert.deepEqual(fixed.sort(), [
    "comments",
    "divider",
    "heatmap",
    "identity",
    "spacer",
  ]);
  for (const type of BLOCK_TYPES)
    for (const field of Object.keys(plain) as (keyof BlockStyle)[])
      if (field !== "align") assert.ok(blockStyleApplies(type, field), type);

  const centred = {
    ...plain,
    align: "center" as const,
    padding: "md" as const,
  };
  assert.deepEqual(drawnBlockStyle("divider", centred), {
    ...centred,
    align: "start",
  });
  assert.equal(drawnBlockStyle("heading", centred), centred);
  // A map stored with the old default start keeps being drawn centred.
  assert.equal(
    drawnBlockStyle("heatmap", { ...centred, align: "start" }).align,
    "center",
  );

  // A header stored as centred before the field was hidden draws at the start.
  const header = {
    ...createBlock("identity", "identityblock"),
    style: centred,
  };
  const html = renderToStaticMarkup(h(LayoutBlockFrame, { block: header }));
  assert.doesNotMatch(html, /text-center|--block-x/);
  assert.match(html, /p-4/);
  const heading = { ...createBlock("heading", "headingblock"), style: centred };
  assert.match(
    renderToStaticMarkup(h(LayoutBlockFrame, { block: heading })),
    /text-center/,
  );
});

function form(
  type: Parameters<typeof BlockStyleForm>[0]["type"],
  style: Partial<BlockStyle> = {},
) {
  return renderToStaticMarkup(
    h(BlockStyleForm, {
      type,
      style: { ...plain, ...style },
      lang: "pt-BR",
      pickImage: async () => null,
      onChange: () => undefined,
    }),
  );
}

/** The group a label names, up to the next label. */
function group(html: string, label: string) {
  const start = html.indexOf(`>${label}</span>`);
  assert.ok(start >= 0, label);
  return html
    .slice(start, html.indexOf('role="group"', start) + 2000)
    .split("</div>")[0];
}

test("the editor leaves out what a type cannot use", () => {
  assert.match(form("games"), />Alinhamento</);
  for (const type of ["divider", "spacer", "identity", "comments"] as const)
    assert.doesNotMatch(form(type), />Alinhamento</, type);
});

test("the editor offers no borderless outline, and shows the line it draws", () => {
  const outline = group(form("text", { surface: "outline" }), "Borda");
  assert.doesNotMatch(outline, /Nenhuma/);
  assert.match(outline, /aria-pressed="true"[^>]*>Sutil/);
  const panel = group(form("text", { surface: "panel" }), "Borda");
  assert.match(panel, /aria-pressed="true"[^>]*>Nenhuma/);
});

test("the radius left alone is named the surface's default, not square", () => {
  const corners = group(form("text", { surface: "panel" }), "Cantos");
  assert.match(
    corners,
    /aria-label="Padrão da superfície"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*aria-label="Padrão da superfície"/,
  );
  assert.doesNotMatch(corners, /aria-label="Retos"/);
});

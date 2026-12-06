import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCKS,
  createBlock,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  LAYOUT_LIMITS,
  LAYOUT_SCHEMA,
} from "@/features/profile/layout/profile-layout.ts";
import {
  readStoredLayout,
  readStoredLayoutReport,
  upgradeLayout,
  validateLayout,
} from "@/features/profile/layout/layout-validation.ts";
import {
  addBlock,
  removeBlock,
  updateBlockConfig,
  updateBlockStyle,
  updatePage,
  updateSectionBackground,
  type Outcome,
} from "@/features/profile/layout/layout-operations.ts";
import { ownerLayoutState } from "@/features/profile/server/api/profile-layout-contract.ts";
import {
  readStudioAnswer,
  type StudioInitial,
} from "@/features/profile/studio/use-studio.ts";

/**
 * Schema 2 and what reaches it: a stored schema 1 document upgraded on
 * read; the colours, the canvas sections and the page background that no
 * longer exist, taken out of every document on every path in; and the
 * backgrounds and block styles that remain. The same gates as the flow
 * tests: what the server lets through, what the page reads, what an edit
 * can produce.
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

const focusOf = (outcome: Outcome) => (outcome.ok ? outcome.focus! : "");

/** A schema 1 document exactly as a replica of that build stored it. */
const STORED_V1 = {
  schema: 1,
  page: { width: "wide", density: "compact" },
  sections: [
    {
      id: "headersection",
      gap: "md",
      tablet: "columns",
      stackOrder: "natural",
      surface: "none",
      valign: "start",
      columns: [
        {
          id: "headercolumn",
          span: 12,
          blocks: [
            {
              id: "identity",
              type: "identity",
              visibility: { mobile: true, tablet: true, desktop: true },
              style: {
                surface: "none",
                padding: "none",
                align: "start",
                height: "auto",
              },
              config: {
                variant: "hero",
                banner: true,
                bio: true,
                connections: true,
                social: true,
              },
            },
            {
              id: "oldimage",
              type: "image",
              visibility: { mobile: true, tablet: false, desktop: true },
              style: {
                surface: "panel",
                padding: "md",
                align: "center",
                height: "auto",
              },
              config: {
                screenshot: "AbCdEf123",
                aspect: "4/3",
                fit: "contain",
                caption: "Antiga",
              },
            },
            {
              id: "emptyimage",
              type: "image",
              visibility: { mobile: true, tablet: true, desktop: true },
              style: {
                surface: "none",
                padding: "none",
                align: "start",
                height: "auto",
              },
              config: {
                screenshot: null,
                aspect: "16/9",
                fit: "cover",
                caption: "",
              },
            },
          ],
        },
      ],
    },
  ],
};

test("the schema is 2 and a stored schema 1 document is upgraded on read", () => {
  assert.equal(LAYOUT_SCHEMA, 2);
  assert.equal(defaultLayout().schema, 2);
  // The strict gate alone refuses schema 1: a save upgrades it first
  // (profile-layout-api.test.mts holds that path).
  assert.equal(validateLayout(STORED_V1).ok, false);
  const report = readStoredLayoutReport(STORED_V1);
  const read = report.layout;
  assert.ok(read, "the old document reads");
  assert.equal(report.incomplete, false, "nothing was dropped");
  assert.equal(read.schema, 2);
  // The page keeps its two settings and gains nothing: it has no background.
  assert.deepEqual(read.page, { width: "wide", density: "compact" });
  const section = read.sections[0];
  assert.equal(section.kind, "flow");
  assert.equal(section.background, null);
  const [identity, image, empty] = section.columns[0].blocks;
  // The new style fields at "nothing", but the line a schema 1 panel always
  // drew, now a border of its own; the old ones as they were.
  assert.deepEqual(image.style, {
    surface: "panel",
    padding: "md",
    align: "center",
    height: "auto",
    background: null,
    radius: "none",
    border: "subtle",
    shadow: "none",
  });
  assert.equal(identity.style.border, "none");
  assert.equal(identity.style.radius, "none");
  // The image's screenshot became a source of that kind, and nothing else moved.
  assert.equal(image.type, "image");
  if (image.type === "image")
    assert.deepEqual(image.config, {
      source: { kind: "screenshot", id: "AbCdEf123" },
      alt: "",
      aspect: "4/3",
      fit: "contain",
      caption: "Antiga",
    });
  assert.equal(image.visibility.tablet, false);
  if (empty.type === "image") assert.equal(empty.config.source, null);
  // What was read is a document the server now accepts.
  assert.equal(validateLayout(read).ok, true);
  // An unknown schema still falls back.
  assert.equal(readStoredLayout({ ...STORED_V1, schema: 3 }), null);
});

/** A picture of the catalogue's, darkened enough to tone what is over it. */
const PICTURE = {
  media: { kind: "cover", slug: "celeste" },
  fit: "cover",
  position: "top",
  dim: 60,
  tone: "auto",
} as const;

/**
 * The default layout with a picture behind its main section and behind the
 * header: a schema 2 document with nothing the owner no longer chooses.
 */
function withPictures(): ProfileLayout {
  const next = ok(
    updateSectionBackground(defaultLayout(), "mainsection", PICTURE),
  );
  return ok(updateBlockStyle(next, "identity", { background: PICTURE }));
}

/** The same document as a build that still offered colours saved it. */
function withOldColours(clean: ProfileLayout) {
  const old = JSON.parse(JSON.stringify(clean));
  const tint = { fit: "cover", position: "center", dim: 0, tone: "auto" };
  for (const section of old.sections) {
    if (section.background) section.background.color = "#202020";
    else section.background = { color: "#303030", media: null, ...tint };
    for (const column of section.columns)
      for (const block of column.blocks) block.style.textColor = "#eeeeee";
  }
  return old;
}

test("a document saved with colours loses them, and nothing else, on every path in", () => {
  const clean = withPictures();
  const old = withOldColours(clean);
  // Refused as it is: the strict gate knows none of those keys...
  assert.equal(validateLayout(old).ok, false);
  // ...but every way in takes them out first. A stored draft or published
  // copy reads as the clean document, with nothing reported as dropped.
  const report = readStoredLayoutReport(old);
  assert.equal(report.incomplete, false);
  assert.deepEqual(report.layout, clean);
  // A save (an older editor, an API client) is upgraded the same way.
  const saved = validateLayout(upgradeLayout(old));
  assert.ok(saved.ok);
  if (saved.ok) assert.deepEqual(saved.layout, clean);
  // A background left with no picture is no background; one with a picture
  // keeps it, darkened as it was.
  assert.equal(report.layout?.sections[0].background, null);
  assert.deepEqual(
    report.layout?.sections[1].background,
    clean.sections[1].background,
  );
  // And it round-trips: what was read reads again as itself, and a clean
  // document passes the upgrade untouched.
  const again = readStoredLayout(JSON.parse(JSON.stringify(report.layout)));
  assert.deepEqual(again, clean);
  assert.deepEqual(upgradeLayout(clean), clean);
  // A schema 1 document has no colours to lose and still upgrades.
  assert.ok(readStoredLayout(STORED_V1));
});

test("a background waiting for its picture is kept, one that only had a colour is not", () => {
  const waiting = {
    media: null,
    fit: "cover",
    position: "center",
    dim: 60,
    tone: "auto",
  } as const;
  const next = ok(
    updateSectionBackground(defaultLayout(), "mainsection", waiting),
  );
  assert.deepEqual(readStoredLayout(next), next);
  const coloured = JSON.parse(JSON.stringify(next));
  coloured.sections[1].background.color = null;
  assert.equal(readStoredLayout(coloured)?.sections[1].background, null);
});

/**
 * What a profile saved while the Studio had canvases and a page background
 * looks like: a canvas first (a picture, a line of text, a shape and the
 * shortcuts embedded in it), then the header's section and a flow section
 * of games, under a page background, with the editor's colours already
 * gone. Built as plain JSON, because nothing in the model can make one now.
 */
function storedWithCanvas() {
  const flow = defaultLayout();
  const [header, main] = flow.sections;
  // The shortcuts were embedded in the canvas, not in the header's column.
  const headerColumn = header.columns[0];
  const shortcuts = headerColumn.blocks.find(
    (block) => block.type === "shortcuts",
  )!;
  const expected: ProfileLayout = {
    ...flow,
    sections: [
      {
        ...header,
        columns: [
          {
            ...headerColumn,
            blocks: headerColumn.blocks.filter(
              (block) => block.type !== "shortcuts",
            ),
          },
        ],
      },
      main,
    ],
  };
  const element = {
    rotation: 0,
    opacity: 1,
    locked: false,
    visibility: { mobile: true, tablet: true, desktop: true },
  };
  const stored = {
    ...JSON.parse(JSON.stringify(expected)),
    page: { ...expected.page, background: PICTURE },
    sections: [
      {
        kind: "canvas",
        id: "postercanvas",
        aspect: 0.5,
        phone: "scale",
        background: { ...PICTURE, media: null },
        elements: [
          {
            ...element,
            id: "posterimage",
            type: "image",
            box: { x: 0, y: 0, w: 0.4, h: 0.4 },
            config: {
              source: { kind: "media", id: "MediaOne1" },
              alt: "",
              fit: "cover",
              radius: "md",
              shadow: "none",
            },
          },
          {
            ...element,
            id: "postertext",
            type: "text",
            box: { x: 0.45, y: 0.1, w: 0.5, h: 0.08 },
            config: {
              text: "Jogando desde sempre",
              font: "display",
              size: 0.06,
              weight: "bold",
              align: "start",
              padding: "none",
            },
          },
          {
            ...element,
            id: "postershape",
            type: "shape",
            box: { x: 0, y: 0.45, w: 1, h: 0.003 },
            config: {
              shape: "line",
              fill: "#5865f2",
              stroke: null,
              strokeWidth: 0,
              radius: "none",
              thickness: 0.003,
            },
          },
          {
            ...element,
            id: "posterblock",
            type: "block",
            box: { x: 0.45, y: 0.25, w: 0.5, h: 0.2 },
            config: { block: JSON.parse(JSON.stringify(shortcuts)) },
          },
        ],
      },
      ...JSON.parse(JSON.stringify(expected.sections)),
    ],
  };
  return { stored, expected };
}

test("a stored canvas and page background are taken away, and the rest of the profile reads as it was", () => {
  const { stored, expected } = storedWithCanvas();
  // The strict gate knows neither any more...
  assert.equal(validateLayout(stored).ok, false);
  // ...but a read takes both out first: the flow sections read as they were
  // (not the default layout), the page keeps its width and density, and
  // what was taken on purpose is not reported as left behind, so the owner
  // is not warned about an incomplete draft.
  const report = readStoredLayoutReport(stored);
  assert.deepEqual(report.layout, expected);
  assert.notDeepEqual(report.layout, defaultLayout());
  assert.equal(report.incomplete, false);
  assert.deepEqual(report.layout?.page, {
    width: "standard",
    density: "comfortable",
  });
  assert.equal(
    report.layout?.sections.some((section) => section.kind !== "flow"),
    false,
  );
  // The owner's read says the same: the draft is the flow document, under
  // its real version, and not incomplete.
  const owner = ownerLayoutState({
    draft: stored,
    published: stored,
    version: 7,
    published_version: 7,
    published_at: "2026-10-01T12:00:00Z",
    updated_at: "2026-10-01T12:00:00Z",
  });
  assert.deepEqual(owner.draft, expected);
  assert.deepEqual(owner.published, expected);
  assert.equal(owner.draft_incomplete, false);
  assert.equal(owner.version, 7);
  // A save that still sends them (an older replica's editor, an API client)
  // is stored without them rather than refused.
  const saved = validateLayout(upgradeLayout(stored));
  assert.ok(saved.ok);
  if (saved.ok) assert.deepEqual(saved.layout, expected);
  // A canvas anywhere goes the same way, and so does a page background
  // that is null: the key itself is gone.
  const last = JSON.parse(JSON.stringify(stored));
  last.sections.push(last.sections.shift());
  last.page.background = null;
  assert.deepEqual(readStoredLayout(last), expected);
  // A schema 1 document never had either and still upgrades.
  assert.ok(readStoredLayout(STORED_V1));
});

test("the editor reads an answer from a replica on the previous build as this build reads it", () => {
  const { stored, expected } = storedWithCanvas();
  // During a rolling deploy a reload can reach a replica still on the build
  // with canvases, whose answer holds them: a canvas section has no columns
  // to draw, and Discard would put its published copy back on screen.
  const media = {
    MediaOne1: { url: "https://cdn.example/one.avif", width: 640, height: 640 },
  };
  const answer = {
    draft: stored,
    published: stored,
    version: 7,
    published_version: 6,
    published_at: "2026-10-01T12:00:00.000Z",
    updated_at: "2026-10-02T12:00:00.000Z",
    customized: true,
    draft_incomplete: false,
    media,
  } as unknown as StudioInitial;
  const read = readStudioAnswer(answer);
  assert.deepEqual(read.draft, expected);
  assert.deepEqual(read.published, expected);
  for (const layout of [read.draft, read.published!])
    assert.equal(
      layout.sections.every((section) => Array.isArray(section.columns)),
      true,
    );
  // What was taken on purpose is no warning, and the rest of the answer,
  // the version the next save names above all, is kept as it came.
  assert.equal(read.draft_incomplete, false);
  assert.equal(read.version, 7);
  assert.equal(read.published_version, 6);
  assert.equal(read.published_at, answer.published_at);
  assert.equal(read.updated_at, answer.updated_at);
  assert.equal(read.customized, true);
  assert.equal(read.media, media);
  // No published copy stays none; a document this build cannot read at all
  // is the default, as on the server, and a draft read so is reported.
  assert.equal(
    readStudioAnswer({ ...answer, published: null }).published,
    null,
  );
  const unreadable = { schema: 99, sections: [] } as unknown as ProfileLayout;
  const lost = readStudioAnswer({
    ...answer,
    draft: unreadable,
    published: unreadable,
  });
  assert.deepEqual(lost.draft, defaultLayout());
  assert.deepEqual(lost.published, defaultLayout());
  assert.equal(lost.draft_incomplete, true);
  // The server's own warning is never dropped by the second read.
  assert.equal(
    readStudioAnswer({ ...answer, draft_incomplete: true }).draft_incomplete,
    true,
  );
  // This build's own answer reads as it came.
  const own = ownerLayoutState({
    draft: stored,
    published: stored,
    version: 7,
    published_version: 6,
    published_at: "2026-10-01T12:00:00Z",
    updated_at: "2026-10-02T12:00:00Z",
  });
  assert.deepEqual(readStudioAnswer(own), own);
});

test("a block this build cannot read still reports the draft incomplete beside a stripped canvas", () => {
  const { stored, expected } = storedWithCanvas();
  const newer = JSON.parse(JSON.stringify(stored));
  newer.sections[2].columns[0].blocks.push({
    ...createBlock("divider", "futureblock"),
    type: "hologram",
  });
  const report = readStoredLayoutReport(newer);
  assert.deepEqual(report.layout, expected);
  assert.equal(report.incomplete, true);
});

test("the page has a width and a density, and nothing else", () => {
  const layout = defaultLayout();
  assert.deepEqual(layout.page, { width: "standard", density: "comfortable" });
  ok(updatePage(layout, { width: "wide" }));
  ok(updatePage(layout, { density: "spacious" }));
  refused(updatePage(layout, { background: PICTURE } as never), "invalid");
  refused(updatePage(layout, { width: "full" as never }), "invalid");
  // A document that names a canvas is refused by the strict gate on its own,
  // so nothing below the API ever sees one.
  const canvas = JSON.parse(JSON.stringify(layout));
  canvas.sections.push({
    kind: "canvas",
    id: "lonecanvas",
    aspect: 0.5,
    phone: "scale",
    background: null,
    elements: [],
  });
  assert.equal(validateLayout(canvas).ok, false);
});

test("backgrounds and block styles take only what the model has", () => {
  const layout = defaultLayout();
  // Block styles have no text colour, and backgrounds no colour, any more.
  refused(
    updateBlockStyle(layout, "shortcuts", {
      textColor: "#ffffff",
    } as never),
    "invalid",
  );
  refused(
    updateBlockStyle(layout, "shortcuts", { radius: "huge" as never }),
    "invalid",
  );
  const background = {
    media: { kind: "cover", slug: "celeste" } as const,
    fit: "cover" as const,
    position: "center" as const,
    dim: 30,
    tone: "auto" as const,
  };
  ok(updateSectionBackground(layout, "mainsection", background));
  ok(updateBlockStyle(layout, "shortcuts", { background }));
  refused(
    updateSectionBackground(layout, "mainsection", { ...background, dim: 90 }),
    "invalid",
  );
  // The tone is one of three, and a background without one is not a background.
  for (const tone of ["light", "dark"] as const)
    ok(updateSectionBackground(layout, "mainsection", { ...background, tone }));
  refused(
    updateSectionBackground(layout, "mainsection", {
      ...background,
      tone: "dim" as never,
    }),
    "invalid",
  );
  const toneless: Record<string, unknown> = { ...background };
  delete toneless.tone;
  refused(
    updateSectionBackground(layout, "mainsection", toneless as never),
    "invalid",
  );
  refused(
    updateSectionBackground(layout, "mainsection", {
      ...background,
      color: "#101010",
    } as never),
    "invalid",
  );
  refused(updateSectionBackground(layout, "nowhere", background), "not_found");
  ok(
    updateSectionBackground(
      ok(updateSectionBackground(layout, "mainsection", background)),
      "mainsection",
      null,
    ),
  );
});

test("an image block takes any of the three sources and the old field is gone", () => {
  const layout = defaultLayout();
  const added = addBlock(layout, "image");
  const next = ok(added);
  const id = focusOf(added);
  ok(
    updateBlockConfig(next, id, {
      source: { kind: "screenshot", id: "AbCdEf123" },
    }),
  );
  ok(
    updateBlockConfig(next, id, { source: { kind: "cover", slug: "celeste" } }),
  );
  ok(updateBlockConfig(next, id, { source: null, alt: "Nada" }));
  refused(updateBlockConfig(next, id, { screenshot: "AbCdEf123" }), "invalid");
  // Sources are references, never URLs, and the alt text is one line.
  refused(
    updateBlockConfig(next, id, {
      source: { kind: "url", url: "https://evil.example/x.png" },
    }),
    "invalid",
  );
  refused(
    updateBlockConfig(next, id, {
      source: { kind: "cover", slug: "Bad Slug" },
    }),
    "invalid",
  );
  refused(updateBlockConfig(next, id, { alt: "duas\nlinhas" }), "invalid");
  refused(
    updateBlockConfig(next, id, { alt: "x".repeat(LAYOUT_LIMITS.alt + 1) }),
    "invalid",
  );
  assert.equal(BLOCKS.image.defaults().source, null);
  assert.equal(createBlock("image", "imageone").config.alt, "");
  // Removing the header is still refused wherever it is.
  refused(removeBlock(next, "identity"), "required");
});

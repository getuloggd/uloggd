import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCK_TYPES,
  createBlock,
  type FlowSection,
  type LayoutSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  LAYOUT_BODY_BYTES,
  MAX_LAYOUT_ISSUES,
  conflictVersion,
  ownerLayoutState,
  publicLayoutState,
  readLayoutPublish,
  layoutMediaIds,
  readLayoutSave,
} from "@/features/profile/server/api/profile-layout-contract.ts";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import {
  BACKGROUND_TONES,
  backgroundSchema,
} from "@/features/profile/layout/profile-layout.ts";

/**
 * What the Profile Studio endpoints accept and answer, held without a
 * database: the request rules a save and a publish go through, the 409's
 * version, and how a stored row (or none) becomes the editor's and the
 * visitor's answer.
 */

const save = (layout: unknown, version: unknown) =>
  readLayoutSave(JSON.stringify({ layout, version }));

/** The columns of a section. */
function columnsOf(section: LayoutSection): FlowSection["columns"] {
  return section.columns;
}

function withTextSection(body: string): ProfileLayout {
  const layout = defaultLayout();
  layout.sections.push({
    ...(layout.sections[1] as FlowSection),
    id: "textsection",
    columns: [
      {
        id: "textcolumn",
        span: 12,
        blocks: Array.from({ length: 8 }, (_, index) => ({
          ...createBlock("text", `textblock${index}`),
          config: { title: "", body },
        })),
      },
    ],
  });
  return layout;
}

test("a valid layout with a version is accepted as sent", () => {
  const layout = defaultLayout();
  const result = save(layout, 0);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.version, 0);
  assert.deepEqual(result.layout, layout);
});

/**
 * The default layout plus an image block, as a client of schema 1 sends it:
 * no section kind, no backgrounds, the block style without its newer fields
 * and the image block naming its screenshot directly.
 */
function schemaOneDocument() {
  const layout = defaultLayout();
  return {
    schema: 1,
    page: { width: layout.page.width, density: layout.page.density },
    sections: layout.sections.map((section) => {
      const flow = section as FlowSection;
      return {
        id: flow.id,
        gap: flow.gap,
        tablet: flow.tablet,
        stackOrder: flow.stackOrder,
        surface: flow.surface,
        valign: flow.valign,
        columns: flow.columns.map((column) => ({
          ...column,
          blocks: column.blocks.map((block) => ({
            id: block.id,
            type: block.type,
            visibility: block.visibility,
            style: {
              surface: block.style.surface,
              padding: block.style.padding,
              align: block.style.align,
              height: block.style.height,
            },
            config: block.config,
          })),
        })),
      };
    }),
  };
}

test("a schema 1 save is upgraded and stored as schema 2", () => {
  const sent = schemaOneDocument();
  sent.sections[1].columns[0].blocks.push({
    id: "oldimage",
    type: "image",
    visibility: { mobile: true, tablet: true, desktop: true },
    style: { surface: "panel", padding: "md", align: "center", height: "auto" },
    config: {
      screenshot: "AbCdEf123",
      aspect: "4/3",
      fit: "contain",
      caption: "Antiga",
    } as never,
  });
  const result = save(sent, 3);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.version, 3);
  // Exactly what the schema 2 editor would have sent for the same page.
  const expected = defaultLayout();
  columnsOf(expected.sections[1])[0].blocks.push({
    ...createBlock("image", "oldimage"),
    style: {
      ...createBlock("image", "oldimage").style,
      surface: "panel",
      padding: "md",
      align: "center",
      height: "auto",
      // A schema 1 panel drew its line; it keeps it as a border of its own.
      border: "subtle",
    },
    config: {
      source: { kind: "screenshot", id: "AbCdEf123" },
      alt: "",
      aspect: "4/3",
      fit: "contain",
      caption: "Antiga",
    },
  });
  assert.deepEqual(result.layout, expected);
  assert.equal(result.layout.schema, 2);
});

test("a save that still sends colours has them dropped, not refused", () => {
  // An API client (or an editor on a replica of the previous build) sends a
  // block's text colour and a section background that is only a colour:
  // both went with the owner's decision to keep text and backgrounds the
  // theme's, so the save keeps the rest and leaves them out.
  const expected = defaultLayout();
  const sent = JSON.parse(JSON.stringify(expected));
  sent.sections[1].background = {
    color: "#101010",
    media: null,
    fit: "cover",
    position: "center",
    dim: 0,
    tone: "dark",
  };
  sent.sections[0].columns[0].blocks[0].style.textColor = "#ffffff";
  const result = save(sent, 4);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.layout, expected);
  assert.equal(result.version, 4);
  // A colour that is not even a colour is dropped the same way: it is not
  // there to be judged.
  sent.sections[0].columns[0].blocks[0].style.textColor = "white";
  assert.equal(save(sent, 4).ok, true);
  // Anything else unknown is still refused.
  sent.sections[0].columns[0].blocks[0].style.glow = true;
  assert.equal(save(sent, 4).ok, false);
});

test("a save that still sends a canvas or a page background has them dropped, not refused", () => {
  // The Studio's canvas sections and the page background are gone (a
  // documented exception to the versioning rule, as the colours were): an
  // API client or an older replica's editor still sending them is stored
  // without them, and everything else is kept.
  const expected = defaultLayout();
  const sent = JSON.parse(JSON.stringify(expected));
  sent.page.background = {
    media: { kind: "cover", slug: "celeste" },
    fit: "cover",
    position: "center",
    dim: 40,
    tone: "auto",
  };
  sent.sections.splice(1, 0, {
    kind: "canvas",
    id: "sentcanvas",
    aspect: 0.5,
    phone: "stack",
    background: null,
    elements: [],
  });
  const result = save(sent, 2);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.layout, expected);
  assert.equal("background" in result.layout.page, false);
  // The stable codes that only a canvas could raise are gone with it.
  const broken = JSON.parse(JSON.stringify(sent));
  broken.sections[2].columns[0].span = 9;
  const refused = save(broken, 2);
  assert.equal(refused.ok, false);
  if (!refused.ok)
    assert.deepEqual(
      refused.issues?.map((issue) => issue.code),
      ["spans"],
    );
});

test("an upgraded schema 1 save is still held to every rule", () => {
  const broken = schemaOneDocument();
  broken.sections[1].columns[0].span = 9;
  const result = save(broken, 1);
  assert.equal(result.ok, false);
  if (!result.ok)
    assert.deepEqual(
      result.issues?.map((issue) => issue.code),
      ["spans"],
    );
  // A schema nobody wrote is refused, not guessed at.
  for (const schema of [0, 3, 99, "1"]) {
    const unknown = save({ ...schemaOneDocument(), schema }, 1);
    assert.equal(unknown.ok, false, String(schema));
  }
});

test("the version must be a whole number of zero or more", () => {
  for (const version of [undefined, null, -1, 1.5, "1", Number.MAX_VALUE]) {
    const result = save(defaultLayout(), version);
    assert.equal(result.ok, false, String(version));
    if (!result.ok) assert.equal(result.issues, undefined);
  }
});

test("a body that is not a JSON object is refused without issues", () => {
  for (const raw of ["not json", "[]", "3", '"text"', "null"]) {
    const result = readLayoutSave(raw);
    assert.equal(result.ok, false, raw);
    if (!result.ok) {
      assert.equal(result.detail, "The body must be a JSON object.");
      assert.equal(result.issues, undefined);
    }
  }
});

test("an unknown block type is refused with a shape issue", () => {
  const layout = defaultLayout() as unknown as {
    sections: { columns: { blocks: Record<string, unknown>[] }[] }[];
  };
  layout.sections[1].columns[0].blocks.push({
    id: "foreignblk",
    type: "iframe",
    visibility: { mobile: true, tablet: true, desktop: true },
    style: { surface: "none", padding: "none", align: "start", height: "auto" },
    config: { src: "https://example.com" },
  });
  const result = save(layout, 1);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.issues?.length);
  assert.ok(result.issues.every((issue) => issue.code === "shape"));
});

test("whole-document rules come back as named issues", () => {
  const layout = defaultLayout();
  columnsOf(layout.sections[1])[0].span = 9;
  const result = save(layout, 1);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.deepEqual(
    result.issues?.map((issue) => issue.code),
    ["spans"],
  );
  assert.deepEqual(result.issues?.[0].path, ["sections", 1, "columns"]);
});

test("a document over the byte limit is refused as too large", () => {
  const result = save(withTextSection("é".repeat(4_000)), 2);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.issues?.some((issue) => issue.code === "too_large"));
});

test("a body too heavy to be any layout is refused before parsing", () => {
  const raw = `{"version":0,"layout":"${"x".repeat(LAYOUT_BODY_BYTES)}"}`;
  const result = readLayoutSave(raw);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.deepEqual(
    result.issues?.map((issue) => issue.code),
    ["too_large"],
  );
  // Counted in bytes, not characters: a body under the line in characters
  // but over it in UTF-8 is just as heavy.
  const wide = readLayoutSave(
    `{"version":0,"layout":"${"é".repeat(LAYOUT_BODY_BYTES / 2 + 10)}"}`,
  );
  assert.equal(wide.ok, false);
  if (!wide.ok)
    assert.deepEqual(
      wide.issues?.map((issue) => issue.code),
      ["too_large"],
    );
});

test("at most twenty issues are sent back", () => {
  // Every section and column under the same id: one duplicate per claim.
  const layout = defaultLayout();
  const section = layout.sections[1];
  layout.sections = Array.from({ length: 12 }, () => ({
    ...section,
    id: "sameidee",
    columns: [{ ...columnsOf(section)[0], id: "sameidee", blocks: [] }],
  }));
  columnsOf(layout.sections[0])[0].blocks = columnsOf(
    defaultLayout().sections[0],
  )[0].blocks;
  const result = save(layout, 1);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.issues?.length, MAX_LAYOUT_ISSUES);
});

test("a publish names a saved version, one or more", () => {
  assert.deepEqual(readLayoutPublish('{"version":3}'), {
    ok: true,
    version: 3,
  });
  for (const raw of ['{"version":0}', '{"version":"3"}', "{}", "[]", "x"])
    assert.equal(readLayoutPublish(raw).ok, false, raw);
});

test("a conflict's current version is read from the database's hint", () => {
  assert.equal(conflictVersion({ code: "55006", hint: "5" }), 5);
  assert.equal(conflictVersion({ code: "55006", hint: "0" }), 0);
  assert.equal(conflictVersion({ code: "55006" }), null);
  assert.equal(conflictVersion({ code: "55006", hint: "soon" }), null);
  assert.equal(conflictVersion({ code: "53400", hint: "60" }), null);
  assert.equal(conflictVersion(null), null);
});

test("no stored row is the default layout at version zero", () => {
  assert.deepEqual(ownerLayoutState(null), {
    draft: defaultLayout(),
    published: null,
    version: 0,
    published_version: null,
    published_at: null,
    updated_at: null,
    customized: false,
    draft_incomplete: false,
  });
});

test("a stored row is answered with its own version and dates", () => {
  const draft = withTextSection("hello");
  const published = defaultLayout();
  const state = ownerLayoutState({
    draft,
    published,
    version: 4,
    published_version: 3,
    published_at: new Date("2026-10-09T10:00:00Z"),
    updated_at: new Date("2026-10-09T11:00:00Z"),
  });
  assert.deepEqual(state.draft, draft);
  assert.deepEqual(state.published, published);
  assert.equal(state.version, 4);
  assert.equal(state.published_version, 3);
  assert.equal(state.published_at, "2026-10-09T10:00:00.000Z");
  assert.equal(state.updated_at, "2026-10-09T11:00:00.000Z");
  assert.equal(state.customized, true);
  assert.equal(state.draft_incomplete, false);
});

test("a draft with a block this build does not know is flagged incomplete", () => {
  const stored = JSON.parse(JSON.stringify(withTextSection("kept")));
  stored.sections[0].columns[0].blocks.push({
    id: "fromthefuture",
    type: "hologram",
    visibility: { mobile: true, tablet: true, desktop: true },
    style: { surface: "none", padding: "none", align: "start", height: "auto" },
    config: {},
  });
  const state = ownerLayoutState({
    draft: stored,
    published: null,
    version: 3,
    published_version: null,
    published_at: null,
    updated_at: "2026-10-09T11:00:00Z",
  });
  // The rest of the draft is still there, and the editor is told what is not.
  assert.deepEqual(state.draft, withTextSection("kept"));
  assert.equal(state.draft_incomplete, true);
});

test("a version beyond the database's integer range is refused, not a 500", () => {
  assert.equal(save(defaultLayout(), 2_147_483_647).ok, true);
  assert.equal(save(defaultLayout(), 2_147_483_648).ok, false);
  assert.equal(save(defaultLayout(), 3_000_000_000).ok, false);
  assert.equal(
    readLayoutPublish(JSON.stringify({ version: 2_147_483_648 })).ok,
    false,
  );
});

test("an unreadable stored draft is the default under its real version", () => {
  const state = ownerLayoutState({
    draft: { schema: 99, sections: [] },
    published: { schema: 1, sections: "nope" },
    version: 7,
    published_version: 2,
    published_at: "2026-10-09T10:00:00Z",
    updated_at: "2026-10-09T11:00:00Z",
  });
  assert.deepEqual(state.draft, defaultLayout());
  // What visitors are actually shown in its place.
  assert.deepEqual(state.published, defaultLayout());
  assert.equal(state.version, 7);
  assert.equal(state.customized, true);
  assert.equal(state.draft_incomplete, true);
});

test("a visitor gets the published layout, or the default and says which", () => {
  assert.deepEqual(publicLayoutState(null), {
    layout: defaultLayout(),
    customized: false,
    media: {},
  });
  assert.deepEqual(publicLayoutState({ schema: 1 }), {
    layout: defaultLayout(),
    customized: false,
    media: {},
  });
  const published = withTextSection("hi");
  assert.deepEqual(publicLayoutState(published), {
    layout: published,
    customized: true,
    media: {},
  });
});

test("the public read names only the media the published document uses", () => {
  const published = withTextSection("hi");
  columnsOf(published.sections[0])[0].blocks[1].style.background = {
    media: { kind: "media", id: "MediaOne1" },
    fit: "cover",
    position: "center",
    dim: 20,
    tone: "auto",
  };
  columnsOf(published.sections[2])[0].blocks.push({
    ...createBlock("image", "mediaimage"),
    config: {
      ...createBlock("image", "mediaimage").config,
      source: { kind: "media", id: "MediaTwo2" },
    },
  });
  assert.deepEqual(layoutMediaIds(published).sort(), [
    "MediaOne1",
    "MediaTwo2",
  ]);
  const resolved = new Map([
    ["MediaOne1", { url: "https://media.test/one.webp", width: 10, height: 5 }],
    // An id the owner holds but the document does not name never leaves.
    ["Unused999", { url: "https://media.test/x.webp", width: 1, height: 1 }],
  ]);
  const state = publicLayoutState(published, resolved);
  assert.deepEqual(Object.keys(state.media), ["MediaOne1"]);
  // The default layout names nothing, whatever the resolver holds.
  assert.deepEqual(publicLayoutState(null, resolved).media, {});
});

test("the reference names every block type there is, in every language", () => {
  const profile = RESOURCES.find((resource) => resource.slug === "profile");
  const put = profile?.endpoints.find(
    (endpoint) =>
      endpoint.method === "PUT" && endpoint.path === "/api/v1/profile/layout",
  );
  const note = put?.body?.find((param) => param.name === "layout")?.note;
  assert.ok(note, "the save documents its layout field");
  for (const text of note)
    for (const type of BLOCK_TYPES)
      assert.match(text, new RegExp(`\\b${type}\\b`), `${type} in "${text}"`);
  // And every field of a background, with the tone's three values: a field
  // the schema requires and the reference leaves out is a refused save
  // nobody can explain.
  for (const text of note)
    for (const word of [
      ...Object.keys(backgroundSchema.shape),
      ...BACKGROUND_TONES,
    ])
      assert.match(text, new RegExp(`\\b${word}\\b`), `${word} in "${text}"`);
});

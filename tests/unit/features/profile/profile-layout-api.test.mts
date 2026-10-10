import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCK_TYPES,
  createBlock,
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
  readLayoutSave,
} from "@/features/profile/server/api/profile-layout-contract.ts";
import { RESOURCES } from "@/features/docs/api-reference.ts";

/**
 * What the Profile Studio endpoints accept and answer, held without a
 * database: the request rules a save and a publish go through, the 409's
 * version, and how a stored row (or none) becomes the editor's and the
 * visitor's answer.
 */

const save = (layout: unknown, version: unknown) =>
  readLayoutSave(JSON.stringify({ layout, version }));

function withTextSection(body: string): ProfileLayout {
  const layout = defaultLayout();
  layout.sections.push({
    ...layout.sections[1],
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
  layout.sections[1].columns[0].span = 9;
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
    columns: [{ ...section.columns[0], id: "sameidee", blocks: [] }],
  }));
  layout.sections[0].columns[0].blocks =
    defaultLayout().sections[0].columns[0].blocks;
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
  });
  assert.deepEqual(publicLayoutState({ schema: 1 }), {
    layout: defaultLayout(),
    customized: false,
  });
  const published = withTextSection("hi");
  assert.deepEqual(publicLayoutState(published), {
    layout: published,
    customized: true,
  });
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
});

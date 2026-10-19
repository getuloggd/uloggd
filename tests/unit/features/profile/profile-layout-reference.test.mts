import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import { LAYOUT_LIMITS } from "@/features/profile/layout/profile-layout.ts";
import type { LayoutIssueCode } from "@/features/profile/layout/layout-validation.ts";

/**
 * The numbers and codes a layout document is held to, as the reference and
 * the Profile docs pages state them. The canvas sections and the page
 * background left the model (and v1, as a documented exception), and with
 * them their fields, their limits and two stable codes; a client that still
 * reads them in the reference writes documents for a feature that is gone.
 */

const root = new URL("../../../../", import.meta.url);
const pages = ["profile.mdx", "profile.en.mdx", "profile.es.mdx"];

/** Every stable code a refusal can carry, in the order the pages list them. */
const CODES: readonly LayoutIssueCode[] = [
  "shape",
  "duplicate_id",
  "spans",
  "too_many_blocks",
  "too_many_of_type",
  "required_missing",
  "required_hidden",
  "too_large",
];

/** What only a canvas section had, which neither the note nor a page names. */
const GONE =
  /too_many_elements|out_of_bounds|\belements\b|\baspect\b|\bthickness\b|\bstrokeWidth\b|1000px/;

function layoutNote() {
  const note = RESOURCES.find((resource) => resource.slug === "profile")
    ?.endpoints.find(
      (endpoint) =>
        endpoint.method === "PUT" && endpoint.path === "/api/v1/profile/layout",
    )
    ?.body?.find((param) => param.name === "layout")?.note;
  assert.ok(note, "the save documents its layout field");
  return note;
}

const number = (value: number) => new RegExp(`(?<![\\d.])${value}(?![\\d.])`);

test("the layout note gives the limits there are, and nothing of the canvases but their removal", () => {
  for (const text of layoutNote()) {
    assert.match(text, number(LAYOUT_LIMITS.blocks), text);
    assert.match(text, number(LAYOUT_LIMITS.bytes), text);
    assert.match(text, /\bpage \(width (e|and|y) density\)/, text);
    // The canvases are named once, as what a save drops.
    assert.match(text, /\bkind canvas\b/, text);
    assert.doesNotMatch(text, GONE, text);
  }
});

test("the Profile pages give the same limits and exactly the stable codes there are", async () => {
  for (const page of pages) {
    const text = await readFile(
      new URL(`content/docs/resources/${page}`, root),
      "utf8",
    );
    assert.match(text, number(LAYOUT_LIMITS.blocks), page);
    assert.match(text, number(LAYOUT_LIMITS.bytes), page);
    assert.doesNotMatch(text, GONE, page);
    const listed = text
      .slice(text.indexOf("`shape`"))
      .split(")")[0]
      .match(/`([a-z_]+)`/g)
      ?.map((code) => code.replaceAll("`", ""));
    assert.deepEqual(listed, CODES, page);
  }
});

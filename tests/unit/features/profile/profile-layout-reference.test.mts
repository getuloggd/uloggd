import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import {
  CANVAS_REFERENCE_WIDTH,
  LINE_THICKNESS,
  MIN_TEXT_PX,
} from "@/features/profile/layout/layout-canvas.ts";
import {
  MIN_BOX_SIZE,
  MIN_ELEMENT_SIZE,
} from "@/features/profile/layout/profile-layout.ts";

/**
 * The numbers a canvas document is held to and drawn by, as the reference
 * and the Profile docs pages state them. The box floor went from 0.02 to
 * 0.001 and lines gained a thickness of their own; a client that reads an
 * old floor in the reference writes boxes it believes are refused, or the
 * other way round.
 */

const root = new URL("../../../../", import.meta.url);
const pages = ["profile.mdx", "profile.en.mdx", "profile.es.mdx"];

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

const escaped = (value: number) => String(value).replace(".", "\\.");
const number = (value: number) =>
  new RegExp(`(?<![\\d.])${escaped(value)}(?![\\d.])`);
/** A line's thickness range, "0.001 a 0.05" or "0.001 to 0.05". */
const thicknessRange = new RegExp(
  `(?<![\\d.])${escaped(MIN_BOX_SIZE)} (a|to) ${escaped(LINE_THICKNESS.max)}(?![\\d.])`,
);

test("the layout note gives the canvas floors and the reference width", () => {
  for (const text of layoutNote()) {
    assert.match(text, number(MIN_BOX_SIZE), `${MIN_BOX_SIZE} in "${text}"`);
    assert.match(text, thicknessRange, text);
    assert.match(text, new RegExp(`\\b${CANVAS_REFERENCE_WIDTH}px\\b`), text);
    for (const field of ["thickness", "strokeWidth", "fill", "stroke"])
      assert.match(text, new RegExp(`\\b${field}\\b`), `${field} in "${text}"`);
  }
});

test("the Profile pages give the same numbers, and the editor's floor", async () => {
  for (const page of pages) {
    const text = await readFile(
      new URL(`content/docs/resources/${page}`, root),
      "utf8",
    );
    assert.match(text, number(MIN_BOX_SIZE), page);
    assert.match(text, number(MIN_ELEMENT_SIZE), page);
    assert.match(text, thicknessRange, page);
    assert.match(text, new RegExp(`\\b${CANVAS_REFERENCE_WIDTH}px\\b`), page);
    assert.match(text, new RegExp(`\\b${MIN_TEXT_PX}px\\b`), page);
    assert.match(text, /`thickness`/, page);
  }
});

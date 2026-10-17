import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MarkdownContent,
  type MarkdownContentVariant,
} from "@/components/shared/markdown/markdown-content";

/**
 * Lists in a text keep their markers. Tailwind's base takes them off every
 * list and the Markdown stylesheet never gave them back, so a list read as
 * indented lines, and an item covered by a spoiler as a hatched bar floating
 * in the text.
 */

const render = (content: string, variant: MarkdownContentVariant) =>
  renderToStaticMarkup(
    createElement(MarkdownContent, { content, lang: "pt-BR", variant }),
  );

const listClasses = (html: string, tag: "ul" | "ol") =>
  [...html.matchAll(new RegExp(`<${tag}[^>]*class="([^"]*)"`, "g"))].map(
    (match) => match[1].split(" "),
  );

test("every variant's lists have markers, which change as lists nest", () => {
  for (const variant of ["showcase", "review"] as const) {
    const html = render(
      "- um\n  - dois\n    - três\n      - quatro\n\n1. um\n   1. dois\n      1. três",
      variant,
    );
    const bullets = listClasses(html, "ul");
    assert.deepEqual(
      bullets.map((classes) =>
        classes.find((name) => name.startsWith("list-")),
      ),
      ["list-disc", "list-[circle]", "list-[square]", "list-disc"],
      variant,
    );
    const numbers = listClasses(html, "ol");
    assert.deepEqual(
      numbers.map((classes) =>
        classes.find((name) => name.startsWith("list-")),
      ),
      ["list-decimal", "list-[lower-alpha]", "list-[lower-roman]"],
      variant,
    );
    // The layout the stylesheet gave them, and the markers in the text's
    // own readable step.
    for (const classes of [...bullets, ...numbers])
      for (const name of ["grid", "gap-1", "pl-5", "marker:text-dim"])
        assert.ok(classes.includes(name), `${variant}: ${name}`);
  }
  // A list that starts elsewhere still does.
  assert.match(render("3. três\n4. quatro", "review"), /<ol start="3"/);
});

test("a spoiler in a list item sits after the item's bullet", () => {
  const html = render("- ||o vilão vence||\n- o resto", "review");
  assert.match(
    html,
    /<ul class="[^"]*list-disc[^"]*">\s*<li><span role="button"[^>]*data-spoiler="hidden"/,
  );
});

test("a task item's checkbox is its marker, and a review without the box keeps the bullet", () => {
  const showcase = render("- [ ] fazer\n- [x] feito\n- comum", "showcase");
  const items = [...showcase.matchAll(/<li([^>]*)>/g)].map((match) => match[1]);
  assert.equal(items.length, 3);
  assert.match(items[0], /class="task-list-item list-none"/);
  assert.match(items[1], /class="task-list-item list-none"/);
  assert.doesNotMatch(items[2], /list-none/);
  assert.equal(showcase.match(/<input type="checkbox"/g)?.length, 2);
  // A loose list wraps the box in its paragraph; it is still the marker.
  assert.match(
    render("- [ ] solto\n\n- [x] solto também", "showcase"),
    /<li class="task-list-item list-none">\s*<div><input type="checkbox"/,
  );
  // Reviews take no checkboxes, so the item is a plain one again.
  const review = render("- [ ] fazer\n- comum", "review");
  assert.doesNotMatch(review, /<input/);
  assert.doesNotMatch(review, /list-none/);
});

test("an item keeps the attributes Markdown gave it", () => {
  // A footnote is a list item with an id; drawing items ourselves must not
  // drop it.
  const html = render("Texto[^1]\n\n[^1]: nota", "showcase");
  assert.match(html, /<li id="[^"]*fn-1">/);
});

test("no unlayered rule styles Markdown lists behind the utilities' back", async () => {
  // The old `.markdown-body ul, .markdown-body ol` rule now lives in the
  // markup. Unlayered, a rule like it beats every utility, so one coming
  // back would silently take the indent or the markers away again.
  const css = await readFile(
    path.join(
      process.cwd(),
      "src/components/shared/markdown/styles/content.css",
    ),
    "utf8",
  );
  assert.doesNotMatch(css, /\.markdown-body (?:ul|ol)\b/);
  assert.doesNotMatch(css, /list-style/);
});

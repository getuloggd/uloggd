import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RichText as Renderer } from "@/components/shared/rich-text/rich-text";

/**
 * The lazy boundary client components draw `RichText` through
 * (docs/architecture/rich-text.md, section 6, "`RichText`, loading"): the server draws
 * the text in full, exactly as the renderer does, and the browser, until the
 * renderer's chunk is there, draws the same element with nothing of its own
 * inside, so hydration keeps the server's drawing (React leaves an inner
 * HTML it set itself alone). Its opening tag must be the drawing's to the
 * attribute, or the page would carry a mismatch.
 *
 * A list that mounts texts on the client waits for the renderer through
 * `useRichTextStatus`; on the server and while hydrating it must answer
 * "ready" without the chunk, or the server's page would draw the wall's
 * loading state instead of its comments, and a hydrated wall would hide the
 * drawing it was sent.
 */

const LAZY = "@/components/shared/rich-text/lazy-rich-text";

const props = {
  text: "**olá** @ana ||o fim|| `x`\n\n- um\n- dois",
  dialect: "comment" as const,
  lang: "pt-BR" as const,
  className: "mt-1.75 text-13 leading-[1.6] text-dim",
  "data-context-text": "**olá** @ana ||o fim|| `x`\n\n- um\n- dois",
};

const openingTag = (html: string) => /^<div[^>]*>/.exec(html)?.[0];

/** What `useRichTextStatus` answers, drawn as a component's text. */
const statusOf = (useRichTextStatus: () => string) =>
  renderToStaticMarkup(createElement(() => useRichTextStatus()));

test("the browser keeps the server's drawing until the renderer is there", async () => {
  const drawing = renderToStaticMarkup(createElement(Renderer, props));
  // As in a browser: imported with a `window`, so nothing loaded it yet.
  const scope = globalThis as { window?: unknown };
  scope.window = globalThis;
  let placeholder: string;
  let blank: string;
  let hydrating: string;
  try {
    const { RichText, useRichTextStatus } = await import(LAZY);
    placeholder = renderToStaticMarkup(createElement(RichText, props));
    blank = renderToStaticMarkup(
      createElement(RichText, { ...props, text: " \n " }),
    );
    hydrating = statusOf(useRichTextStatus);
  } finally {
    delete scope.window;
  }
  assert.equal(placeholder, `${openingTag(drawing)}</div>`);
  assert.match(drawing, /<strong>olá<\/strong>/);
  // A text of only whitespace is nothing, as the renderer draws it.
  assert.equal(blank, "");
  // Without the chunk, a list being hydrated draws its texts all the same.
  assert.equal(hydrating, "ready");

  // On the server it is the renderer's drawing, character for character.
  const { RichText, loadRichText, useRichTextStatus } = await import(LAZY);
  await loadRichText();
  assert.equal(renderToStaticMarkup(createElement(RichText, props)), drawing);
  assert.equal(statusOf(useRichTextStatus), "ready");
  assert.equal(
    renderToStaticMarkup(
      createElement(RichText, { ...props, showSpoilers: true }),
    ),
    renderToStaticMarkup(
      createElement(Renderer, { ...props, showSpoilers: true }),
    ),
  );
});

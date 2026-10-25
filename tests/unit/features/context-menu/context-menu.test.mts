import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  contextImageUrl,
  contextLink,
} from "@/features/context-menu/context-menu.ts";

test("context navigation classifies only same-origin platform destinations", () => {
  const origin = "https://uloggd.com";
  for (const [path, kind] of [
    ["/pt-BR/game/game-name", "game"],
    ["/en/u/person", "profile"],
    ["/es/lists/list-id", "list"],
    ["/pt-BR/shot/shot-id", "screenshot"],
    ["/en/clip/clip-id", "clip"],
    ["/es/comment/aB3xY7kQ2m", "comment"],
  ]) {
    assert.deepEqual(contextLink(path, origin), { url: origin + path, kind });
  }
  assert.equal(
    contextLink("https://example.com/pt-BR/u/person", origin)?.kind,
    "link",
  );
  assert.equal(
    contextLink("/pt-BR/search?page=2#results", origin)?.url,
    origin + "/pt-BR/search?page=2#results",
  );
});

test("image viewing resolves original IGDB uploads rather than card thumbnails", () => {
  const origin = "https://uloggd.com";
  const cover =
    "https://images.igdb.com/igdb/image/upload/t_cover_big/co123.jpg";
  const original = cover.replace("t_cover_big", "t_original");
  assert.equal(contextImageUrl(cover, origin), original);
  assert.equal(
    contextImageUrl(
      `/_next/image?url=${encodeURIComponent(cover)}&w=256&q=75`,
      origin,
    ),
    original,
  );
  assert.equal(contextImageUrl("/logo.jpg", origin), `${origin}/logo.jpg`);
  assert.equal(
    contextImageUrl("https://cdn.example.com/t_thumb/custom.webp", origin),
    "https://cdn.example.com/t_thumb/custom.webp",
  );
  assert.equal(
    contextImageUrl("/_next/image?url=javascript%3Aalert(1)", origin),
    null,
  );
  assert.equal(contextImageUrl("/_next/image?w=256", origin), null);
});

test("a comment's menu opens and copies the comment's own page", async () => {
  const menu = await readFile(
    path.join(
      process.cwd(),
      "src/features/context-menu/components/site-context-menu.tsx",
    ),
    "utf8",
  );
  // The page's address, from the comment's public id: never the item's
  // address with an anchor, which the menu used to copy.
  assert.match(
    menu,
    /const page = new URL\(\s*commentHref\(lang, scope\.id\.slice\("comment-"\.length\)\),\s*location\.origin,?\s*\);/,
  );
  assert.match(
    menu,
    /id: "comment-link",[\s\S]{0,240}run: \(\) => copy\(page\.href\)/,
  );
  assert.doesNotMatch(menu, /url\.hash = scope\.id/);
  // "Abrir comentário" in the three languages, offered unless the reader is
  // on that page already or on its link.
  assert.match(
    menu,
    /comment: text\("Abrir comentário", "Open comment", "Abrir comentario"\)/,
  );
  assert.match(
    menu,
    /if \(!links\.has\(page\.href\) && page\.pathname !== location\.pathname\)\s*actions\.push\(\{\s*id: "comment-open",/,
  );
});

test("context navigation rejects executable and local browser URLs", () => {
  for (const href of [
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///secret",
    "blob:https://uloggd.com/private",
    "mailto:person@example.com",
    "https://[",
  ])
    assert.equal(contextLink(href, "https://uloggd.com"), null);
});

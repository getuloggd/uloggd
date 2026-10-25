import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { ConnectionCard } from "@/features/connections/components/connection-card";
import type { ConnectionPerson } from "@/features/connections/types";
import { IdentityBlock } from "@/features/profile/components/layout/blocks/identity-block";
import type { BlockViewProps } from "@/features/profile/components/layout/block-types";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import { createBlock } from "@/features/profile/layout/layout-blocks";
import { detailsOverLimit } from "@/features/settings/components/profile-settings-panel";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

/**
 * The bio and the thought as rich text (docs/architecture/rich-text.md,
 * phase 3): written in the compact field, drawn by `RichText` on the
 * profile, as words wherever Markdown cannot be drawn (the connection card,
 * a link preview, the share cards).
 */

const read = (file: string) =>
  readFile(path.join(process.cwd(), file), "utf8").then((text) =>
    text.replaceAll("\r\n", "\n"),
  );

const PANEL = "src/features/settings/components/profile-settings-panel.tsx";

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

/** The server's drawing, inside the app router the follow buttons read. */
const draw = (element: ReactElement) =>
  renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, element),
  ).replace(/<!-- -->/g, "");

test("the settings form counts the bio and the thought as the save does", () => {
  const fields = { displayName: "", pronouns: "", bio: "", thought: "" };
  // An emoji is one code point to the route and the database, two UTF-16
  // units to `.length`: a bio of 500 was refused here as 1000.
  assert.equal(detailsOverLimit({ ...fields, bio: "😀".repeat(500) }), false);
  assert.equal(detailsOverLimit({ ...fields, bio: "😀".repeat(501) }), true);
  assert.equal(
    detailsOverLimit({ ...fields, thought: "😀".repeat(100) }),
    false,
  );
  assert.equal(
    detailsOverLimit({ ...fields, thought: "😀".repeat(101) }),
    true,
  );
  // Counted after trimming, as `update_profile_settings` counts.
  assert.equal(
    detailsOverLimit({ ...fields, bio: `  ${"a".repeat(500)}\n\n` }),
    false,
  );
  // The thought is one line.
  assert.equal(detailsOverLimit({ ...fields, thought: "um\ndois" }), true);
});

test("the bio and the thought are compact fields drawn from the draft", async () => {
  const panel = await read(PANEL);
  // A field's element, from its tag to the line that closes it.
  const field = (name: string) => {
    const at = panel.search(
      new RegExp(`<CompactField\\s+id="profile-${name}"`),
    );
    assert.ok(at >= 0, `the ${name} is not a compact field`);
    return panel.slice(at, panel.indexOf("\n          />", at));
  };
  const thought = field("thought");
  assert.match(thought, /name="thought"/);
  assert.match(thought, /value=\{draft\.thought\}/);
  assert.match(thought, /dialect="thought"/);
  // No `onSubmit`: Enter submits the settings form through its first submit
  // button ("Salvar perfil"), so the submit event names its submitter.
  assert.doesNotMatch(thought, /onSubmit=/);
  // The hint still describes the field.
  assert.match(thought, /describedBy="profile-thought-hint"/);
  assert.match(thought, /id="profile-thought-hint"/);
  const bio = field("bio");
  assert.match(bio, /name="bio"/);
  assert.match(bio, /value=\{draft\.bio\}/);
  assert.match(bio, /dialect="bio"/);
  // "Reverter" sets the draft: the form's native reset would leave a rich
  // text field as it was.
  assert.doesNotMatch(panel, /\.reset\(\)/);
  assert.doesNotMatch(panel, /defaultValue=/);
  assert.doesNotMatch(panel, /<textarea\b/);
  assert.match(panel, /setDraft\(savedDetails\(profile\)\)/);
});

function bundle(profile: Record<string, unknown>): ProfileBundle {
  return {
    profile: {
      id: "p1",
      username: "ana",
      created_at: "2026-01-01T00:00:00Z",
      ...profile,
    },
    summary: { followers: 1, following: 2, follows_viewer: false },
    social: { recent_mutual: [] },
    isOwner: false,
    viewerId: null,
  } as unknown as ProfileBundle;
}

function identity(variant: "hero" | "card", profile: Record<string, unknown>) {
  const block = createBlock(
    "identity",
    "identity",
  ) as BlockViewProps<"identity">["block"];
  return draw(
    createElement(IdentityBlock, {
      block: {
        ...block,
        config: {
          ...block.config,
          variant,
          banner: false,
          bio: true,
          social: false,
          connections: false,
        },
      },
      bundle: bundle(profile),
      lang: "pt-BR",
      placement: { fullWidth: true, pageBanner: false },
    } as unknown as BlockViewProps<"identity">),
  );
}

test("the profile draws the bio and the thought as rich text", async () => {
  await loadRichText();
  const profile = {
    thought: "Zerando **tudo** com @bia",
    bio: "Gosto de *RPG*.\n\nE de **ação**.",
  };
  for (const variant of ["hero", "card"] as const) {
    const html = identity(variant, profile);
    assert.doesNotMatch(html, /\*\*|\*RPG\*/, variant);
    assert.match(html, /<strong[^>]*>tudo<\/strong>/, variant);
    assert.match(html, /<em[^>]*>RPG<\/em>/, variant);
    assert.match(html, /href="\/pt-BR\/u\/bia"/, variant);
    // Two paragraphs, as written: no `pre-line` turning a line into two.
    assert.match(html, /<p>Gosto de <em[^>]*>RPG<\/em>\.<\/p>/, variant);
    assert.doesNotMatch(html, /whitespace-pre-line/, variant);
  }
  const hero = identity("hero", profile);
  // The bubble's look is in its markup now: the stylesheet's rule for its
  // paragraph skips a rich text (`data-rich-text`).
  const bubble =
    /<div class="profile-thought-bubble[^"]*"><div ([^>]*)>/.exec(hero)?.[1] ??
    "";
  assert.match(bubble, /data-rich-text=""/);
  for (const look of [
    "text-11",
    "leading-[1.45]",
    "font-[520]",
    "text-balance",
    "wrap-anywhere",
  ])
    assert.ok(bubble.split(/[\s"]/).includes(look), `the bubble lost ${look}`);
  // The bio keeps its class, and with it its size, colour and width.
  assert.match(
    hero,
    /<div[^>]*class="[^"]*\bprofile-bio\b[^"]*"[^>]*data-rich-text=""|<div[^>]*data-rich-text=""[^>]*class="[^"]*\bprofile-bio\b/,
  );
});

const person = (bio: string | null, bio_text?: string | null) =>
  ({
    id: "p2",
    username: "bia",
    display_name: "Bia",
    bio,
    ...(bio_text === undefined ? {} : { bio_text }),
    avatar_url: null,
    verified: false,
  }) satisfies ConnectionPerson;

test("a connection card shows the bio's words, with no link inside its link", () => {
  const bio = "**Zerando** _tudo_ com @ana";
  const html = draw(
    createElement(ConnectionCard, {
      person: person(bio, markdownPlainText(bio, "bio")),
      lang: "pt-BR",
    }),
  );
  assert.match(html, /<p>Zerando tudo com @ana<\/p>/);
  assert.doesNotMatch(html, /\*\*|_tudo_/);
  // The card's own link, and nothing else that navigates.
  assert.equal(html.match(/<a\b/g)?.length, 1);
  // A reader that does not answer `bio_text` (a replica on the build before
  // it) shows no bio rather than its Markdown.
  const older = draw(
    createElement(ConnectionCard, { person: person(bio), lang: "pt-BR" }),
  );
  assert.doesNotMatch(older, /Zerando/);
});

test("link previews and share cards read the bio as words", async () => {
  const page = await read("src/app/[lang]/(platform)/u/[username]/page.tsx");
  // The page's description and the JSON-LD Person's.
  assert.match(
    page,
    /const description =\s*Array\.from\(markdownPlainText\(profile\.bio, "bio"\)\)\.slice\(0, 180\)/,
  );
  assert.match(
    page,
    /description: markdownPlainText\(profile\.bio, "bio"\) \|\| undefined/,
  );
  for (const file of [
    "src/app/[lang]/(platform)/u/[username]/opengraph-image.tsx",
    "src/server/seo/og-workspace-card.tsx",
  ])
    assert.match(
      await read(file),
      /body: clamp\(markdownPlainText\(profile\.bio, "bio"\), 130\)/,
      file,
    );
  // No reader of the profile's text passes the bio on as written.
  for (const file of [
    "src/app/[lang]/(platform)/u/[username]/page.tsx",
    "src/app/[lang]/(platform)/u/[username]/opengraph-image.tsx",
    "src/server/seo/og-workspace-card.tsx",
  ]) {
    const source = await read(file);
    assert.doesNotMatch(
      source,
      /profile\.bio\?\.slice|clamp\(profile\.bio|description: profile\.bio/,
      file,
    );
  }
  // What they get: the words, without a marker.
  assert.equal(
    markdownPlainText("**Zerando** _tudo_ com @ana\n\nE *mais*.", "bio"),
    "Zerando tudo com @ana E mais.",
  );
});

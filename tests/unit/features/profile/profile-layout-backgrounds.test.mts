import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import { createBlock } from "@/features/profile/layout/layout-blocks.ts";
import {
  BLOCK_STYLE_ADDITIONS,
  DEFAULT_BACKGROUND,
  imageSourceKey,
  type LayoutBackground,
} from "@/features/profile/layout/profile-layout.ts";
import { readStoredLayout } from "@/features/profile/layout/layout-validation.ts";
import {
  imageSourceRequest,
  layoutBackgrounds,
  resolveLayoutBackgrounds,
  shapeImageSource,
  type ProfileBundle,
  type ResolvedImage,
} from "@/features/profile/layout/block-data.ts";
import { updateBlockStyle } from "@/features/profile/layout/layout-operations.ts";
import {
  LayoutBlockFrame,
  LayoutPage,
  LayoutSection,
  backgroundStyle,
  backgroundTone,
  blockFrameClass,
  blockFrameStyle,
  blockPlacement,
  layoutOwnsPageBanner,
} from "@/features/profile/components/layout/layout-grid.tsx";

/**
 * Backgrounds and frames on the page: how a section's and a block's
 * background becomes inline style and a tone, what a block frame carries,
 * the reads behind image sources, and where the page banner goes once a
 * canvas that came first is gone. Pure pieces, rendered to static markup.
 */

const PROFILE_ID = "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";

const bundle = (overrides: Partial<ProfileBundle> = {}): ProfileBundle =>
  ({
    profile: { id: PROFILE_ID, username: "ana" },
    summary: {},
    social: {},
    standing: null,
    mineralCount: 0,
    viewerId: null,
    isOwner: false,
    viewerBlocked: false,
    blockedByTarget: false,
    interactionBlocked: false,
    ...overrides,
  }) as ProfileBundle;

const resolved = (overrides: Partial<ResolvedImage> = {}): ResolvedImage => ({
  source: { kind: "media", id: "MediaOne1" },
  url: "https://media.test/one.webp",
  width: 1200,
  height: 600,
  alt: "Minha foto",
  href: null,
  veiled: false,
  sensitive: false,
  ...overrides,
});

test("backgrounds become inline style: resolved image, fit, position and dim", () => {
  const media = { kind: "media", id: "MediaOne1" } as const;
  const background: LayoutBackground = {
    media,
    fit: "contain",
    position: "top",
    dim: 40,
    tone: "auto",
  };
  const images = new Map([[imageSourceKey(media), resolved()]]);
  assert.deepEqual(backgroundStyle(background, images), {
    backgroundImage:
      'linear-gradient(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.4)), url("https://media.test/one.webp")',
    backgroundSize: "contain",
    backgroundPosition: "top",
    backgroundRepeat: "no-repeat",
  });
  // No dim: the image alone. Unresolved, waiting for a picture or none at
  // all: nothing.
  assert.equal(
    backgroundStyle({ ...background, dim: 0 }, images)?.backgroundImage,
    'url("https://media.test/one.webp")',
  );
  assert.equal(backgroundStyle(background), undefined);
  assert.equal(backgroundStyle(null), undefined);
  assert.equal(backgroundStyle({ ...background, media: null }), undefined);
  // A quote in a URL cannot end the url().
  const tricky = new Map([
    [imageSourceKey(media), resolved({ url: 'https://x/a")b.webp' })],
  ]);
  assert.equal(
    backgroundStyle({ ...background, dim: 0 }, tricky)?.backgroundImage,
    'url("https://x/a%22)b.webp")',
  );
  // Nor a form feed, which CSS reads as a newline: before, it ended the
  // string in the server-rendered style attribute and the rest of the URL
  // became declarations (a fixed overlay over the page).
  const formFeed = new Map([
    [
      imageSourceKey(media),
      resolved({
        url: "https://images.igdb.com/a.jpg\f);position:fixed;inset:0",
      }),
    ],
  ]);
  const fedStyle = backgroundStyle({ ...background, dim: 0 }, formFeed);
  assert.equal(
    fedStyle?.backgroundImage,
    'url("https://images.igdb.com/a.jpg%0C);position:fixed;inset:0")',
  );
  const fedHtml = renderToStaticMarkup(
    h(LayoutSection, {
      section: { gap: "md", valign: "start", surface: "none", background },
      images: formFeed,
    }),
  );
  assert.match(fedHtml, /a\.jpg%0C\);position:fixed;inset:0&quot;\)/);
  assert.doesNotMatch(fedHtml, /[\u0000-\u001f\u007f]/);
  // A URL that is not https, or a path on the site, draws no image: nothing,
  // as if the read had not resolved it.
  for (const url of ["javascript:alert(1)", "http://x/a.webp", "//x/a.webp"])
    assert.equal(
      backgroundStyle(
        background,
        new Map([[imageSourceKey(media), resolved({ url })]]),
      ),
      undefined,
      url,
    );
  // The page itself has no background to draw (the owner's decision of
  // 2026-10-19): its container is only the query container.
  const pageHtml = renderToStaticMarkup(
    h(LayoutPage, { page: { width: "standard", density: "compact" } }),
  );
  assert.doesNotMatch(pageHtml, /background-image|data-tone|style=/);
  assert.match(pageHtml, /^<div class="@container\/profile min-w-0">/);
  // On the section and the block frame.
  const sectionHtml = renderToStaticMarkup(
    h(LayoutSection, {
      section: { gap: "md", valign: "start", surface: "none", background },
      images,
    }),
  );
  assert.match(sectionHtml, /background-image:linear-gradient/);
  assert.match(sectionHtml, /rounded-12 p-4/);
  const style = { ...createBlock("heading", "h").style, background };
  assert.deepEqual(blockFrameStyle(style, images), {
    backgroundImage:
      'linear-gradient(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.4)), url("https://media.test/one.webp")',
    backgroundSize: "contain",
    backgroundPosition: "top",
    backgroundRepeat: "no-repeat",
  });
  assert.equal(blockFrameStyle(createBlock("heading", "h").style), undefined);
  // A frame waiting for its picture makes no room for one either.
  const waiting = { ...background, media: null };
  assert.doesNotMatch(
    renderToStaticMarkup(
      h(LayoutSection, {
        section: {
          gap: "md",
          valign: "start",
          surface: "none",
          background: waiting,
        },
      }),
    ),
    /rounded-12 p-4/,
  );
});

test("a block frame carries its corners, border, shadow and makes room for a background", () => {
  const all = { mobile: true, tablet: true, desktop: true };
  const base = {
    surface: "none" as const,
    padding: "none" as const,
    align: "start" as const,
    height: "auto" as const,
    ...BLOCK_STYLE_ADDITIONS,
  };
  assert.equal(blockFrameClass(base, all), "@container/block min-w-0");
  const dressed = blockFrameClass(
    { ...base, radius: "lg", border: "strong", shadow: "md" },
    all,
  ).split(" ");
  for (const token of ["rounded-16", "border", "border-line-strong"])
    assert.ok(dressed.includes(token), token);
  assert.ok(dressed.some((token) => token.startsWith("shadow-[")));
  // A radius replaces the panel's own corners; "none" keeps them.
  const panel = { ...base, surface: "panel" as const };
  assert.ok(blockFrameClass(panel, all).split(" ").includes("rounded-12"));
  const sharp = blockFrameClass({ ...panel, radius: "sm" }, all).split(" ");
  assert.ok(sharp.includes("rounded-6") && !sharp.includes("rounded-12"));
  // A strong border on a panel wins over the panel's subtle one.
  const strong = blockFrameClass({ ...panel, border: "strong" }, all).split(
    " ",
  );
  assert.ok(
    strong.includes("border-line-strong") && !strong.includes("border-line"),
  );
  // A background picture with no padding gets the small padding.
  const background: LayoutBackground = {
    media: { kind: "cover", slug: "hades" },
    fit: "cover",
    position: "center",
    dim: 0,
    tone: "auto",
  };
  assert.ok(
    blockFrameClass({ ...base, background }, all)
      .split(" ")
      .includes("p-3"),
  );
  assert.ok(
    !blockFrameClass({ ...base, background, padding: "lg" }, all)
      .split(" ")
      .includes("p-3"),
  );
  // And the style operation feeds the same fields.
  const styled = updateBlockStyle(defaultLayout(), "shortcuts", {
    shadow: "lg",
  });
  assert.ok(styled.ok);
});

test("a header left first by a stripped canvas owns the page banner again", () => {
  // A profile that opened with a canvas reads without it (the upgrade in
  // layout-validation.ts), so its hero header is the first block of the
  // first section and the page is pulled up under the site header, as the
  // default layout is.
  const stored = JSON.parse(JSON.stringify(defaultLayout()));
  stored.sections.unshift({
    kind: "canvas",
    id: "firstcanvas",
    aspect: 0.5,
    phone: "scale",
    background: null,
    elements: [],
  });
  const read = readStoredLayout(stored);
  assert.ok(read);
  assert.equal(layoutOwnsPageBanner(read), true);
  assert.deepEqual(blockPlacement(read, "identity"), {
    fullWidth: true,
    pageBanner: true,
  });
});

test("image sources read what they need and resolve only the owner's", async () => {
  const owner = bundle({
    layoutMedia: {
      MediaOne1: { url: "https://media.test/one.webp", width: 10, height: 5 },
    },
  });
  // A layout media needs no read: the layout read answered it.
  assert.equal(
    imageSourceRequest({ kind: "media", id: "MediaOne1" }, owner),
    null,
  );
  assert.deepEqual(
    shapeImageSource(
      { kind: "media", id: "MediaOne1" },
      undefined,
      owner,
      "Eu",
    ),
    resolved({ alt: "Eu", width: 10, height: 5 }),
  );
  // One the read did not name resolves to nothing.
  assert.equal(
    shapeImageSource({ kind: "media", id: "Unknown99" }, undefined, owner),
    null,
  );
  assert.equal(imageSourceRequest(null, owner), null);
  // A cover asks the catalogue for the slug, with the owner's custom covers.
  const cover = imageSourceRequest({ kind: "cover", slug: "celeste" }, owner);
  assert.deepEqual(cover, {
    path: `/api/igdb/games?slugs=celeste&coverOwner=${PROFILE_ID}`,
    base: "site",
    optional: true,
  });
  const game = {
    results: [
      { slug: "celeste", name: "Celeste", coverUrl: "https://igdb/c.jpg" },
    ],
  };
  const shaped = shapeImageSource(
    { kind: "cover", slug: "celeste" },
    game,
    owner,
  );
  assert.equal(shaped?.url, "https://igdb/c.jpg");
  assert.equal(shaped?.alt, "Celeste");
  assert.equal(shaped?.href, "/game/celeste");
  assert.equal(
    shapeImageSource({ kind: "cover", slug: "other" }, game, owner),
    null,
  );
  // A screenshot is the owner's or nothing, and keeps its page and its veil.
  const shot = imageSourceRequest(
    { kind: "screenshot", id: "AbCdEf123" },
    owner,
  );
  assert.equal(shot?.path, "/screenshots/AbCdEf123");
  assert.equal(shot?.optional, true);
  const theirs = { data: { profile_id: "someone", image_url: "x.png" } };
  assert.equal(
    shapeImageSource({ kind: "screenshot", id: "AbCdEf123" }, theirs, owner),
    null,
  );
});

test("the document's backgrounds are found everywhere and resolved once", async () => {
  const media = { kind: "media", id: "MediaOne1" } as const;
  const cover = { kind: "cover", slug: "celeste" } as const;
  const background = (
    source: typeof media | typeof cover,
  ): LayoutBackground => ({
    media: source,
    fit: "cover",
    position: "center",
    dim: 0,
    tone: "auto",
  });
  const layout = defaultLayout();
  layout.sections[0].columns[0].blocks[1].style.background = background(media);
  layout.sections[1].background = background(cover);
  layout.sections[1].columns[0].blocks[2].style.background = background(cover);
  // In document order: each section, then its blocks.
  const found = layoutBackgrounds(layout).map((entry) => entry.key);
  assert.deepEqual(found, [
    "media:MediaOne1",
    "cover:celeste",
    "cover:celeste",
  ]);
  const reads: string[] = [];
  const resolvedMap = await resolveLayoutBackgrounds(
    layout,
    bundle({ layoutMedia: { MediaOne1: { url: "u", width: 1, height: 1 } } }),
    async (request) => {
      reads.push(request.path);
      return {
        results: [{ slug: "celeste", name: "Celeste", coverUrl: "c.jpg" }],
      };
    },
  );
  // The cover was read once for its two uses; the media needed no read.
  assert.equal(reads.length, 1);
  assert.equal(resolvedMap.get("cover:celeste")?.url, "c.jpg");
  assert.equal(resolvedMap.get("media:MediaOne1")?.url, "u");
  // A read that fails leaves that background out, not the page.
  const failed = await resolveLayoutBackgrounds(layout, bundle(), async () => {
    throw new Error("down");
  });
  assert.equal(failed.size, 0);
});

test("a background's tone: the owner's choice, or how dark the picture is", () => {
  const media = { kind: "media", id: "MediaOne1" } as const;
  const images = new Map([[imageSourceKey(media), resolved()]]);
  const picture: LayoutBackground = { ...DEFAULT_BACKGROUND, media, dim: 50 };
  assert.equal(backgroundTone(null), null);
  // A picture darkened by half or more is dark.
  assert.equal(backgroundTone(picture, images), "dark");
  assert.equal(backgroundTone({ ...picture, dim: 80 }, images), "dark");
  // Less than half says nothing about the picture: the theme stays.
  assert.equal(backgroundTone({ ...picture, dim: 40 }, images), null);
  assert.equal(backgroundTone({ ...picture, dim: 0 }, images), null);
  // An image the read did not resolve is not drawn, so it decides nothing.
  assert.equal(backgroundTone(picture), null);
  // The owner's choice wins over the arithmetic...
  assert.equal(
    backgroundTone({ ...picture, dim: 0, tone: "dark" }, images),
    "dark",
  );
  assert.equal(backgroundTone({ ...picture, tone: "light" }, images), "light");
  // ...but a background that draws nothing (one waiting for its picture,
  // or one the read did not resolve) has no tone to impose.
  assert.equal(backgroundTone({ ...DEFAULT_BACKGROUND, tone: "dark" }), null);
  assert.equal(
    backgroundTone({ ...DEFAULT_BACKGROUND, media, tone: "dark" }),
    null,
  );
});

test("a toned frame scopes its theme and reads its text colour again", () => {
  const media = { kind: "media", id: "MediaOne1" } as const;
  const images = new Map([[imageSourceKey(media), resolved()]]);
  const dark: LayoutBackground = { ...DEFAULT_BACKGROUND, media, dim: 60 };
  const light: LayoutBackground = {
    ...DEFAULT_BACKGROUND,
    media,
    tone: "light",
  };
  const toned = (html: string, tone: string) => {
    assert.match(html, new RegExp(`^<[a-z]+ [^>]*data-tone="${tone}"`), html);
    assert.match(html, /^<[^>]*class="[^"]*\btext-fg\b/, html);
  };
  const section = { gap: "md", valign: "start", surface: "none" } as const;
  toned(
    renderToStaticMarkup(
      h(LayoutSection, { section: { ...section, background: light }, images }),
    ),
    "light",
  );
  assert.doesNotMatch(
    renderToStaticMarkup(
      h(LayoutSection, { section: { ...section, background: null } }),
    ),
    /data-tone/,
  );
  toned(
    renderToStaticMarkup(
      h(LayoutSection, { section: { ...section, background: dark }, images }),
    ),
    "dark",
  );
  // A section waiting for its picture draws nothing and keeps the theme.
  assert.doesNotMatch(
    renderToStaticMarkup(
      h(LayoutSection, {
        section: { ...section, background: { ...dark, media: null } },
        images,
      }),
    ),
    /data-tone|background-image/,
  );
  const block = createBlock("heading", "h");
  const framed = renderToStaticMarkup(
    h(LayoutBlockFrame, {
      block: { ...block, style: { ...block.style, background: light } },
      images,
    }),
  );
  toned(framed, "light");
  // No colour of the owner's anywhere on the frame.
  assert.doesNotMatch(framed, /[;"]color:/);
});

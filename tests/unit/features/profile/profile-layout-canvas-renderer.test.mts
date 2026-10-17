import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  createBlock,
  type CanvasElement,
  type CanvasSection,
  type ElementOf,
} from "@/features/profile/layout/layout-blocks.ts";
import { createElement } from "@/features/profile/layout/layout-canvas.ts";
import {
  BLOCK_STYLE_ADDITIONS,
  DEFAULT_BACKGROUND,
  imageSourceKey,
  type LayoutBackground,
} from "@/features/profile/layout/profile-layout.ts";
import {
  ELEMENT_DATA,
  elementIsEmpty,
  elementRequests,
  imageSourceRequest,
  layoutBackgrounds,
  loadElementData,
  resolveLayoutBackgrounds,
  shapeElementData,
  shapeImageSource,
  type ProfileBundle,
  type ResolvedImage,
} from "@/features/profile/layout/block-data.ts";
import {
  addCanvasSection,
  addElement,
} from "@/features/profile/layout/canvas-operations.ts";
import { updateBlockStyle } from "@/features/profile/layout/layout-operations.ts";
import {
  CanvasElementFrame,
  LayoutBlockFrame,
  LayoutCanvas,
  LayoutPage,
  LayoutSection,
  backgroundStyle,
  backgroundTone,
  blockFrameClass,
  blockFrameStyle,
  blockPlacement,
  canvasElementClass,
  canvasElementStyle,
  layoutCanvasClass,
  layoutOwnsPageBanner,
} from "@/features/profile/components/layout/layout-grid.tsx";
import {
  ImageElement,
  ShapeElement,
  TextElement,
} from "@/features/profile/components/layout/canvas-elements.tsx";
import { CanvasSkeleton } from "@/features/profile/components/layout/block-skeletons.tsx";
import { ProfileSkeleton } from "@/features/profile/components/profile-skeleton.tsx";

/**
 * The canvas on the page: which classes and variables a canvas and its
 * elements become, what each element kind draws (order, alt, percentages,
 * the phone's stacked column), how backgrounds become inline style, and the
 * reads behind image sources. Pure pieces, rendered to static markup.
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

function canvasWith(
  elements: CanvasElement[],
  settings: Partial<
    Pick<CanvasSection, "aspect" | "phone" | "background">
  > = {},
): CanvasSection {
  return {
    kind: "canvas",
    id: "canvasone",
    aspect: 0.5,
    phone: "scale",
    background: null,
    ...settings,
    elements,
  };
}

const shape = (id: string, box = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }) =>
  createElement("shape", id, 0.5, { box });

const image = (id: string): ElementOf<"image"> => ({
  ...createElement("image", id, 0.5, {
    box: { x: 0, y: 0, w: 0.5, h: 0.25 },
    config: { source: { kind: "media", id: "MediaOne1" }, alt: "Minha foto" },
  }),
});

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

test("a canvas is a box of its aspect, a container of its own, stacked on phones when asked", () => {
  const scaled = canvasWith([]);
  const html = renderToStaticMarkup(h(LayoutCanvas, { section: scaled }));
  assert.match(html, /data-layout-canvas=""/);
  assert.match(html, /data-layout-section=""/);
  assert.match(html, /--canvas-aspect:1 \/ 0\.5/);
  const classes = layoutCanvasClass(scaled).split(" ");
  for (const token of [
    "@container/canvas",
    "relative",
    "aspect-(--canvas-aspect)",
    "overflow-hidden",
  ])
    assert.ok(classes.includes(token), token);
  assert.ok(!classes.some((token) => token.startsWith("@max-3xl")));
  const stacked = layoutCanvasClass({ phone: "stack" }).split(" ");
  for (const token of [
    "@max-3xl/profile:flex",
    "@max-3xl/profile:flex-col",
    "@max-3xl/profile:aspect-auto",
  ])
    assert.ok(stacked.includes(token), token);
});

test("an element is placed by percentages of the canvas, rotated and faded by its own values", () => {
  const element: CanvasElement = {
    ...shape("shapeone", { x: 0.25, y: 0.125, w: 0.5, h: 0.25 }),
    rotation: -15,
    opacity: 0.6,
  };
  const style = canvasElementStyle(element, 0.5) as Record<string, unknown>;
  // y and h are over the aspect: a canvas 0.5 tall makes 0.125 a quarter.
  assert.deepEqual(style, {
    "--el-x": "25%",
    "--el-y": "25%",
    "--el-w": "50%",
    "--el-h": "50%",
    "--el-r": "-15deg",
    // Its size at the reference width (1000px, in rem): what texts and
    // blocks are set in.
    "--el-bw": "31.25rem",
    "--el-bh": "15.625rem",
    "--el-a": "0.5 / 0.25",
    opacity: 0.6,
  });
  // A picture's own proportions, for the stacked column, and its place there.
  const stacked = canvasElementStyle(element, 0.5, {
    natural: { width: 400, height: 800 },
    order: 2,
  }) as Record<string, unknown>;
  assert.equal(stacked["--el-a"], "400 / 800");
  assert.equal(stacked["--el-ar"], 0.5);
  assert.equal(stacked["--el-o"], 2);
  // Opaque elements carry no opacity at all.
  assert.equal("opacity" in canvasElementStyle(shape("x"), 0.5), false);
  const classes = canvasElementClass(element, "scale").split(" ");
  for (const token of [
    "absolute",
    "left-(--el-x)",
    "top-(--el-y)",
    "w-(--el-w)",
    "h-(--el-h)",
    "rotate-(--el-r)",
  ])
    assert.ok(classes.includes(token), token);
  assert.equal(
    classes.some((token) => token.startsWith("@max-3xl")),
    false,
  );
  const html = renderToStaticMarkup(
    h(CanvasElementFrame, { element, aspect: 0.5, phone: "scale" }, "x"),
  );
  assert.match(html, /data-layout-element="shape"/);
  assert.match(html, /--el-x:25%/);
  assert.match(html, /opacity:0\.6/);
});

test("per-device visibility and the phone's stacked column", () => {
  const hidden = {
    ...shape("shapeone"),
    visibility: { mobile: false, tablet: true, desktop: true },
  };
  const classes = canvasElementClass(hidden, "scale").split(" ");
  assert.ok(classes.includes("hidden"));
  assert.ok(classes.includes("@3xl/profile:block"));
  // Stacked: a shape is left out below a tablet, the rest become static and
  // full width; an image keeps its box's shape, the others their own height.
  assert.ok(
    canvasElementClass(shape("s"), "stack")
      .split(" ")
      .includes("@max-3xl/profile:hidden"),
  );
  const stackedImage = canvasElementClass(image("i"), "stack").split(" ");
  for (const token of [
    "@max-3xl/profile:static",
    "@max-3xl/profile:w-full",
    "@max-3xl/profile:rotate-none",
    "@max-3xl/profile:aspect-(--el-a)",
  ])
    assert.ok(stackedImage.includes(token), token);
  const text = createElement("text", "t", 0.5);
  const stackedText = canvasElementClass(text, "stack").split(" ");
  assert.ok(stackedText.includes("@max-3xl/profile:h-auto"));
  assert.ok(!stackedText.includes("@max-3xl/profile:aspect-(--el-a)"));
});

test("elements draw in their order: images with alt, text as text, shapes hidden from readers", () => {
  const section = canvasWith([
    image("imageone"),
    createElement("text", "textone", 0.5, {
      config: { text: "Olá\nmundo", size: 0.05 },
    }),
    shape("shapeone"),
  ]);
  const html = renderToStaticMarkup(
    h(
      LayoutCanvas,
      { section },
      ...section.elements.map((element) => {
        const frame = {
          element,
          aspect: section.aspect,
          phone: section.phone,
          key: element.id,
        };
        if (element.type === "image")
          return h(
            CanvasElementFrame,
            frame,
            h(ImageElement, { element, data: resolved(), lang: "pt-BR" }),
          );
        if (element.type === "text")
          return h(
            CanvasElementFrame,
            frame,
            h(TextElement, { element, data: element.config.text }),
          );
        if (element.type === "shape")
          return h(
            CanvasElementFrame,
            { ...frame, "aria-hidden": true },
            h(ShapeElement, { element }),
          );
        return null;
      }),
    ),
  );
  const order = [
    html.indexOf('data-layout-element="image"'),
    html.indexOf('data-layout-element="text"'),
    html.indexOf('data-layout-element="shape"'),
  ];
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
    "array order is DOM order",
  );
  assert.match(html, /alt="Minha foto"/);
  assert.match(html, /src="https:\/\/media\.test\/one\.webp"/);
  // The words are text, with their line break kept, in the theme's colour
  // (there is no other), set at the reference width (a fraction of 1000px,
  // written as 62.5rem) in a box scaled with the canvas and in the site's
  // own face, with no floor that would break the picture's proportions.
  assert.match(html, /<p[^>]*>Olá\nmundo<\/p>/);
  const words = /<p[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(words, /class="[^"]*\btext-fg\b/);
  assert.doesNotMatch(words, /color:|data-tone/);
  assert.match(html, /--el-s:0\.05/);
  assert.match(words, /text-\[length:calc\(var\(--el-s\)\*62\.5rem\)\]/);
  assert.doesNotMatch(words, /max\(12px/);
  const wrapper = /<div class="([^"]*)"><p/.exec(html)?.[1] ?? "";
  for (const token of [
    "w-(--el-bw)",
    "origin-top-left",
    "[scale:tan(atan2(100cqw,62.5rem))]",
    "[--interface-font-family:var(--font-inter),sans-serif]",
    "font-(family-name:--interface-font-family)",
  ])
    assert.ok(wrapper.split(" ").includes(token), token);
  assert.match(html, /data-layout-element="shape"[^>]*aria-hidden="true"/);
  // No markup from the document reached the page.
  assert.doesNotMatch(html, /<script/);
});

test("an image element links to its page when it has one and veils a spoiler", () => {
  const element = image("imageone");
  const plain = renderToStaticMarkup(
    h(ImageElement, { element, data: resolved(), lang: "en" }),
  );
  assert.doesNotMatch(plain, /<a /);
  assert.match(plain, /object-cover/);
  const linked = renderToStaticMarkup(
    h(ImageElement, {
      element: { ...element, config: { ...element.config, fit: "contain" } },
      data: resolved({ href: "/shot/AbCdEf123", veiled: true }),
      lang: "en",
    }),
  );
  assert.match(linked, /<a [^>]*href="\/en\/shot\/AbCdEf123"/);
  assert.match(linked, /object-contain/);
  // The shared veil: the picture blurred under a pill saying why.
  assert.match(linked, /blur-xl/);
  assert.match(linked, /data-veil="spoiler"/);
  assert.match(linked, /Spoiler/);
});

test("shapes: a rectangle, a circle and a line from the owner's colours", () => {
  const rect = renderToStaticMarkup(
    h(ShapeElement, {
      element: createElement("shape", "r", 0.5, {
        config: {
          fill: "#112233",
          stroke: "#ffffff",
          strokeWidth: 2,
          radius: "lg",
        },
      }),
    }),
  );
  assert.match(rect, /background-color:#112233/);
  assert.match(rect, /border:2px solid #ffffff/);
  assert.match(rect, /rounded-16/);
  const circle = renderToStaticMarkup(
    h(ShapeElement, {
      element: createElement("shape", "c", 0.5, {
        config: { shape: "circle" },
      }),
    }),
  );
  assert.match(circle, /rounded-full/);
  // A line is as thick as its thickness, a fraction of the canvas width
  // (never under a pixel), in its own colour.
  const line = renderToStaticMarkup(
    h(ShapeElement, {
      element: createElement("shape", "l", 0.5, {
        config: { shape: "line", stroke: "#abcdef", thickness: 0.004 },
      }),
    }),
  );
  assert.match(line, /--line-t:0\.004/);
  assert.match(line, /h-\[max\(1px,calc\(var\(--line-t\)\*100cqw\)\)\]/);
  assert.match(line, /background-color:#abcdef/);
  // One saved before thickness existed keeps its pixels at the reference width.
  const legacy = renderToStaticMarkup(
    h(ShapeElement, {
      element: createElement("shape", "l", 0.5, {
        config: { shape: "line", stroke: "#abcdef", strokeWidth: 3 },
      }),
    }),
  );
  assert.match(legacy, /--line-t:0\.003/);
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
  // On the page, the section and the block frame.
  const page = {
    width: "standard" as const,
    density: "compact" as const,
    background,
  };
  const pageHtml = renderToStaticMarkup(h(LayoutPage, { page, images }));
  assert.match(pageHtml, /background-image:linear-gradient/);
  assert.doesNotMatch(pageHtml, /background-color/);
  assert.match(pageHtml, /px-\[var\(--profile-page-gutter,0px\)\]/);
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

test("a canvas first in the layout owns no page banner, and embedded blocks have no column", () => {
  const added = addCanvasSection(defaultLayout(), { index: 0 });
  assert.ok(added.ok);
  if (!added.ok) return;
  assert.equal(layoutOwnsPageBanner(added.layout), false);
  assert.deepEqual(blockPlacement(added.layout, "identity"), {
    fullWidth: true,
    pageBanner: false,
  });
  const embedded = addElement(added.layout, added.focus!, {
    type: "block",
    block: "heading",
  });
  assert.ok(embedded.ok);
  if (!embedded.ok) return;
  const canvas = embedded.layout.sections[0];
  if (canvas.kind !== "canvas") return assert.fail();
  const element = canvas.elements[0];
  if (element.type !== "block") return assert.fail();
  assert.deepEqual(blockPlacement(embedded.layout, element.config.block.id), {
    fullWidth: false,
    pageBanner: false,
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

test("elements read like blocks: an image its source, a text and a shape nothing, a block its block", async () => {
  const owner = bundle();
  const media = image("imageone");
  assert.deepEqual(elementRequests(media, owner), {});
  assert.equal(
    shapeElementData(media, {}, owner),
    null,
    "no media map: nothing",
  );
  const withMedia = bundle({
    layoutMedia: { MediaOne1: { url: "u", width: 1, height: 1 } },
  });
  assert.equal(shapeElementData(media, {}, withMedia)?.url, "u");
  const screenshot: ElementOf<"image"> = {
    ...media,
    config: {
      ...media.config,
      source: { kind: "screenshot", id: "AbCdEf123" },
    },
  };
  assert.deepEqual(Object.keys(elementRequests(screenshot, owner)), ["source"]);
  // A capture that is gone is an element with nothing to show.
  assert.equal(
    await loadElementData(screenshot, owner, async () => {
      throw new Error("not found");
    }),
    null,
  );
  const text = createElement("text", "t", 0.5, { config: { text: "  " } });
  assert.equal(shapeElementData(text, {}, owner), null);
  assert.equal(elementIsEmpty(text), true);
  assert.equal(elementIsEmpty(createElement("image", "i", 0.5)), true);
  assert.equal(elementIsEmpty(media), false);
  assert.equal(shapeElementData(shape("s"), {}, owner), true);
  const block: ElementOf<"block"> = {
    ...shape("b"),
    type: "block",
    config: { block: createBlock("stats", "statsone") },
  };
  assert.deepEqual(elementRequests(block, owner), {});
  assert.equal(shapeElementData(block, {}, owner), true);
  for (const type of ["image", "text", "shape", "block"] as const)
    assert.ok(ELEMENT_DATA[type]);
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
  layout.page.background = background(media);
  layout.sections[1].background = background(cover);
  const first = layout.sections[0];
  if (first.kind === "flow")
    first.columns[0].blocks[1].style.background = background(media);
  const canvas = addCanvasSection(layout);
  assert.ok(canvas.ok);
  if (!canvas.ok) return;
  const embedded = addElement(canvas.layout, canvas.focus!, {
    type: "block",
    block: "stats",
  });
  assert.ok(embedded.ok);
  if (!embedded.ok) return;
  const last = embedded.layout.sections.at(-1)!;
  if (last.kind === "canvas" && last.elements[0].type === "block")
    last.elements[0].config.block.style.background = background(cover);
  // In document order: the page, then each section with its blocks.
  const found = layoutBackgrounds(embedded.layout).map((entry) => entry.key);
  assert.deepEqual(found, [
    "media:MediaOne1",
    "media:MediaOne1",
    "cover:celeste",
    "cover:celeste",
  ]);
  const reads: string[] = [];
  const resolvedMap = await resolveLayoutBackgrounds(
    embedded.layout,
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
  const failed = await resolveLayoutBackgrounds(
    embedded.layout,
    bundle(),
    async () => {
      throw new Error("down");
    },
  );
  assert.equal(failed.size, 0);
});

test("the skeleton draws a canvas as a box of its aspect", () => {
  const html = renderToStaticMarkup(
    h(CanvasSkeleton, { section: { aspect: 0.75 } }),
  );
  assert.match(html, /skeleton-block/);
  assert.match(html, /aspect-\(--canvas-aspect\)/);
  assert.match(html, /--canvas-aspect:1 \/ 0\.75/);
  const added = addCanvasSection(defaultLayout(), { aspect: 0.75, index: 1 });
  assert.ok(added.ok);
  if (!added.ok) return;
  const page = renderToStaticMarkup(
    h(ProfileSkeleton, { layout: added.layout }),
  );
  assert.match(page, /--canvas-aspect:1 \/ 0\.75/);
  // The default skeleton has none.
  assert.doesNotMatch(
    renderToStaticMarkup(h(ProfileSkeleton, {})),
    /--canvas-aspect/,
  );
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
  const page = (background: LayoutBackground | null) =>
    renderToStaticMarkup(
      h(LayoutPage, {
        page: { width: "standard", density: "compact", background },
        images,
      }),
    );
  toned(page(dark), "dark");
  toned(page(light), "light");
  assert.doesNotMatch(page(null), /data-tone|text-fg/);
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
      h(LayoutCanvas, {
        section: canvasWith([], { background: dark }),
        images,
      }),
    ),
    "dark",
  );
  // A canvas waiting for its picture draws nothing and keeps the theme.
  assert.doesNotMatch(
    renderToStaticMarkup(
      h(LayoutCanvas, {
        section: canvasWith([], {
          background: { ...dark, media: null },
        }),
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
  // A stacked canvas on a picture keeps some room inside it.
  const stacked = layoutCanvasClass({ phone: "stack", background: dark });
  assert.ok(stacked.split(" ").includes("@max-3xl/profile:p-4"));
  assert.ok(
    !layoutCanvasClass({ phone: "stack", background: null })
      .split(" ")
      .includes("@max-3xl/profile:p-4"),
  );
  assert.ok(
    !layoutCanvasClass({ phone: "scale", background: dark })
      .split(" ")
      .includes("@max-3xl/profile:p-4"),
  );
});

test("a text is the theme's colour, and a new shape one every theme can see", () => {
  const text = createElement("text", "t", 0.5, {
    config: { text: "Olá" },
  });
  // No colour, background or corners of its own to start from.
  for (const key of ["color", "background", "radius"])
    assert.equal(key in text.config, false, key);
  const html = renderToStaticMarkup(
    h(TextElement, { element: text, data: "Olá" }),
  );
  // The theme's colour, read where it is drawn; no colour of the owner's.
  assert.match(html, /class="[^"]*\btext-fg\b/);
  assert.doesNotMatch(html, /[;"]color:|background-color|data-tone/);
  const shapeElement = createElement("shape", "s", 0.5);
  assert.equal(shapeElement.config.fill, "#5865f2");
});

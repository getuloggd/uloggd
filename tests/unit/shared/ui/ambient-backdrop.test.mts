import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AmbientBackdrop,
  type AmbientScene,
} from "@/components/shared/ambient-backdrop.tsx";
import {
  AccessBackdrop,
  AccessPanel,
} from "@/features/auth/components/access-frame.tsx";

/**
 * The ambient decoration over the accent's gradient (the owner's request of
 * 2026-10-22: the sign-in pages, the welcome and Contato looked bare with
 * the gradient alone). It is decoration only, never read, focused or
 * clicked, and its loops are CSS that the reduced-motion stop in reset.css
 * ends, leaving each part where it is drawn. Written down in
 * docs/architecture/frontend-styling.md, under "Motion".
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const COMPONENT = "src/components/shared/ambient-backdrop.tsx";
const SCENES: AmbientScene[] = ["page", "panel", "dialog", "aside"];

const render = (scene: AmbientScene) =>
  renderToStaticMarkup(createElement(AmbientBackdrop, { scene }));

/** Each `@keyframes` block of a sheet, by name, with its steps. */
function keyframes(css: string) {
  const found = new Map<string, Map<string, string>>();
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of text.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    let depth = 1;
    let index = match.index + match[0].length;
    const start = index;
    while (depth > 0) {
      if (text[index] === "{") depth++;
      if (text[index] === "}") depth--;
      index++;
    }
    const steps = new Map<string, string>();
    for (const [, selectors, body] of text
      .slice(start, index - 1)
      .matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const selector of selectors.split(","))
        steps.set(selector.trim(), body.trim().replace(/\s+/g, " "));
    found.set(match[1], steps);
  }
  return found;
}

/** The `animate-[...]` utilities in some markup, as their parts. */
const animations = (html: string) =>
  [...html.matchAll(/animate-\[([^\]\s"]+)\]/g)].map((match) =>
    match[1].split("_"),
  );

test("every scene is decoration: hidden, unclickable, without words", () => {
  for (const scene of SCENES) {
    const html = render(scene);
    // One root, hidden from assistive technology, letting every pointer
    // through to what is under it.
    assert.match(
      html,
      /^<div class="[^"]*\bpointer-events-none\b[^"]*"/,
      scene,
    );
    assert.match(html, /^<div [^>]*aria-hidden="true"/, scene);
    assert.match(html, /^<div class="[^"]*\babsolute inset-0\b/, scene);
    assert.match(html, /^<div class="[^"]*\boverflow-hidden\b/, scene);
    // Nothing to read: no text, no title, no picture with a description.
    assert.equal(html.replace(/<[^>]+>/g, "").trim(), "", scene);
    assert.doesNotMatch(html, /<title|<text|<img|\balt=|\btitle=/, scene);
    // Nothing to reach with the keyboard.
    assert.doesNotMatch(html, /<a\b|<button|tabindex|<input/, scene);
  }
});

test("the scenes move only through the motion sheet's ambient loops", async () => {
  const sheet = keyframes(await read("src/styles/motion.css"));
  for (const scene of SCENES) {
    const loops = animations(render(scene));
    assert.ok(loops.length > 0, `${scene} moves`);
    for (const [name, ...rest] of loops) {
      assert.match(name, /^ambient-/, `${scene}: ${name}`);
      assert.ok(sheet.has(name), `${scene}: @keyframes ${name}`);
      // A loop, never a run that ends somewhere else.
      assert.equal(rest.at(-1), "infinite", `${scene}: ${name}`);
      // Started part way through, so nothing waits for its first frame
      // and the parts never move in step.
      const [duration, ...after] = rest;
      assert.match(duration, /^\d+s$/, `${scene}: ${name}`);
      const delay = after.find((part) => /^-?[\d.]+s$/.test(part));
      if (delay) assert.match(delay, /^-/, `${scene}: ${name} ${delay}`);
    }
  }

  // CSS alone: no script decides anything about the motion, so the stop in
  // reset.css (the site's switch and the system's setting) is all it takes.
  const source = await read(COMPONENT);
  assert.doesNotMatch(source, /^\s*["']use client["']/m);
  assert.doesNotMatch(
    source,
    /requestAnimationFrame|setInterval|motion\/react|useStill|style=\{/,
  );
});

test("its loops move only what the compositor moves, so nothing is painted again", async () => {
  // A travelling dash (`stroke-dashoffset`) repainted its line every frame
  // for as long as the page was open; transform and opacity do not.
  const sheet = keyframes(await read("src/styles/motion.css"));
  for (const [name, steps] of sheet) {
    if (!name.startsWith("ambient-")) continue;
    for (const [step, body] of steps)
      for (const declaration of body.split(";").filter((part) => part.trim()))
        assert.match(
          declaration.trim(),
          /^(transform|opacity):/,
          `${name} ${step}: ${declaration}`,
        );
  }
  assert.doesNotMatch(await read(COMPONENT), /stroke-dash/);
});

test("its loops rest where the parts are drawn, and never fade them out", async () => {
  const sheet = keyframes(await read("src/styles/motion.css"));
  const names = [...sheet.keys()].filter((name) => name.startsWith("ambient-"));
  assert.deepEqual(names.sort(), [
    "ambient-drift",
    "ambient-float",
    "ambient-flow-x",
    "ambient-flow-y",
    "ambient-press",
    "ambient-sway",
  ]);
  // The drifts start and end where the part is drawn, which is also where
  // the reduced-motion stop leaves it.
  for (const name of ["ambient-drift", "ambient-float", "ambient-sway"]) {
    const steps = sheet.get(name)!;
    assert.equal(steps.get("0%"), steps.get("100%"), name);
    assert.match(
      steps.get("0%")!,
      /^transform: translate3d\(0, 0, 0\)( rotate\(0deg\))?;$/,
      name,
    );
  }
  // No step of any of them goes near transparent: the first frame is
  // already the composition, never an entrance.
  for (const name of names)
    for (const [step, body] of sheet.get(name)!) {
      const opacity = /opacity:\s*([\d.]+)/.exec(body);
      if (opacity)
        assert.ok(Number(opacity[1]) >= 0.4, `${name} ${step}: ${body}`);
    }
  // The glyphs' light rests on the step the markup draws them at.
  const press = sheet.get("ambient-press")!;
  assert.equal(press.get("0%"), "opacity: 0.45;");
  assert.equal(press.get("100%"), "opacity: 0.45;");
  const source = await read(COMPONENT);
  for (const match of source.matchAll(/"([^"]*animate-\[ambient-press[^"]*)"/g))
    assert.match(match[1], /\bopacity-45\b/, match[1]);
  // A wave flows from where it is drawn by half its own length, which is
  // one period of it, so where the loop ends looks exactly like where it
  // starts.
  assert.equal(
    sheet.get("ambient-flow-x")!.get("from"),
    "transform: translate3d(0, 0, 0);",
  );
  assert.equal(
    sheet.get("ambient-flow-x")!.get("to"),
    "transform: translate3d(-50%, 0, 0);",
  );
  assert.equal(
    sheet.get("ambient-flow-y")!.get("from"),
    "transform: translate3d(0, 0, 0);",
  );
  assert.equal(
    sheet.get("ambient-flow-y")!.get("to"),
    "transform: translate3d(0, -50%, 0);",
  );
  for (const scene of SCENES) {
    const waves = [
      ...render(scene).matchAll(
        /<svg viewBox="0 0 (200 100|100 200)"[^>]*class="([^"]*)"[^>]*>(.*?)<\/svg>/g,
      ),
    ];
    assert.ok(waves.length > 0, `${scene} has waves`);
    for (const [, box, className, inner] of waves) {
      const across = box === "200 100";
      // Two periods of 100 along the box, flowing along its own axis.
      assert.match(
        className,
        across ? /animate-\[ambient-flow-x_/ : /animate-\[ambient-flow-y_/,
        `${scene}: ${className}`,
      );
      for (const [, d] of inner.matchAll(/ d="([^"]+)"/g)) {
        // The points along the wave and across it, whatever its axis.
        const numbers = d.match(/-?[\d.]+/g)!.map(Number);
        const points: [number, number][] = [];
        for (let index = 0; index < numbers.length; index += 2)
          points.push(
            across
              ? [numbers[index], numbers[index + 1]]
              : [numbers[index + 1], numbers[index]],
          );
        assert.equal(points.length, 10, `${scene}: ${d}`);
        const [start, first, , , last, end] = points;
        assert.deepEqual([start[0], end[0], points[9][0]], [0, 100, 200], d);
        // The second period is the first moved one period on.
        for (let index = 2; index <= 5; index++)
          assert.deepEqual(
            points[index + 4],
            [points[index][0] + 100, points[index][1]],
            `${scene}: ${d}`,
          );
        assert.deepEqual(end, [100, start[1]], `${scene}: ${d}`);
        // The seam is smooth: the period leaves as it arrives.
        assert.deepEqual(
          [first[0] - start[0], first[1] - start[1]],
          [end[0] - last[0], end[1] - last[1]],
          `${scene}: ${d}`,
        );
      }
    }
  }
});

test("the reduced-motion stop covers the decoration's elements", async () => {
  // Every element and the SVG shapes inside them: the rules name `*`.
  const reset = (await read("src/styles/reset.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.match(
    reset,
    /:root\[data-reduce-motion="true"\] \*,[^{]*\{[^}]*animation-duration: 0\.01ms !important;[^}]*animation-iteration-count: 1 !important;/,
  );
  assert.match(
    reset,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\*,[^{]*\{[^}]*animation-duration: 0\.01ms !important;[^}]*animation-iteration-count: 1 !important;/,
  );
});

test("the gradient carries it, a picture never does", async () => {
  // The sign-in card's panel: over the gradient, under the scrim that keeps
  // the mark and the way out readable; gone once the game's picture is in.
  const bare = renderToStaticMarkup(
    createElement(AccessPanel, { art: null, lang: "pt-BR" }),
  );
  assert.match(bare, /data-ambient="panel"/);
  assert.ok(
    bare.indexOf('data-ambient="panel"') < bare.indexOf("rgb(0_0_0/0.5)"),
    "under the scrim",
  );
  const art = {
    name: "Hollow Knight",
    image: "https://images.igdb.com/igdb/image/upload/t_1080p/abc.jpg",
    backdrop:
      "https://images.igdb.com/igdb/image/upload/t_screenshot_med/abc.jpg",
  };
  const pictured = renderToStaticMarkup(
    createElement(AccessPanel, { art, lang: "pt-BR" }),
  );
  assert.doesNotMatch(pictured, /data-ambient/);
  assert.match(pictured, /<img [^>]*data-access-art="/);

  // The page behind the card: always, fainter over the blurred picture.
  const behind = renderToStaticMarkup(
    createElement(AccessBackdrop, { art: null }),
  );
  assert.match(behind, /data-ambient="page"/);
  assert.doesNotMatch(
    behind,
    /class="[^"]*\bopacity-60\b[^"]*"[^>]*data-ambient="page"/,
  );
  assert.match(
    renderToStaticMarkup(createElement(AccessBackdrop, { art })),
    /class="[^"]*\bopacity-60\b[^"]*"[^>]*data-ambient="page"/,
  );

  // The welcome: over its scrim, and off once the picture has streamed in.
  const welcome = await read("src/features/auth/components/welcome-dialog.tsx");
  assert.match(
    welcome,
    /<AmbientBackdrop\s+scene="dialog"\s+className="-z-1 \[\[data-welcome\]:has\(\[data-access-art\]\)_&\]:hidden"/,
  );
  assert.ok(
    welcome.indexOf("<AmbientBackdrop") >
      welcome.indexOf("from-panel/45 via-panel/75 to-panel/95"),
    "over the scrim",
  );

  // Contato's panel, in the page and its placeholder alike (both draw
  // `ContactMosaic`), in a box of the panel's own flow above its words: the
  // layout, not a guess at the words' height, keeps it from under them.
  const contact = await read(
    "src/features/contact/components/contact-page.tsx",
  );
  assert.match(
    contact,
    /<div className=\{contactAmbienceClass\}>\s*<AmbientBackdrop\s+scene="aside"\s+className=\{contactAmbienceOffsetClass\}\s*\/>\s*<\/div>/,
  );
  const classes = await read("src/features/contact/contact-classes.ts");
  const room = /contactAmbienceClass =\s*"([^"]+)"/.exec(classes)![1];
  assert.match(room, /(?:^| )lg:grow(?: |$)/);
  assert.doesNotMatch(room, /(?:^| )(?:absolute|bottom-\S+)(?: |$)/);
  assert.match(
    await read("src/app/[lang]/(platform)/contact/loading.tsx"),
    /<ContactMosaic \/>/,
  );
});

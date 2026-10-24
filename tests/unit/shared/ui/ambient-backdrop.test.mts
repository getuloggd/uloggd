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
import {
  accessCardClass,
  accessPanelClass,
} from "@/features/auth/components/auth-ui.ts";
import { contactAmbienceClass } from "@/features/contact/contact-classes.ts";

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
  // The decoration's loops, and the sign-in picture's pan (held to its own
  // rest in access-frame.test.mts: it rests half a way in, centred).
  assert.deepEqual(names.sort(), [
    "ambient-drift",
    "ambient-float",
    "ambient-flow-x",
    "ambient-flow-y",
    "ambient-pan",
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

/*
 * The compositions (2026-10-22, after the browser pass): each scene keeps
 * its loops off the words around it and inside its box, and at rest (the
 * reduced-motion frame) no wave runs through a motif. The geometry below
 * is the component's own: a strand's course is the curve its path draws,
 * placed with the wave's overhang and length, and a motif's place is its
 * percentages over the box that holds the scene.
 */

type Point = [number, number];

/** A path's points as [along, across], whatever the wave's axis. */
function pathPoints(d: string, across: boolean): Point[] {
  const numbers = d.match(/-?[\d.]+/g)!.map(Number);
  const points: Point[] = [];
  for (let index = 0; index < numbers.length; index += 2)
    points.push(
      across
        ? [numbers[index], numbers[index + 1]]
        : [numbers[index + 1], numbers[index]],
    );
  return points;
}

/** The curve a strand draws (one C, then S segments), finely sampled. */
function course(points: Point[]): Point[] {
  const segments: Point[][] = [points.slice(0, 4)];
  for (let index = 4; index < points.length; index += 2) {
    const [, , control, end] = segments.at(-1)!;
    segments.push([
      end,
      [2 * end[0] - control[0], 2 * end[1] - control[1]],
      points[index],
      points[index + 1],
    ]);
  }
  const sampled: Point[] = [];
  for (const [a, b, c, e] of segments)
    for (let step = 0; step <= 600; step++) {
      const t = step / 600;
      const u = 1 - t;
      sampled.push(
        [0, 1].map(
          (k) =>
            u * u * u * a[k] +
            3 * u * u * t * b[k] +
            3 * u * t * t * c[k] +
            t * t * t * e[k],
        ) as Point,
      );
    }
  return sampled;
}

/** The waves a scene draws: the box around each, its class, its strands. */
function wavesOf(scene: AmbientScene) {
  return [
    ...render(scene).matchAll(
      /(?:<div class="(absolute inset-x-0 overflow-[^"]*)">)?<svg viewBox="0 0 (200 100|100 200)"[^>]*class="([^"]*)"[^>]*>(.*?)<\/svg>/g,
    ),
  ].map(([, box, viewBox, className, inner]) => {
    const across = viewBox === "200 100";
    // Where the wave starts and how long it is, along its axis.
    const overhang = Number(/-(?:left|top)-\[(\d+)%\]/.exec(className)![1]);
    const length = Number(/\b(?:w|h)-\[(\d+)%\]/.exec(className)![1]);
    return {
      box: box ?? "",
      className,
      across,
      strands: [...inner.matchAll(/ d="([^"]+)"/g)].map(([, d]) =>
        course(pathPoints(d, across)).map(([along, crossing]): Point => [
          -overhang + (length * along) / 200,
          crossing,
        ]),
      ),
    };
  });
}

/** How far a strand reaches across its wave, in percent of its box. */
const reach = (strand: Point[]) => {
  const values = strand.map(([, crossing]) => crossing);
  return [Math.min(...values), Math.max(...values)] as const;
};

/** The motifs a scene draws, with their class, size and pad rings. */
function motifsOf(scene: AmbientScene) {
  return [
    ...render(scene).matchAll(
      /<svg ([^>]*\bclass="([^"]*\btop-\[[^"]*)"[^>]*)>(.*?)<\/svg>/g,
    ),
  ].map(([, attributes, className, inner]) => ({
    className,
    inner,
    size: Number(/(?:^|\s)width="([\d.]+)"/.exec(attributes)?.[1] ?? 0),
    rings: /viewBox="0 0 120 120"/.test(attributes)
      ? [...inner.matchAll(/<circle cx="(\d+)" cy="(\d+)" r="18"/g)].map(
          ([, cx, cy]) => ({ cx: Number(cx), cy: Number(cy), r: 18 }),
        )
      : undefined,
  }));
}

/**
 * Where a part's lines are in its 24 grid, [left, top, right, bottom]: a
 * glyph's own (`GLYPHS`), or the 2-unit margin of an icon's grid.
 */
function lines(inner: string) {
  const glyphs: [RegExp, [number, number, number, number]][] = [
    [/^<path d="M12 4\.5 20\.5 19h-17z"/, [3.5, 4.5, 20.5, 19]],
    [/^<circle cx="12" cy="12" r="7\.5"/, [4.5, 4.5, 19.5, 19.5]],
    [/^<path d="m6\.5 6\.5 11 11m0-11-11 11"/, [6.5, 6.5, 17.5, 17.5]],
    [/^<rect x="5\.5" y="5\.5" width="13" height="13"/, [5.5, 5.5, 18.5, 18.5]],
  ];
  const glyph = glyphs.find(([drawn]) => drawn.test(inner));
  return { glyph: Boolean(glyph), box: glyph ? glyph[1] : [2, 2, 22, 22] };
}

/** Whether a class shows its part up to 1024px (`wide` false) or from it. */
const shown = (className: string, wide: boolean) =>
  !className.split(/\s+/).includes(wide ? "lg:hidden" : "max-lg:hidden");

/**
 * A class's percentage for one property up to 1024px (`wide` false) or
 * from there: its own token, overridden by the `max-lg:` or `lg:` one.
 */
function pick(className: string, wide: boolean, property: string) {
  const tokens = className.split(/\s+/);
  let found = NaN;
  for (const prefix of ["", wide ? "lg:" : "max-lg:"])
    for (const token of tokens) {
      const match = new RegExp(
        `^${prefix}${property}-\\[(-?[\\d.]+)%\\]$`,
      ).exec(token);
      if (match) found = Number(match[1]);
    }
  return found;
}

/** A Tailwind spacing class's number (`h-20` is 20 quarters of a rem). */
const spacing = (className: string, property: string) =>
  Number(new RegExp(`(?:^| )${property}-([\\d.]+)(?: |$)`).exec(className)![1]);

/** The furthest a loop moves a part each way, in px or in % of itself. */
async function moves(name: string) {
  const steps = keyframes(await read("src/styles/motion.css")).get(name)!;
  let up = 0;
  let down = 0;
  let left = 0;
  let right = 0;
  for (const body of steps.values()) {
    const move = /translate3d\((-?[\d.]+)(?:px|%)?, (-?[\d.]+)(?:px|%)?/.exec(
      body,
    );
    if (!move) continue;
    left = Math.min(left, Number(move[1]));
    right = Math.max(right, Number(move[1]));
    up = Math.min(up, Number(move[2]));
    down = Math.max(down, Number(move[2]));
  }
  return { up: -up, down, left: -left, right };
}

/**
 * Where a scene's motifs rest in a box of `width` by `height` px, up to
 * 1024px (`wide` false) or from there: a glyph's or an icon's lines as a
 * box, a pad's rings as circles. A pad is sized by the box's width or its
 * height (`w-[N%]`, `h-[N%]`), and a motif placed from the left or the
 * right.
 */
function resting(
  scene: AmbientScene,
  wide: boolean,
  width: number,
  height: number,
) {
  return motifsOf(scene)
    .filter((motif) => shown(motif.className, wide))
    .map((motif) => {
      const { className } = motif;
      const across = (property: string) =>
        (pick(className, wide, property) * width) / 100;
      const top = (pick(className, wide, "top") * height) / 100;
      const size = motif.rings
        ? Number.isNaN(pick(className, wide, "w"))
          ? (pick(className, wide, "h") * height) / 100
          : across("w")
        : motif.size;
      const left = Number.isNaN(pick(className, wide, "left"))
        ? width - across("right") - size
        : across("left");
      assert.ok(
        Number.isFinite(left) && Number.isFinite(top) && size > 0,
        className,
      );
      const scale = size / (motif.rings ? 120 : 24);
      return {
        className,
        size,
        rings: motif.rings?.map((ring) => ({
          x: left + ring.cx * scale,
          y: top + ring.cy * scale,
          r: ring.r * scale,
        })),
        box: lines(motif.inner).box.map(
          (value, index) => (index % 2 ? top : left) + value * scale,
        ),
      };
    });
}

/** How near a scene's waves come at rest to each of its motifs, in px. */
function restingGaps(
  scene: AmbientScene,
  wide: boolean,
  width: number,
  height: number,
) {
  const courses = wavesOf(scene)
    .filter((wave) => shown(wave.className, wide))
    .flatMap((wave) => wave.strands)
    .map((strand) =>
      strand
        .map(([x, y]): Point => [(x * width) / 100, (y * height) / 100])
        .filter(([x]) => x >= 0 && x <= width),
    );
  return resting(scene, wide, width, height).map((motif) => {
    let gap = Infinity;
    for (const line of courses)
      for (const [px, py] of line)
        if (motif.rings)
          for (const ring of motif.rings)
            gap = Math.min(
              gap,
              Math.abs(Math.hypot(px - ring.x, py - ring.y) - ring.r),
            );
        else {
          const [x0, y0, x1, y1] = motif.box;
          gap = Math.min(
            gap,
            Math.hypot(
              Math.max(x0 - px, 0, px - x1),
              Math.max(y0 - py, 0, py - y1),
            ),
          );
        }
    return { className: motif.className, gap };
  });
}

test("at rest the panel's waves pass beside every motif", () => {
  // The reduced-motion frame is each part where it is drawn. The top wave
  // ran through the gamepad there and the lower pair through two of the
  // pad's rings (1440px, 2026-10-22). Checked at the panel's least and
  // widest shapes from 1024px and in the band up to it, 3px apart.
  const shapes: [wide: boolean, width: number, height: number][] = [
    [true, 455, 718],
    [true, 524, 743],
    [true, 524, 900],
    [false, 278, 80],
    [false, 348, 80],
    [false, 526, 80],
  ];
  for (const [wide, width, height] of shapes) {
    const gaps = restingGaps("panel", wide, width, height);
    for (const { className, gap } of gaps)
      assert.ok(
        gap >= 3,
        `${width}x${height}: a wave ${gap.toFixed(1)}px from ${className}`,
      );
    assert.ok(gaps.length >= 4, `${width}x${height}`);
  }
});

test("at rest Contato's waves pass beside every motif, the pad whole in its room", async () => {
  // The pad took 84% of the room's height, so on its side no strand could
  // pass it and both ran through its rings at rest (390 and 1024px,
  // 2026-10-23). The room is a band as wide as the panel up to 1024px
  // (72px tall on a phone, from 276px wide at 320px; 88px from 621px, up
  // to about 980px wide), and from there what the panel has above its
  // words: 382 by 214px at 1024px and 494 by 208px at 1440px, shorter when
  // the words take more lines, taller beside a longer form.
  const phone = spacing(contactAmbienceClass, "h") * 4;
  const tablet = spacing(contactAmbienceClass, "sm:h") * 4;
  const shapes: [wide: boolean, width: number, height: number][] = [
    [false, 276, phone],
    [false, 346, phone],
    [false, 576, phone],
    [false, 577, tablet],
    [false, 760, tablet],
    [false, 980, tablet],
    [true, 382, 214],
    [true, 494, 208],
    [true, 420, 150],
    [true, 620, 280],
  ];
  const sway = await moves("ambient-sway");
  for (const [wide, width, height] of shapes) {
    const gaps = restingGaps("aside", wide, width, height);
    for (const { className, gap } of gaps)
      assert.ok(
        gap >= 3,
        `${width}x${height}: a wave ${gap.toFixed(1)}px from ${className}`,
      );
    assert.equal(gaps.length, 5, `${width}x${height}`);
    // The pad whole, its sway (left and down by a share of itself)
    // included: no ring cut by the room's edges.
    const pad = resting("aside", wide, width, height).find(
      (motif) => motif.rings,
    )!;
    const drift = (pad.size * sway.left) / 100;
    const drop = (pad.size * sway.down) / 100;
    for (const ring of pad.rings!) {
      assert.ok(ring.x - ring.r - drift >= 1, `${width}x${height}`);
      assert.ok(ring.x + ring.r <= width - 1, `${width}x${height}`);
      assert.ok(ring.y - ring.r >= 1, `${width}x${height}`);
      assert.ok(ring.y + ring.r + drop <= height - 1, `${width}x${height}`);
    }
  }
});

test("the panel's waves keep off its top row, and the band's off the word", async () => {
  const sway = (await moves("ambient-sway")).down;
  const waves = wavesOf("panel");
  // From 1024px the row (the panel's 1.5rem padding and the 2.25rem mark)
  // ends 60px down a panel at least 718px tall (the card's 46rem less its
  // rim), and the waves keep 1rem under it.
  assert.match(accessCardClass, /\blg:min-h-\[46rem\]/);
  assert.match(accessPanelClass, /\blg:p-6\b/);
  const row = ((60 + 16) / 718) * 100;
  const wide = waves.filter((wave) => !shown(wave.className, false));
  assert.ok(wide.length > 0);
  for (const wave of wide)
    for (const strand of wave.strands)
      assert.ok(reach(strand)[0] >= row, `${wave.className}: ${reach(strand)}`);
  // Up to 1024px the band is 80px with the row in its middle: the word's
  // 20px type on a 30px line, from 25 to 55px. A wave stays above it or
  // under it, the sway's drop included (the mark and the way out are
  // opaque, and a wave may pass behind them).
  const band = spacing(accessPanelClass, "h") * 4;
  assert.equal(band, 80);
  const [lineTop, lineBottom] = [(25 / band) * 100, (55 / band) * 100];
  const narrow = waves.filter((wave) => !shown(wave.className, true));
  assert.ok(narrow.length >= 2);
  for (const wave of narrow)
    for (const strand of wave.strands) {
      const [low, high] = reach(strand);
      assert.ok(
        high + sway <= lineTop || low >= lineBottom,
        `${wave.className}: ${low.toFixed(1)}..${high.toFixed(1)}`,
      );
    }
  // No wave is drawn in both: each keeps to the shape it was composed for.
  assert.equal(wide.length + narrow.length, waves.length);
});

test("the panel's pad stays whole inside it from 1024px, its sway included", async () => {
  // It was 104% of the panel's width (left 46% and 58% wide), its last
  // ring cut flat by the edge at 1440px (2026-10-22).
  const sway = await moves("ambient-sway");
  const pad = motifsOf("panel").find((motif) => motif.rings)!;
  const left = pick(pad.className, true, "left");
  const top = pick(pad.className, true, "top");
  const width = pick(pad.className, true, "w");
  const rings = pad.rings!;
  // How far the rings reach toward each side, as a share of the pad.
  const near = (axis: "cx" | "cy") =>
    Math.min(...rings.map((ring) => ring[axis] - ring.r)) / 120;
  const far = (axis: "cx" | "cy") =>
    Math.max(...rings.map((ring) => ring[axis] + ring.r)) / 120;
  // The sway moves it left by a share of its own size, never right.
  assert.ok(left + width * near("cx") - (width * sway.left) / 100 >= 1);
  assert.ok(left + width * far("cx") <= 98, pad.className);
  // Down: the widest panel for its height (524 by 718) and the sway's drop.
  const tall = (width * 524) / 718;
  assert.ok(top + tall * far("cy") + (tall * sway.down) / 100 <= 98);
});

test("a band's glyphs keep their whole loop inside it", async () => {
  // In the sign-in band (80px) the triangle's tip and the cross were cut by
  // the top edge: 12% and 14% left 9.6 and 11.2px, and a float rises 12px.
  // The same in Contato's band (72px on a phone, 88px from 621px).
  const loops = {
    float: await moves("ambient-float"),
    drift: await moves("ambient-drift"),
  };
  const bands: [AmbientScene, number][] = [
    ["panel", spacing(accessPanelClass, "h") * 4],
    ["aside", spacing(contactAmbienceClass, "h") * 4],
    ["aside", spacing(contactAmbienceClass, "sm:h") * 4],
  ];
  for (const [scene, height] of bands) {
    let checked = 0;
    for (const motif of motifsOf(scene)) {
      const { glyph, box } = lines(motif.inner);
      if (!shown(motif.className, false) || !glyph) continue;
      const loop = /animate-\[ambient-(float|drift)_/.exec(motif.className);
      assert.ok(loop, motif.className);
      const { up, down } = loops[loop[1] as "float" | "drift"];
      const y = (pick(motif.className, false, "top") * height) / 100;
      const scale = motif.size / 24;
      // Half the 1.5px line past its course, and 1px of air.
      assert.ok(
        y + box[1] * scale - up >= 1.75,
        `${scene} ${height}px: ${motif.className}`,
      );
      assert.ok(
        y + box[3] * scale + down <= height - 1.75,
        `${scene} ${height}px: ${motif.className}`,
      );
      checked++;
    }
    assert.equal(checked, 4, `${scene} ${height}px`);
  }
});

test("the page's pad takes the gutter beside the card, whole, where it shows", async () => {
  // From 1024px it hung 240px wide from 1rem left of the card, so at
  // 1440px some 40% of it was outside the window (2026-10-22). Now it is
  // the gutter's width less 1rem each side, up to its own, and shows from
  // where that still reads as a pad.
  const sway = await moves("ambient-sway");
  const pad = motifsOf("page").find((motif) => motif.rings)!;
  const right = /\blg:right-\[calc\(50%\+([\d.]+)rem\)\]/.exec(pad.className);
  const width = /\blg:w-\[min\(([\d.]+)rem,calc\(50%-([\d.]+)rem\)\)\]/.exec(
    pad.className,
  );
  const from = /\blg:max-\[(\d+)px\]:hidden\b/.exec(pad.className);
  assert.ok(right && width && from, pad.className);
  const card = Number(/\blg:max-w-\[([\d.]+)rem\]/.exec(accessCardClass)![1]);
  for (let window = Number(from[1]); window <= 2560; window += 4) {
    const edge = window / 2 - Number(right[1]) * 16;
    const size = Math.min(
      Number(width[1]) * 16,
      window / 2 - Number(width[2]) * 16,
    );
    assert.ok(size >= 80, `${window}px: ${size}px`);
    assert.ok(edge - size - (size * sway.left) / 100 >= 8, `${window}px`);
    assert.ok(edge <= window / 2 - (card / 2) * 16 - 8, `${window}px`);
  }
});

test("the welcome's top wave keeps between the mark and the three lines", async () => {
  // As a share of the sheet's height it reached the first line on a phone
  // (the top right of "jogos.", 2026-10-22). Its box is measured from the
  // top as the column is: its padding, the mark, then the gap before the
  // lines, which is all the room there is when the sheet has no height to
  // spare. The sway drops the box by a share of the sheet, which is under
  // 40rem tall (the mark, three lines and the answers; 34rem from 621px).
  const welcome = await read("src/features/auth/components/welcome-dialog.tsx");
  const column =
    /className="flex flex-1 flex-col items-center justify-between ([^"]+)"/.exec(
      welcome,
    )![1];
  const mark = spacing(
    /className="(size-\d+) rounded-10/.exec(welcome)![1],
    "size",
  );
  const gap = spacing(column, "gap");
  const drop = ((await moves("ambient-sway")).down / 100) * 40 * 4;
  const wave = wavesOf("dialog").find((each) => each.box && each.across);
  assert.ok(wave, "the top wave has its own box");
  const height = spacing(wave.box, "h");
  for (const [padding, top] of [
    [spacing(column, "pt"), spacing(wave.box, "top")],
    [spacing(column, "sm:pt"), spacing(wave.box, "sm:top")],
  ])
    for (const strand of wave.strands) {
      const [low, high] = reach(strand);
      assert.ok(top + (height * low) / 100 >= padding + mark, wave.box);
      assert.ok(
        top + (height * high) / 100 + drop <= padding + mark + gap,
        wave.box,
      );
    }
});

test("a wave's box never clips it along its length, so its ends stay out of sight", async () => {
  // The welcome's top wave sat in a box clipped on every side; the box
  // swayed with the wave, and its right side stopped the line 18px short
  // of the sheet's edge at 1440px (2026-10-23). A box across the scene
  // clips only up and down, and spans the scene's width.
  const sway = await moves("ambient-sway");
  let boxed = 0;
  for (const scene of SCENES)
    for (const wave of wavesOf(scene)) {
      if (wave.box && !wave.across) continue;
      if (wave.box) {
        assert.match(wave.box, /^absolute inset-x-0 overflow-y-clip /);
        assert.doesNotMatch(
          wave.box,
          /(?:^| )(?:overflow-(?:hidden|clip|x-\S+)|-?(?:left|right)-\S+)(?: |$)/,
        );
        boxed++;
      }
      const overhang = Number(
        /-(?:left|top)-\[(\d+)%\]/.exec(wave.className)![1],
      );
      const length = Number(/\b(?:w|h)-\[(\d+)%\]/.exec(wave.className)![1]);
      // The sway moves the scene's waves left and down: toward a near
      // end's edge, or away from a far end's.
      const [inward, outward] = wave.across
        ? [sway.right, sway.left]
        : [sway.down, sway.up];
      assert.ok(-overhang + inward <= 0, `${scene}: ${wave.className}`);
      // Its far end, a whole flow on (half its length), still past the edge.
      assert.ok(
        -overhang + length / 2 - outward >= 100,
        `${scene}: ${wave.className}`,
      );
    }
  assert.ok(boxed > 0, "the welcome's top wave is in a box");
});

test("the welcome's corner pad stays above its top wave through both loops", async () => {
  // Sized as a share of the sheet, its lowest ring (the cross's) came
  // within 3px of the wave at 1440px (2026-10-23), and on a phone's sheet
  // over 400px wide it reached the wave's box. Both are in rem now: the
  // pad's lowest ring, swayed down, keeps 3px above the highest the wave
  // goes, and the wave's own sway only takes it lower.
  const sway = await moves("ambient-sway");
  const pad =
    /<svg viewBox="0 0 120 120"[^>]*class="([^"]*)"[^>]*>(.*?)<\/svg>/.exec(
      render("dialog"),
    )!;
  const lowest =
    Math.max(
      ...[...pad[2].matchAll(/<circle cx="\d+" cy="(\d+)" r="(\d+)"/g)].map(
        ([, cy, r]) => Number(cy) + Number(r),
      ),
    ) / 120;
  const wave = wavesOf("dialog").find((each) => each.box && each.across)!;
  const highest =
    (Math.min(...wave.strands.map((strand) => reach(strand)[0])) / 100) *
    spacing(wave.box, "h") *
    4;
  for (const prefix of ["", "sm:"]) {
    const size = spacing(pad[1], `${prefix}w`) * 4;
    const ring =
      -spacing(pad[1], `${prefix}-top`) * 4 +
      size * lowest +
      (size * sway.down) / 100;
    const line = spacing(wave.box, `${prefix}top`) * 4 + highest;
    assert.ok(
      ring + 3 <= line,
      `${prefix || "phone"}: the ring ends at ${ring.toFixed(1)}px, the wave starts at ${line.toFixed(1)}px`,
    );
  }
});

/** A loop's steps in order: where it moves a part and how far it turns it. */
async function poses(name: string) {
  const steps = keyframes(await read("src/styles/motion.css")).get(name)!;
  return [...steps]
    .map(([step, body]) => {
      const move = /translate3d\((-?[\d.]+)(?:px)?, (-?[\d.]+)(?:px)?/.exec(
        body,
      )!;
      const turn = /rotate\((-?[\d.]+)deg\)/.exec(body);
      return {
        at: step === "from" ? 0 : step === "to" ? 100 : parseFloat(step),
        x: Number(move[1]),
        y: Number(move[2]),
        turn: turn ? Number(turn[1]) : 0,
      };
    })
    .sort((a, b) => a.at - b.at);
}

/** A glyph's lines as points of its 24 grid, to turn them with its loop. */
function outline(inner: string): Point[] {
  const [x0, y0, x1, y1] = lines(inner).box;
  if (inner.startsWith("<circle"))
    return Array.from({ length: 48 }, (_, index): Point => [
      12 + 7.5 * Math.cos((index * Math.PI) / 24),
      12 + 7.5 * Math.sin((index * Math.PI) / 24),
    ]);
  if (inner.startsWith('<path d="M12'))
    return [
      [12, y0],
      [x1, y1],
      [x0, y1],
    ];
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/**
 * The box a glyph's lines sweep through its whole loop (moved, and turned
 * about its middle as CSS turns it), half the 1.5px line included, from
 * where it rests.
 */
function sweep(
  inner: string,
  size: number,
  left: number,
  top: number,
  loop: Awaited<ReturnType<typeof poses>>,
) {
  const scale = size / 24;
  const middle = size / 2;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let index = 0; index < loop.length - 1; index++) {
    const [from, to] = [loop[index], loop[index + 1]];
    for (let step = 0; step <= 20; step++) {
      const share = step / 20;
      const x = from.x + (to.x - from.x) * share;
      const y = from.y + (to.y - from.y) * share;
      const turn =
        ((from.turn + (to.turn - from.turn) * share) * Math.PI) / 180;
      for (const [px, py] of outline(inner)) {
        const [dx, dy] = [px * scale - middle, py * scale - middle];
        const qx =
          left + middle + x + dx * Math.cos(turn) - dy * Math.sin(turn);
        const qy = top + middle + y + dx * Math.sin(turn) + dy * Math.cos(turn);
        box[0] = Math.min(box[0], qx);
        box[1] = Math.min(box[1], qy);
        box[2] = Math.max(box[2], qx);
        box[3] = Math.max(box[3], qy);
      }
    }
  }
  return [box[0] - 0.75, box[1] - 0.75, box[2] + 0.75, box[3] + 0.75];
}

test("the sign-in band's glyphs keep clear of the mark, the word and the way out through their whole loop", async () => {
  // The square rested on the way out's lower edge and slid under it as it
  // drifted (390px, 2026-10-23). The row is in the middle of the 80px
  // band, 1rem from its sides: the mark's tile, the word beside it on a
  // 30px line (from a 304px band; taken as long as the room allows, since
  // its length is the font's), and the way out at the right, 44px tall on
  // a touch screen. Its longest label, "Back to the site", makes it about
  // 127px in Inter (15.5rem for the whole row, the panel's own note);
  // 140px leaves room for a wider reading font. From a 320px phone's
  // 278px band to the card's widest, 526px.
  const band = spacing(accessPanelClass, "h") * 4;
  const side = spacing(accessPanelClass, "px") * 4;
  const frame = await read("src/features/auth/components/access-frame.tsx");
  const mark =
    spacing(/className="(size-\d+) rounded-9/.exec(frame)![1], "size") * 4;
  const exit = await read("src/features/auth/components/access-exit-link.tsx");
  const tall =
    spacing(
      /className="([^"]*\bpointer-coarse:min-h-\d+[^"]*)"/.exec(exit)![1],
      "pointer-coarse:min-h",
    ) * 4;
  assert.deepEqual([band, side, mark, tall], [80, 16, 36, 44]);
  const wide = 140;
  const loops = {
    drift: await poses("ambient-drift"),
    float: await poses("ambient-float"),
  };
  // At the default reading size. At 124% (base.css) the row is 99px tall,
  // the mark and the way out 45px and 55px, and on a 320px phone they leave
  // 22px above and below: less than a glyph and its 14px of drift need, so
  // a glyph there may brush them whatever its place.
  for (let width = 278; width <= 526; width++) {
    const way = width - side - wide;
    const parts: [string, number, number, number, number][] = [
      ["the mark", side, (band - mark) / 2, side + mark, (band + mark) / 2],
      ["the word", side + mark, 25, way, 55],
      ["the way out", way, (band - tall) / 2, width - side, (band + tall) / 2],
    ];
    let checked = 0;
    for (const motif of motifsOf("panel")) {
      if (!shown(motif.className, false)) continue;
      const loop = /animate-\[ambient-(drift|float)_/.exec(motif.className)!;
      const [x0, y0, x1, y1] = sweep(
        motif.inner,
        motif.size,
        (pick(motif.className, false, "left") * width) / 100,
        (pick(motif.className, false, "top") * band) / 100,
        loops[loop[1] as "drift" | "float"],
      );
      for (const [name, a0, b0, a1, b1] of parts)
        assert.ok(
          x1 <= a0 || x0 >= a1 || y1 <= b0 || y0 >= b1,
          `${width}px: ${motif.className} reaches ${name}`,
        );
      checked++;
    }
    assert.equal(checked, 4, `${width}px`);
  }
});

test("at rest the page's pad keeps above the waves beside the card, whatever the window's height", async () => {
  // At 58% of the page its rings crossed the lower waves at rest on a
  // window 1600px wide or more and under about 900px tall; the critique's
  // 1920 by 1080 frame was clear by 69px (2026-10-23). From 1024px the
  // page is at least the card's 46rem and its 1.5rem margins tall.
  const pad = motifsOf("page").find((motif) => motif.rings)!;
  // Its own top from 1024px, or the one it has below.
  const top = (height: number) => {
    const clamped =
      /\blg:top-\[min\(([\d.]+)%,calc\(([\d.]+)%-([\d.]+)rem\)\)\]/.exec(
        pad.className,
      );
    if (!clamped) return (pick(pad.className, false, "top") * height) / 100;
    return Math.min(
      (Number(clamped[1]) * height) / 100,
      (Number(clamped[2]) * height) / 100 - Number(clamped[3]) * 16,
    );
  };
  const right = /\blg:right-\[calc\(50%\+([\d.]+)rem\)\]/.exec(pad.className);
  const size = /\blg:w-\[min\(([\d.]+)rem,calc\(50%-([\d.]+)rem\)\)\]/.exec(
    pad.className,
  );
  const from = /\blg:max-\[(\d+)px\]:hidden\b/.exec(pad.className);
  assert.ok(right && size && from, pad.className);
  const least =
    (Number(/\blg:min-h-\[([\d.]+)rem\]/.exec(accessCardClass)![1]) + 3) * 16;
  const courses = wavesOf("page").flatMap((wave) => wave.strands);
  for (let width = Number(from[1]); width <= 2560; width += 40)
    for (let height = least; height <= 1600; height += 32) {
      const side = Math.min(
        Number(size[1]) * 16,
        width / 2 - Number(size[2]) * 16,
      );
      const left = width / 2 - Number(right[1]) * 16 - side;
      const y = top(height);
      const scale = side / 120;
      let gap = Infinity;
      for (const ring of pad.rings!)
        for (const strand of courses)
          for (const [x, across] of strand) {
            const [px, py] = [(x * width) / 100, (across * height) / 100];
            if (px < 0 || px > width) continue;
            gap = Math.min(
              gap,
              Math.abs(
                Math.hypot(
                  px - (left + ring.cx * scale),
                  py - (y + ring.cy * scale),
                ) -
                  ring.r * scale,
              ),
            );
          }
      assert.ok(gap >= 3, `${width}x${height}: a wave ${gap.toFixed(1)}px`);
    }
});

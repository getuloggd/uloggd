import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

/**
 * The loops that run on their own, and stop for anyone who asked for less.
 *
 * Three things on the site move with nobody touching them: a profile's status
 * bubble floats, the caret in the Qirvox page's search box blinks, and a
 * Markdown `!game:grid-auto` strip drifts sideways. The owner's decision
 * (2026-10-15) is that they stay, and that each of them holds still for a
 * reader whose system asks for reduced motion, or who turned on the site's own
 * switch in appearance settings. The bubble rests where its float starts and
 * ends, the caret stays drawn and solid, and the strip stays on what it shows
 * and still drags. A fourth came on 2026-10-22, the ambient decoration over
 * the accent's gradient (sign-in, the welcome, Contato), held to the same
 * stop in `ambient-backdrop.test.mts`.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

type Rule = { selectors: string[]; body: string; within: string[] };

/** Splits a selector list on its top-level commas only. */
function selectorsOf(prelude: string) {
  const selectors: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of prelude) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) {
      selectors.push(current.trim());
      current = "";
    } else current += char;
  }
  selectors.push(current.trim());
  return selectors;
}

/**
 * The innermost rules of a sheet, in order, each with the at-rules around it,
 * so a rule inside `@media (prefers-reduced-motion: reduce)` can be told from
 * the one it overrides, and a keyframe's steps from an ordinary rule.
 */
function rulesOf(css: string) {
  const found: Rule[] = [];
  const open: { prelude: string; from: number; leaf: boolean }[] = [];
  let from = 0;
  for (let index = 0; index < css.length; index++) {
    if (css[index] === "{") {
      const parent = open.at(-1);
      if (parent) parent.leaf = false;
      const prelude = (css.slice(from, index).split(";").at(-1) ?? "")
        .trim()
        .replace(/\s+/g, " ");
      open.push({ prelude, from: index + 1, leaf: true });
      from = index + 1;
    } else if (css[index] === "}") {
      const block = open.pop();
      if (block?.leaf && !block.prelude.startsWith("@"))
        found.push({
          selectors: selectorsOf(block.prelude),
          body: css.slice(block.from, index),
          within: open.map((outer) => outer.prelude),
        });
      from = index + 1;
    }
  }
  return found;
}

async function stylesheets() {
  const sheets = new Map<string, Rule[]>();
  for (const entry of await readdir(path.join(ROOT, "src"), {
    recursive: true,
  }))
    if (entry.endsWith(".css")) {
      const file = path.join("src", entry).split(path.sep).join("/");
      sheets.set(file, rulesOf(withoutComments(await read(file))));
    }
  return sheets;
}

/** The values of a rule's `animation` and `animation-name` declarations. */
const animations = (body: string) =>
  body
    .split(";")
    .map((declaration) =>
      /^\s*animation(?:-name)?\s*:([\s\S]*)$/.exec(declaration),
    )
    .filter((match) => match !== null)
    .map((match) => match[1].trim().replace(/\s+/g, " "));

const declares = (body: string, property: string, value: string) =>
  body
    .split(";")
    .some((declaration) =>
      new RegExp(`^\\s*${property}\\s*:\\s*${value}\\s*$`).test(declaration),
    );

const asksForLess = (within: string[]) =>
  within.some((outer) =>
    /^@media\b.*prefers-reduced-motion:\s*reduce/.test(outer),
  );

test("either way of asking for less motion ends every CSS loop", async () => {
  // The bubble's float and the caret's blink are CSS animations that repeat
  // forever. Whatever else covers them, these two rules end each one after a
  // single run too short to see, and the element is left as it is drawn
  // without the animation: the attribute is the site's switch, the media
  // query the operating system's setting.
  const reset = rulesOf(withoutComments(await read("src/styles/reset.css")));
  const ends = (rule: Rule) =>
    declares(rule.body, "animation-iteration-count", "1 !important") &&
    declares(rule.body, "animation-duration", "0\\.01ms !important");
  assert.ok(
    reset.some(
      (rule) =>
        rule.selectors.includes(':root[data-reduce-motion="true"] *') &&
        ends(rule),
    ),
    "the site's switch",
  );
  assert.ok(
    reset.some(
      (rule) =>
        rule.selectors.includes("*") && asksForLess(rule.within) && ends(rule),
    ),
    "the system setting",
  );
});

test("a profile's status bubble stops floating and rests in place", async () => {
  const sheets = await stylesheets();
  const bubble = (selector: string) =>
    /(^|\s)\.profile-thought-bubble$/.test(selector);
  const floating: string[] = [];
  for (const [file, rules] of sheets)
    rules.forEach((rule, index) => {
      if (!rule.selectors.some(bubble) || asksForLess(rule.within)) return;
      for (const value of animations(rule.body)) {
        if (value === "none") continue;
        floating.push(`${file}: ${value}`);
        // Taken away entirely, in the same sheet and after the rule that
        // starts it, so it is the one that wins.
        const stilled = rules
          .slice(index + 1)
          .some(
            (later) =>
              later.selectors.some(bubble) &&
              asksForLess(later.within) &&
              animations(later.body).includes("none"),
          );
        assert.ok(stilled, `${file}: ${value}`);
      }
    });
  // The float is still there for everyone else; if it goes, this goes too.
  assert.equal(floating.length, 1, floating.join("\n"));
  assert.match(floating[0], /profile-thought-float\b.*\binfinite\b/);

  // Without its animation the bubble sits where the float starts and ends,
  // so holding still does not move it.
  const steps = [...sheets.values()]
    .flat()
    .filter(
      (rule) => rule.within.at(-1) === "@keyframes profile-thought-float",
    );
  const rest = steps.find(
    (step) => step.selectors.includes("0%") && step.selectors.includes("100%"),
  );
  assert.ok(rest, "@keyframes profile-thought-float has a shared 0%/100% step");
  assert.ok(
    declares(rest.body, "transform", "(none|translateY\\(0\\))"),
    rest.body,
  );
});

/** Every string literal and template part in a TypeScript file. */
function stringsOf(file: string, text: string) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const strings: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    )
      strings.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return strings;
}

test("the Qirvox caret stops blinking and stays drawn", async () => {
  const file = "src/features/search/components/qirvox-explainer.tsx";
  const looping = stringsOf(file, await read(file))
    .map((text) => text.split(/\s+/).filter(Boolean))
    .filter((tokens) =>
      tokens.some(
        (token) => /^animate-/.test(token) && token !== "animate-none",
      ),
    );
  // The caret beside "bayoenta 2" is the one loop on that page.
  assert.ok(looping.length > 0, "the caret's blink");
  for (const tokens of looping) {
    // The OS setting removes the animation and nothing else: no fade, no
    // hiding, so the caret reads as a solid line in the search box.
    assert.deepEqual(
      tokens.filter((token) => token.startsWith("motion-reduce:")),
      ["motion-reduce:animate-none"],
      tokens.join(" "),
    );
    assert.ok(
      !tokens.some((token) => /(^|:)(opacity-|invisible$|hidden$)/.test(token)),
      tokens.join(" "),
    );
  }
});

const calleeName = (call: ts.CallExpression) =>
  ts.isIdentifier(call.expression)
    ? call.expression.text
    : ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name.text
      : "";

function callsIn(root: ts.Node, name: string) {
  const found: ts.CallExpression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && calleeName(node) === name)
      found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function identifiersIn(root: ts.Node, name: string) {
  const found: ts.Identifier[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === name) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

const returns = (node: ts.Statement) =>
  ts.isReturnStatement(node) ||
  (ts.isBlock(node) &&
    node.statements.length === 1 &&
    ts.isReturnStatement(node.statements[0]));

test("the Markdown carousel never asks for a frame of drift when still", async () => {
  const file = "src/components/shared/markdown/markdown-content.tsx";
  const source = ts.createSourceFile(
    file,
    await read(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let carousel: ts.FunctionDeclaration | undefined;
  source.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "MdGameCarousel")
      carousel = node;
  });
  assert.ok(carousel?.body, "MdGameCarousel");

  // It asks the shared hook, which hears both the system setting and the
  // site's switch, and keeps watching the switch.
  const declaration = carousel.body.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(
      (declared) =>
        ts.isIdentifier(declared.name) && declared.name.text === "still",
    );
  assert.ok(
    declaration?.initializer &&
      ts.isCallExpression(declaration.initializer) &&
      calleeName(declaration.initializer) === "useStill",
    "const still = useStill()",
  );

  // The drift is a frame loop and nothing else: no timer runs beside it.
  for (const timer of ["setInterval", "setTimeout"])
    assert.equal(callsIn(carousel, timer).length, 0, timer);

  const loops = callsIn(carousel, "useEffect").filter(
    (effect) => callsIn(effect, "requestAnimationFrame").length > 0,
  );
  assert.equal(loops.length, 1, "one effect runs the drift");
  const [effect] = loops;
  const [callback, dependencies] = effect.arguments;

  // Run again when the answer changes, so turning the switch on stops the
  // strip where it is and turning it off lets it go.
  assert.ok(
    dependencies &&
      ts.isArrayLiteralExpression(dependencies) &&
      dependencies.elements.some(
        (element) => ts.isIdentifier(element) && element.text === "still",
      ),
    "the drift effect depends on still",
  );

  // Before anything that asks for a frame, a reader who asked for less goes
  // back out. The attribute is read there as well because the hook settles
  // on the switch one render late, and that render must not start the loop.
  assert.ok(
    callback &&
      (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
      ts.isBlock(callback.body),
  );
  const statements = callback.body.statements;
  const firstFrame = statements.findIndex(
    (statement) => callsIn(statement, "requestAnimationFrame").length > 0,
  );
  const guard = statements
    .slice(0, firstFrame)
    .find(
      (statement): statement is ts.IfStatement =>
        ts.isIfStatement(statement) &&
        returns(statement.thenStatement) &&
        identifiersIn(statement.expression, "still").length > 0 &&
        /dataset\.reduceMotion\s*===\s*"true"/.test(
          statement.expression.getText(source),
        ),
    );
  assert.ok(guard, "the drift returns before its first frame when still");

  // Dragging is the same for everyone: nothing but the drift reads the
  // answer, so a still strip moves exactly as far as a hand takes it.
  for (const use of identifiersIn(carousel.body, "still"))
    assert.ok(
      use.parent === declaration ||
        (use.pos >= effect.pos && use.end <= effect.end),
      `still read at ${source.getLineAndCharacterOfPosition(use.pos).line + 1}`,
    );
});

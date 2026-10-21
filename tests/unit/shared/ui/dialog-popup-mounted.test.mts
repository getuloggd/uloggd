import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { filesUnder } from "../../../helpers/jsx-source";

/**
 * A dialog's popup stays in its portal for as long as the portal is there,
 * and a portal goes with its root, never before it.
 *
 * Base UI keeps a closed dialog's portal, and the veil in it, until the
 * popup's exit animation has run, and it reads that animation off the popup
 * element (`useOpenChangeComplete` in `useOpenStateTransitions`; with no
 * element it never calls back). The tier editor drew its popup in a panel
 * rendered only while a tier was being edited, so Salvar, Cancelar and
 * Escape took the popup away with the tier: the portal stayed, and its veil
 * covered the page and took every click after it (2026-09-06 to
 * 2026-10-21). What depends on the dialog's subject goes inside the popup,
 * kept through the close (`tierlist-editor.tsx`, `account-switcher.tsx`).
 *
 * Read with TypeScript's parser rather than patterns, so a conditional is
 * one wherever the formatter wraps it.
 */

const ROOT = process.cwd();

type Parsed = { file: string; source: ts.SourceFile };

const parse = (file: string, text: string): Parsed => ({
  file,
  source: ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  ),
});

const tagOf = (node: ts.Node, source: ts.SourceFile) =>
  ts.isJsxElement(node)
    ? node.openingElement.tagName.getText(source)
    : ts.isJsxSelfClosingElement(node)
      ? node.tagName.getText(source)
      : null;

/** The element a JSX child is written in, through fragments. */
function jsxParent(node: ts.Node) {
  let parent = node.parent;
  while (parent && ts.isJsxFragment(parent)) parent = parent.parent;
  return parent;
}

/** The function a returned element is the result of, if it is one. */
function returnedFrom(node: ts.Node) {
  let at = node.parent;
  while (at && ts.isParenthesizedExpression(at)) at = at.parent;
  if (at && ts.isReturnStatement(at)) {
    let fn: ts.Node | undefined = at.parent;
    while (fn && !ts.isFunctionLike(fn)) fn = fn.parent;
    return fn as ts.SignatureDeclaration | undefined;
  }
  if (at && ts.isArrowFunction(at)) return at;
  return undefined;
}

/** The returns of a function, not of the functions inside it. */
function ownReturns(fn: ts.SignatureDeclaration) {
  const returns: ts.ReturnStatement[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && node !== fn) return;
    if (ts.isReturnStatement(node)) returns.push(node);
    ts.forEachChild(node, visit);
  };
  visit(fn);
  return returns;
}

function componentName(fn: ts.SignatureDeclaration) {
  if (ts.isFunctionDeclaration(fn) && fn.name) return fn.name.text;
  const holder = fn.parent;
  if (
    holder &&
    ts.isVariableDeclaration(holder) &&
    ts.isIdentifier(holder.name)
  )
    return holder.name.text;
  return null;
}

/**
 * What would take a popup or its portal away before its root, and the
 * components that draw a dialog's portal (their use is checked after).
 */
function portalProblems({ file, source }: Parsed) {
  const problems: string[] = [];
  const portalComponents: string[] = [];
  const at = (node: ts.Node) =>
    `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
  const visit = (node: ts.Node) => {
    const tag = tagOf(node, source);
    if (tag === "Dialog.Content") {
      const parent = jsxParent(node);
      if (!parent || tagOf(parent, source) !== "Dialog.Portal")
        problems.push(
          `${at(node)}: a dialog's popup not written straight in its portal`,
        );
    }
    if (tag === "Dialog.Portal") {
      const parent = jsxParent(node);
      const fn = returnedFrom(node);
      if (fn) {
        const returns = ownReturns(fn);
        if (returns.length > 1)
          problems.push(
            `${at(node)}: a component that draws a dialog's portal and may return something else`,
          );
        const name = componentName(fn);
        if (name) portalComponents.push(name);
        else
          problems.push(
            `${at(node)}: a dialog's portal from an unnamed function`,
          );
      } else if (!parent || !ts.isJsxElement(parent))
        problems.push(
          `${at(node)}: a dialog's portal rendered on a condition inside its root`,
        );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { problems, portalComponents };
}

/** A component drawing a dialog's portal, rendered on a condition. */
function conditionalUses({ file, source }: Parsed, components: Set<string>) {
  const problems: string[] = [];
  const visit = (node: ts.Node) => {
    const tag = tagOf(node, source);
    if (tag && components.has(tag)) {
      const parent = jsxParent(node);
      if (!parent || !ts.isJsxElement(parent))
        problems.push(
          `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${tag}, a dialog's portal, rendered on a condition`,
        );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return problems;
}

function check(files: Parsed[]) {
  const problems: string[] = [];
  const components = new Set<string>();
  for (const parsed of files) {
    const found = portalProblems(parsed);
    problems.push(...found.problems);
    for (const name of found.portalComponents) components.add(name);
  }
  for (const parsed of files)
    problems.push(...conditionalUses(parsed, components));
  return { problems, components };
}

test("the check finds a popup or a portal that can leave before its root", () => {
  const { problems } = check([
    // The tier editor as it was: the popup in a panel drawn with the tier.
    parse(
      "tier.tsx",
      `function Edit({ tier }) {
        return (
          <Dialog.Root open={Boolean(tier)}>
            <Dialog.Portal>
              <Dialog.Overlay />
              {tier && <Panel tier={tier} />}
            </Dialog.Portal>
          </Dialog.Root>
        );
      }
      function Panel({ tier }) {
        return <Dialog.Content>{tier.label}</Dialog.Content>;
      }`,
    ),
    parse(
      "inline.tsx",
      `const A = ({ item }) => (
        <Dialog.Root open={item !== null}>
          <Dialog.Portal>
            <Dialog.Overlay />
            {item ? <Dialog.Content>{item.name}</Dialog.Content> : null}
          </Dialog.Portal>
        </Dialog.Root>
      );`,
    ),
    parse(
      "portal.tsx",
      `function B({ open, ready }) {
        return (
          <Dialog.Root open={open}>
            {ready && (
              <Dialog.Portal>
                <Dialog.Content />
              </Dialog.Portal>
            )}
            <Details ready={ready} />
          </Dialog.Root>
        );
      }
      function Details({ ready }) {
        if (!ready) return null;
        return (
          <Dialog.Portal>
            <Dialog.Content />
          </Dialog.Portal>
        );
      }`,
    ),
    parse(
      "use.tsx",
      `function C({ open, ready }) {
        return <Dialog.Root open={open}>{ready && <Sheet />}</Dialog.Root>;
      }
      function Sheet() {
        return (
          <Dialog.Portal>
            <>
              <Dialog.Overlay />
              <Dialog.Content />
            </>
          </Dialog.Portal>
        );
      }`,
    ),
    // As the site's dialogs are: what depends on the subject is inside the
    // popup, kept through the close.
    parse(
      "kept.tsx",
      `function D({ tier }) {
        const [shown, setShown] = useState(tier);
        if (tier && tier !== shown) setShown(tier);
        return (
          <Dialog.Root open={Boolean(tier)}>
            <Dialog.Portal>
              <Dialog.Overlay />
              <Dialog.Content>{shown && <Fields key={shown.id} />}</Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        );
      }`,
    ),
  ]);
  assert.deepEqual(problems, [
    "tier.tsx:12: a dialog's popup not written straight in its portal",
    "inline.tsx:5: a dialog's popup not written straight in its portal",
    "portal.tsx:5: a dialog's portal rendered on a condition inside its root",
    "portal.tsx:16: a component that draws a dialog's portal and may return something else",
    "use.tsx:2: Sheet, a dialog's portal, rendered on a condition",
  ]);
});

test("no dialog's popup or portal can leave before its root", async () => {
  const files: Parsed[] = [];
  for (const file of await filesUnder("src", /\.tsx$/)) {
    const text = await readFile(path.join(ROOT, file), "utf8");
    if (text.includes("<Dialog.")) files.push(parse(file, text));
  }
  assert.ok(files.length > 50, `only ${files.length} files with a dialog`);
  const { problems, components } = check(files);
  assert.deepEqual(problems, []);
  // The portals drawn by a component of their own, each rendered in its
  // root whatever happens: named, so a new one is looked at.
  assert.deepEqual([...components].sort(), [
    "FilterDrawerContent",
    "LevelBreakdown",
    "VerifiedDetails",
  ]);
});

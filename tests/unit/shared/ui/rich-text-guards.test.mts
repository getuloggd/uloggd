import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  transform,
  type Rule,
  type Selector,
  type SelectorComponent,
} from "lightningcss";

/**
 * Phase 3 of the rich text rollout (docs/architecture/rich-text.md, section
 * 7) puts `CompactField` and `RichText` inside forms and pages whose
 * unlayered rules were written for a plain textarea or a plain paragraph,
 * and unlayered rules beat the utilities those components are drawn with
 * (frontend-styling.md, "Layers"). So a rule that would reach into one ends
 * with a guard (before its pseudo-element, which has to come last) that
 * skips the element carrying the mark and everything in it:
 * `data-compact-field` on the field's root and on `EmojiInput`'s, which
 * takes a plain input's place in the same forms, `data-rich-text` on the
 * text's `div`. `:where()` keeps each selector's specificity as it was.
 *
 * Nothing may look different while no element carries a mark, so the
 * sheets are compiled as they ship (lightningcss, which Tailwind and
 * Turbopack run them through, for Next's browser targets) and every guarded
 * selector is matched against today's markup of the places it styles: it
 * reaches exactly what it reached without the guard. Against the same
 * places drawn with a field or a text, it reaches nothing inside them, and
 * no rule left unguarded in these sheets does either.
 *
 * The markup below is each place as its component draws it, cut to the
 * elements these sheets name. A state (`:focus`, `:hover`) is one any
 * element can be in, so it always matches; `:disabled` reads the attribute.
 */

const SHEETS = [
  "src/features/lists/styles/editor-controls.css",
  "src/features/profile/styles/profile.css",
  "src/features/awards/styles/awards.css",
  "src/features/reviews/styles/composer.css",
  "src/features/reviews/styles/detail.css",
  "src/components/shared/styles/content-surfaces.css",
  "src/features/play/styles/sessions.css",
];

const MARKS = ["data-compact-field", "data-rich-text"] as const;
type Mark = (typeof MARKS)[number];

/** Next's own browser targets (`MODERN_BROWSERSLIST_TARGET`). */
const version = (major: number, minor = 0) => (major << 16) | (minor << 8);
const TARGETS = {
  chrome: version(111),
  edge: version(111),
  firefox: version(111),
  safari: version(16, 4),
};

type Found = { file: string; line: number; selector: Selector };

function compile(file: string, code: string) {
  let rules: Rule[] = [];
  transform({
    filename: file,
    code: Buffer.from(code),
    targets: TARGETS,
    errorRecovery: false,
    visitor: {
      StyleSheet(sheet) {
        rules = sheet.rules;
      },
    },
  });
  return rules;
}

/** Every unlayered style rule's selectors: a layered rule loses anyway. */
function collect(file: string, rules: Rule[], out: Found[] = []) {
  for (const rule of rules) {
    if (rule.type === "style") {
      for (const selector of rule.value.selectors)
        out.push({ file, line: rule.value.loc.line + 1, selector });
    } else if (
      rule.type === "media" ||
      rule.type === "container" ||
      rule.type === "supports"
    ) {
      collect(file, rule.value.rules, out);
    }
  }
  return out;
}

const parsedSelector = (source: string) => {
  const found = collect("inline.css", compile("inline.css", `${source}{}`));
  assert.equal(found.length, 1, source);
  return found[0].selector;
};

/** The one way each guard is written, as the compiler reads it. */
const GUARDS = new Map(
  MARKS.map((mark) => {
    const selector = parsedSelector(`a:where(:not([${mark}], [${mark}] *))`);
    return [mark, JSON.stringify(selector[selector.length - 1])] as const;
  }),
);

/**
 * The guard a selector ends with, or that comes right before its trailing
 * pseudo-element (`input:where(...)::placeholder`: a pseudo-element has to
 * end the selector), and the selector without it.
 */
function unguard(selector: Selector) {
  const end =
    selector[selector.length - 1]?.type === "pseudo-element"
      ? selector.length - 1
      : selector.length;
  const last = JSON.stringify(selector[end - 1]);
  for (const [mark, guard] of GUARDS)
    if (last === guard)
      return {
        mark,
        original: [...selector.slice(0, end - 1), ...selector.slice(end)],
      };
  return null;
}

const mentionsMark = (selector: Selector): boolean =>
  selector.some(
    (part) =>
      (part.type === "attribute" &&
        (MARKS as readonly string[]).includes(part.name)) ||
      ("selectors" in part &&
        Array.isArray(part.selectors) &&
        (part.selectors as Selector[]).some(mentionsMark)),
  );

const COMBINATORS: Record<string, string> = {
  descendant: " ",
  child: " > ",
  "next-sibling": " + ",
  "later-sibling": " ~ ",
};

/** A selector as it is written, for the messages. */
function show(selector: Selector): string {
  return selector
    .map((part: SelectorComponent) => {
      switch (part.type) {
        case "combinator":
          return COMBINATORS[part.value] ?? ` ${part.value} `;
        case "type":
          return part.name;
        case "universal":
          return "*";
        case "class":
          return `.${part.name}`;
        case "id":
          return `#${part.name}`;
        case "attribute":
          return part.operation
            ? `[${part.name}="${part.operation.value}"]`
            : `[${part.name}]`;
        case "pseudo-element":
          return `::${part.kind}`;
        case "pseudo-class":
          return "selectors" in part && Array.isArray(part.selectors)
            ? `:${part.kind}(${(part.selectors as Selector[]).map(show).join(", ")})`
            : `:${part.kind}`;
        default:
          return `<${part.type}>`;
      }
    })
    .join("");
}

/** Specificity as (ids, classes, types), for the subset these sheets use. */
function specificity(selector: Selector): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0];
  const add = (other: [number, number, number]) => {
    for (let index = 0; index < 3; index += 1) total[index] += other[index];
  };
  const most = (list: Selector[]) =>
    list
      .map(specificity)
      .reduce<[number, number, number]>(
        (best, one) => (compare(one, best) > 0 ? one : best),
        [0, 0, 0],
      );
  for (const part of selector) {
    if (part.type === "id") total[0] += 1;
    else if (part.type === "class" || part.type === "attribute") total[1] += 1;
    else if (part.type === "type" || part.type === "pseudo-element")
      total[2] += 1;
    else if (part.type === "pseudo-class") {
      if (part.kind === "where") continue;
      if (part.kind === "not" || part.kind === "is" || part.kind === "has")
        add(most(part.selectors as Selector[]));
      else total[1] += 1;
    }
  }
  return total;
}

function compare(a: [number, number, number], b: [number, number, number]) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

// The markup: a small tree, enough for the selectors these sheets use.

type Element = {
  tag: string;
  attributes: Map<string, string>;
  classes: Set<string>;
  parent: Element | null;
  children: Element[];
  text: boolean;
};

const VOID = new Set(["input", "img", "br", "hr"]);

/** Every element of a fragment, in document order. */
function parse(html: string): Element[] {
  const root: Element = {
    tag: "#fragment",
    attributes: new Map(),
    classes: new Set(),
    parent: null,
    children: [],
    text: false,
  };
  const all: Element[] = [];
  let current = root;
  let last = 0;
  for (const match of html.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/g)) {
    if (html.slice(last, match.index).trim()) current.text = true;
    last = match.index + match[0].length;
    const [, closing, tag, rest] = match;
    if (closing) {
      assert.equal(current.tag, tag, `</${tag}> closes <${current.tag}>`);
      current = current.parent ?? root;
      continue;
    }
    const attributes = new Map<string, string>();
    for (const [, name, value] of rest.matchAll(
      /([a-z][a-z0-9-]*)(?:="([^"]*)")?/g,
    ))
      attributes.set(name, value ?? "");
    const element: Element = {
      tag,
      attributes,
      classes: new Set((attributes.get("class") ?? "").split(/\s+/)),
      parent: current,
      children: [],
      text: false,
    };
    element.classes.delete("");
    current.children.push(element);
    all.push(element);
    if (!VOID.has(tag)) current = element;
  }
  assert.equal(current, root, "every element is closed");
  return all;
}

const parentOf = (element: Element) =>
  element.parent && element.parent.tag !== "#fragment" ? element.parent : null;

function siblings(element: Element) {
  return element.parent?.children ?? [element];
}

function nth(index: number, a: number, b: number) {
  return a === 0 ? index === b : (index - b) / a >= 0 && (index - b) % a === 0;
}

const STATES = new Set([
  "hover",
  "active",
  "focus",
  "focus-visible",
  "focus-within",
  "target",
  "placeholder-shown",
]);

type Context = { all: Element[]; scope: Element | null };

function matches(element: Element, selector: Selector, context: Context) {
  const compounds: SelectorComponent[][] = [[]];
  const combinators: string[] = [];
  for (const part of selector) {
    if (part.type === "combinator") {
      combinators.push(part.value);
      compounds.push([]);
    } else compounds[compounds.length - 1].push(part);
  }
  const from = (node: Element, index: number): boolean => {
    if (!compound(node, compounds[index], context)) return false;
    if (index === 0) return true;
    const combinator = combinators[index - 1];
    if (combinator === "child") {
      const parent = parentOf(node);
      return parent !== null && from(parent, index - 1);
    }
    if (combinator === "descendant") {
      for (let up = parentOf(node); up; up = parentOf(up))
        if (from(up, index - 1)) return true;
      return false;
    }
    const before = siblings(node).slice(0, siblings(node).indexOf(node));
    if (combinator === "next-sibling")
      return before.length > 0 && from(before[before.length - 1], index - 1);
    if (combinator === "later-sibling")
      return before.some((sibling) => from(sibling, index - 1));
    throw new Error(`combinator ${combinator} in ${show(selector)}`);
  };
  return from(element, compounds.length - 1);
}

function compound(
  element: Element,
  parts: SelectorComponent[],
  context: Context,
): boolean {
  return parts.every((part) => {
    switch (part.type) {
      case "universal":
        return true;
      case "type":
        return element.tag === part.name.toLowerCase();
      case "class":
        return element.classes.has(part.name);
      case "id":
        return element.attributes.get("id") === part.name;
      case "attribute": {
        const value = element.attributes.get(part.name);
        if (value === undefined) return false;
        if (!part.operation) return true;
        if (part.operation.operator === "equal")
          return value === part.operation.value;
        throw new Error(`attribute operator ${part.operation.operator}`);
      }
      // What follows the element it belongs to.
      case "pseudo-element":
        return true;
      case "pseudo-class":
        return pseudoClass(element, part, context);
      default:
        throw new Error(`selector part ${part.type}`);
    }
  });
}

function pseudoClass(
  element: Element,
  part: Extract<SelectorComponent, { type: "pseudo-class" }>,
  context: Context,
): boolean {
  const any = (list: Selector[]) =>
    list.some((selector) => matches(element, selector, context));
  const all = siblings(element);
  const ofType = all.filter((sibling) => sibling.tag === element.tag);
  if (STATES.has(part.kind)) return true;
  switch (part.kind) {
    case "not":
      return !any(part.selectors as Selector[]);
    case "is":
    case "where":
      return any(part.selectors as Selector[]);
    case "has":
      // Relative: `:has(> x)` reads `:scope > x`, `:has(x)` `:scope x`.
      return (part.selectors as Selector[]).some((relative) => {
        const anchored: Selector =
          relative[0]?.type === "pseudo-class" && relative[0].kind === "scope"
            ? relative
            : [
                { type: "pseudo-class", kind: "scope" },
                { type: "combinator", value: "descendant" },
                ...relative,
              ];
        return context.all.some((other) =>
          matches(other, anchored, { ...context, scope: element }),
        );
      });
    case "scope":
      return element === context.scope;
    case "disabled":
      return element.attributes.has("disabled");
    case "empty":
      return element.children.length === 0 && !element.text;
    case "first-child":
      return all[0] === element;
    case "last-child":
      return all[all.length - 1] === element;
    case "only-child":
      return all.length === 1;
    case "first-of-type":
      return ofType[0] === element;
    case "last-of-type":
      return ofType[ofType.length - 1] === element;
    case "nth-child": {
      const pool = part.of
        ? all.filter((sibling) =>
            (part.of as Selector[]).some((selector) =>
              matches(sibling, selector, context),
            ),
          )
        : all;
      const index = pool.indexOf(element) + 1;
      return index > 0 && nth(index, part.a, part.b);
    }
    default:
      throw new Error(`pseudo-class :${part.kind}`);
  }
}

function matched(elements: Element[], selector: Selector) {
  const context: Context = { all: elements, scope: null };
  return elements.filter((element) => matches(element, selector, context));
}

/** The element carries the mark, or sits inside one that does. */
function marked(element: Element, mark: Mark) {
  for (let node: Element | null = element; node; node = parentOf(node))
    if (node.attributes.has(mark)) return true;
  return false;
}

/** Strictly inside an element that carries either mark. */
function inside(element: Element) {
  for (let node = parentOf(element); node; node = parentOf(node))
    if (MARKS.some((mark) => node!.attributes.has(mark))) return true;
  return false;
}

// What the components draw, cut to what the sheets name.

/**
 * `CompactField` (compact-field.tsx): the label, the frame with the text
 * (its textarea, an input for a one-line dialect, or, once the chunk has
 * come, the editor and the hidden input it submits), the formatting guide's
 * and the emoji buttons in its corner, the status line and the footer with
 * the counter and an `action`.
 */
function field({
  label = "",
  oneLine = false,
  editor = false,
  disabled = false,
  action = "",
}: {
  label?: string;
  oneLine?: boolean;
  editor?: boolean;
  disabled?: boolean;
  action?: string;
}) {
  const off = disabled ? " disabled" : "";
  const text = editor
    ? `<div class="contents"><div class="ProseMirror" contenteditable="true"><p>Uma <strong>nota</strong> com <code>código</code></p></div><input type="hidden" name="note"></div>`
    : oneLine
      ? `<input type="text"${off}>`
      : `<textarea${off}></textarea>`;
  return `<div class="grid min-w-0 gap-2" data-compact-field>${
    label ? `<label>${label}</label>` : ""
  }<div class="relative min-w-0"><div class="flex min-w-0">${text}</div><div class="absolute right-1 bottom-1 flex items-center gap-0.5"><button type="button" data-ui>formatação</button><button type="button" data-ui>emoji</button></div></div><div role="status"></div><footer class="flex flex-wrap items-center gap-x-3 gap-y-2"><small>0/1000</small>${action}</footer></div>`;
}

/**
 * `EmojiInput` (emoji-input.tsx): a plain input in the compact field's
 * frame, the emoji button beside it, the mark on its root.
 */
function emojiInput(placeholder: string) {
  return `<div class="relative min-w-0" data-compact-field><div class="flex min-w-0"><input type="text" placeholder="${placeholder}"></div><button type="button" data-ui>emoji</button></div>`;
}

/** `RichText` (rich-text.tsx): its `div`, with what the compact reading draws. */
function richText(className = "") {
  return `<div class="min-w-0 ${className}" data-rich-text><p>Primeira linha</p><p>Com <strong>negrito</strong>, <em>itálico</em>, <code>código</code>, <a class="user-mention" href="/pt-BR/u/ana">@ana</a> e <img class="twemoji" alt="🎮"></p><ul><li>um item</li></ul></div>`;
}

type Place = { name: string; today: string; phase3: string };

const footer = `<footer><button type="button" class="social-delete-button">Excluir</button><button type="button"><svg class="spin"></svg>Cancelar</button><button type="submit">Salvar</button></footer>`;

const PLACES: Place[] = [
  {
    // The session's close (play-session-bar.tsx), a journal day and entry,
    // a list and its item notes: `.social-editor-form` in a dialog.
    name: "a dialog's form",
    today: `<div class="social-editor-dialog"><form class="social-editor-form">
      <label><span>Minutos</span><input type="number"><small>2h</small></label>
      <label><span>Como foi</span><textarea></textarea></label>
      <label><span>Formato</span><select></select></label>
      ${footer}
    </form></div>`,
    phase3: `<div class="social-editor-dialog"><form class="social-editor-form">
      <label><span>Minutos</span><input type="number"><small>2h</small></label>
      ${field({ label: "Como foi" })}
      ${field({ label: "Nota", editor: true, action: `<button type="submit">Enviar</button>` })}
      <label><span>Formato</span><select></select></label>
      ${footer}
    </form></div>`,
  },
  {
    // review-studio-form.tsx: an aspect's note under its name and rating.
    name: "a review's aspects",
    today: `<form class="social-editor-form"><div class="review-aspect-list"><article>
      <header><input aria-label="Aspecto"><output>80</output><button type="button">x</button></header>
      <input type="range"><textarea></textarea>
    </article></div></form>`,
    phase3: `<form class="social-editor-form"><div class="review-aspect-list"><article>
      <header><input aria-label="Aspecto"><output>80</output><button type="button">x</button></header>
      <input type="range">${field({ label: "Nota sobre Gameplay" })}
    </article></div></form>`,
  },
  {
    // review-studio-form.tsx: the title, an `EmojiInput` named by its label.
    name: "a review's title",
    today: `<form class="social-editor-form"><div class="review-editor-section">
      <label class="review-title-field"><span>Título <small>0/80</small></span><input placeholder="Dê um título"></label>
    </div></form>`,
    phase3: `<form class="social-editor-form"><div class="review-editor-section">
      <div class="review-title-field"><span><label for="review-title">Título</label> <small>0/80</small></span>${emojiInput("Dê um título")}</div>
    </div></form>`,
  },
  {
    // play-session-bar.tsx: the note, where you got to or where you stopped,
    // an `EmojiInput` between the kinds and the send button.
    name: "a session's note",
    today: `<form class="play-bar-add">
      <div class="play-bar-kinds" role="group"><button type="button" data-on>N</button><button type="button">P</button><button type="button">S</button><button type="button">Shot</button><input type="file" hidden></div>
      <input type="text" placeholder="O que aconteceu agora">
      <button type="submit" disabled><span>Anotar</span></button>
    </form>`,
    phase3: `<form class="play-bar-add">
      <div class="play-bar-kinds" role="group"><button type="button" data-on>N</button><button type="button">P</button><button type="button">S</button><button type="button">Shot</button><input type="file" hidden></div>
      ${emojiInput("O que aconteceu agora")}
      <button type="submit" disabled><span>Anotar</span></button>
    </form>`,
  },
  {
    // profile-settings-panel.tsx: the thought (one line) and the bio.
    name: "the profile's settings",
    today: `<form class="profile-details-form">
      <label><span class="profile-field-label"><span>Nome</span><small>0/40</small></span><input name="display_name"></label>
      <label class="profile-thought-field"><span class="profile-field-label"><span>Pensamento atual</span><small>0/100</small></span><input name="thought"><small id="profile-thought-hint">Aparece em um balão</small></label>
      <label><span class="profile-field-label"><span>Bio</span><small>0/500</small></span><textarea name="bio"></textarea></label>
      <footer class="profile-form-footer"><button type="submit">Salvar perfil</button></footer>
    </form>`,
    phase3: `<form class="profile-details-form">
      <label><span class="profile-field-label"><span>Nome</span><small>0/40</small></span><input name="display_name"></label>
      <div class="profile-thought-field">${field({ label: "Pensamento atual", oneLine: true })}<small id="profile-thought-hint">Aparece em um balão</small></div>
      ${field({ label: "Bio" })}
      ${field({ label: "Bio", editor: true })}
      <footer class="profile-form-footer"><button type="submit">Salvar perfil</button></footer>
    </form>`,
  },
  {
    // award-settings.tsx and award-detail.tsx, while a save is pending: the
    // rules, and a category's description (named by a label elsewhere).
    name: "an award's settings and categories",
    today: `<div class="awards-settings">
      <label><span>Nome da premiação</span><input></label>
      <div class="awards-form-row"><label><span>Ano da edição</span><input type="number"></label></div>
      <label><span>Suas regras</span><textarea disabled></textarea></label>
    </div>
    <section class="awards-category"><header class="awards-category-header"><span>1</span><div>
      <input aria-label="Nome da categoria" disabled><textarea disabled></textarea>
    </div></header></section>`,
    phase3: `<div class="awards-settings">
      <label><span>Nome da premiação</span><input></label>
      <div class="awards-form-row"><label><span>Ano da edição</span><input type="number"></label></div>
      ${field({ label: "<span>Suas regras</span>", disabled: true })}
    </div>
    <section class="awards-category"><header class="awards-category-header"><span>1</span><div>
      <input aria-label="Nome da categoria" disabled>${field({ disabled: true })}
    </div></header></section>`,
  },
  {
    // lists/[id]/page.tsx and award-detail.tsx: the description or the rules.
    name: "a list's or an award's header",
    today: `<header class="list-detail-header"><h1>Favoritos</h1>
      <span class="list-detail-author"><a href="/pt-BR/u/ana"><span>A</span><small>por Ana</small></a></span>
      <p class="wrap-anywhere">Descrição</p>
      <div class="list-detail-meta"><span class="list-preview-mode">Coleção</span><small>22 jogos</small></div>
    </header>`,
    phase3: `<header class="list-detail-header"><h1>Favoritos</h1>
      <span class="list-detail-author"><a href="/pt-BR/u/ana"><span>A</span><small>por Ana</small></a></span>
      ${richText()}
      <div class="list-detail-meta"><span class="list-preview-mode">Coleção</span><small>22 jogos</small></div>
    </header>`,
  },
  {
    // identity-block.tsx: the thought's bubble and the bio, which keeps its
    // class on the text's `div`.
    name: "a profile's hero",
    today: `<header class="profile-header">
      <div class="profile-avatar-anchor"><div class="profile-thought-bubble"><p>Zerando</p><span></span><span></span></div><div class="profile-avatar">A</div></div>
      <div class="profile-identity"><div class="profile-title-row"><div><div class="profile-meta-row"><p class="profile-handle">@ana</p></div></div></div>
      <p class="profile-bio">Uma bio</p></div>
    </header>`,
    phase3: `<header class="profile-header">
      <div class="profile-avatar-anchor"><div class="profile-thought-bubble">${richText()}<span></span><span></span></div><div class="profile-avatar">A</div></div>
      <div class="profile-identity"><div class="profile-title-row"><div><div class="profile-meta-row"><p class="profile-handle">@ana</p></div></div></div>
      ${richText("profile-bio")}</div>
    </header>`,
  },
  {
    // review/[id]/page.tsx: an aspect's note under its name.
    name: "a review's page",
    today: `<section class="review-page-aspects"><h2>Aspectos avaliados</h2><div><article>
      <header><strong>Gameplay</strong><output>80</output></header>
      <div class="review-page-aspect-meter"><i></i></div><p>Uma nota</p>
    </article></div></section>`,
    phase3: `<section class="review-page-aspects"><h2>Aspectos avaliados</h2><div><article>
      <header><strong>Gameplay</strong><output>80</output></header>
      <div class="review-page-aspect-meter"><i></i></div>${richText()}
    </article></div></section>`,
  },
  {
    // list-items-grid.tsx: an item's note, its clamp on a wrapper.
    name: "a list's items",
    today: `<ol><li class="ranked-list-item"><span data-rank="1">1</span><p>Nota do item</p></li></ol>`,
    phase3: `<ol><li class="ranked-list-item"><span data-rank="1">1</span><div class="line-clamp-4">${richText()}</div></li></ol>`,
  },
];

const ROOT = process.cwd();

async function sheets() {
  const found: Found[] = [];
  for (const file of SHEETS) {
    const code = await readFile(path.join(ROOT, file), "utf8");
    collect(file, compile(file, code), found);
  }
  return found;
}

const where = (rule: Found) =>
  `${rule.file}:${rule.line} ${show(rule.selector)}`;

test("every guard is written one way, at the end of its selector or before its pseudo-element", async () => {
  const wrong = (await sheets())
    .filter((rule) => mentionsMark(rule.selector))
    .filter((rule) => {
      const guard = unguard(rule.selector);
      return !guard || mentionsMark(guard.original);
    })
    .map(where);
  assert.deepEqual(wrong, []);
});

test("a guard keeps its selector's specificity", async () => {
  for (const rule of await sheets()) {
    const guard = unguard(rule.selector);
    if (!guard) continue;
    assert.deepEqual(
      specificity(rule.selector),
      specificity(guard.original),
      where(rule),
    );
  }
});

test("today's markup has no marks, and phase 3's has both", () => {
  for (const place of PLACES) {
    const today = parse(place.today);
    const later = parse(place.phase3);
    for (const mark of MARKS)
      assert.ok(
        !today.some((element) => element.attributes.has(mark)),
        `${place.name}: ${mark} today`,
      );
    assert.ok(
      later.some((element) =>
        MARKS.some((mark) => element.attributes.has(mark)),
      ),
      `${place.name}: no field or text in phase 3`,
    );
  }
});

test("on today's markup each guarded rule reaches what it reached before", async () => {
  const guarded = (await sheets()).filter((rule) => unguard(rule.selector));
  assert.ok(guarded.length > 0, "no guarded rule");
  const reached = new Set<string>();
  for (const place of PLACES) {
    const elements = parse(place.today);
    for (const rule of guarded) {
      const { original } = unguard(rule.selector)!;
      const now = matched(elements, rule.selector);
      assert.deepEqual(
        now,
        matched(elements, original),
        `${where(rule)} on ${place.name}`,
      );
      if (now.length) reached.add(where(rule));
    }
  }
  // Each guard sits on a rule that styles something today.
  assert.deepEqual(
    guarded.map(where).filter((rule) => !reached.has(rule)),
    [],
  );
});

test("inside a field or a text, a guarded rule reaches nothing", async () => {
  const guarded = (await sheets()).filter((rule) => unguard(rule.selector));
  const needed = new Set<string>();
  for (const place of PLACES) {
    const elements = parse(place.phase3);
    for (const rule of guarded) {
      const { mark, original } = unguard(rule.selector)!;
      const before = matched(elements, original);
      assert.deepEqual(
        matched(elements, rule.selector),
        before.filter((element) => !marked(element, mark)),
        `${where(rule)} on ${place.name}`,
      );
      if (before.some((element) => marked(element, mark)))
        needed.add(where(rule));
    }
  }
  // And each would have reached into one without its guard.
  assert.deepEqual(
    guarded.map(where).filter((rule) => !needed.has(rule)),
    [],
  );
});

test("no unguarded rule in these sheets reaches into a field or a text", async () => {
  // A rule for every element on the page (reduced motion's `*`) is meant
  // for these too.
  const everywhere = (selector: Selector) =>
    selector.every(
      (part) => part.type === "universal" || part.type === "pseudo-element",
    );
  const unguarded = (await sheets()).filter(
    (rule) => !unguard(rule.selector) && !everywhere(rule.selector),
  );
  const found = new Set<string>();
  for (const place of PLACES) {
    // The browser never draws a hidden input, whatever styles it.
    const elements = parse(place.phase3);
    const drawn = (element: Element) =>
      !(element.tag === "input" && element.attributes.get("type") === "hidden");
    for (const rule of unguarded)
      if (
        matched(elements, rule.selector).some(
          (element) => drawn(element) && inside(element),
        )
      )
        found.add(`${where(rule)} on ${place.name}`);
  }
  assert.deepEqual([...found], []);
});

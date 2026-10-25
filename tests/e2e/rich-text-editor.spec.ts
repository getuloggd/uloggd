import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The rich text editors on their test page (docs/architecture/rich-text.md):
 * `/harness/rich-text`, which only the harness serves. The full editor
 * holds a review and, in a dialog, the showcase; the compact field a
 * comment, a bio and a thought. Every one is a source editor (the owner's
 * decisions of 2026-10-24): the text is the Markdown as typed, markers and
 * all, and its formatting is drawn over it, a run's look as `data-look` and
 * a line's as `data-looks`. Each section shows what its form sent, so
 * these read the stored text rather than the editor's markup.
 *
 * The `@` people and the catalogue's games are answered here
 * (`page.route`), so nothing depends on who or what is in the test
 * database.
 */

const PAGE = "/pt-BR/harness/rich-text";

async function openHarness(page: Page, start: Record<string, string> = {}) {
  const query = new URLSearchParams(start).toString();
  await page.goto(query ? `${PAGE}?${query}` : PAGE);
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

const sentText = (section: Locator) =>
  section.getByRole("status", { name: "Texto enviado" });

/**
 * A source editor's lines exactly as written, one per line of the stored
 * text: `toHaveText` would fold a tab or a trailing space away.
 */
const linesOf = (text: Locator) =>
  text.locator("[data-line]").allTextContents();

/** The full screen's fixed layer, there only while the editor fills it. */
const fullScreen = (page: Page) =>
  page.locator("[data-full-editor-fullscreen]");

/** The full editor's text, once TipTap has made it. */
async function fullEditor(section: Locator, name: string) {
  const text = section.getByRole("textbox", { name, exact: true });
  await expect(text).toHaveAttribute("contenteditable", "true", {
    timeout: 15_000,
  });
  return text;
}

/** A compact field's editor, once it has taken the plain field's place. */
async function compactEditor(section: Locator) {
  const text = section.locator('[contenteditable="true"][role="textbox"]');
  await expect(text).toBeVisible({ timeout: 15_000 });
  await expect(section.locator("textarea, input[type=text]")).toHaveCount(0);
  return text;
}

/**
 * Presses `keys` with the page's `selectionchange` held back: a key that
 * moves the caret natively (End, Shift+Home, Ctrl+End), then the key that
 * acts on that caret. It is the moment a busy phone or a quick hand meets,
 * where the next key comes before the browser reports the move, made
 * certain: the editor knows the caret only by reading the page's selection
 * on keydown (`SelectionOnKeydown`). Without that read, Enter after Ctrl+A
 * then End replaced the whole text, and Ctrl+K after Shift+Home linked
 * nothing.
 */
async function pressBeforeSelectionChange(page: Page, ...keys: string[]) {
  type Held = { heldSelectionChange?: (event: Event) => void };
  await page.evaluate(() => {
    const hold = (event: Event) => event.stopImmediatePropagation();
    (window as Held).heldSelectionChange = hold;
    window.addEventListener("selectionchange", hold, true);
  });
  try {
    for (const key of keys) await page.keyboard.press(key);
  } finally {
    await page.evaluate(() => {
      const hold = (window as Held).heldSelectionChange;
      if (hold) window.removeEventListener("selectionchange", hold, true);
    });
  }
}

/**
 * Presses a key that moves the caret natively (End, Ctrl+End) until the
 * editor holds the caret it should: the end of its line or of the text.
 * Only right after the text takes focus: ProseMirror checks the page's
 * caret against its own 20 ms later and puts its own back if they differ,
 * and TipTap's focus command focuses again a frame later, so a key pressed
 * in that moment can be undone; a person is never that fast. The keys are
 * idempotent, so pressing again is safe. TipTap leaves its editor on the
 * editable (`element.editor`).
 */
async function moveCaret(
  page: Page,
  text: Locator,
  key: string,
  want: "line end" | "text end",
) {
  await expect(async () => {
    await page.keyboard.press(key);
    const held = await text.evaluate((element, want) => {
      type Resolved = {
        parentOffset: number;
        parent: { content: { size: number } };
      };
      type State = {
        doc: {
          content: { size: number };
          textBetween(a: number, b: number): string;
        };
        selection: {
          from: number;
          to: number;
          empty: boolean;
          $head: Resolved;
        };
      };
      const { state } = (element as HTMLElement & { editor: { state: State } })
        .editor;
      const { selection, doc } = state;
      const lineEnd =
        selection.empty &&
        selection.$head.parentOffset === selection.$head.parent.content.size;
      if (want === "line end") return lineEnd;
      // The last text block's end: nothing but closing tokens after it.
      return (
        lineEnd && doc.textBetween(selection.to, doc.content.size).length === 0
      );
    }, want);
    expect(held).toBe(true);
  }).toPass({ timeout: 10_000 });
}

/** What was sent last, after the `count`th send. */
async function expectSent(section: Locator, count: number, text: string) {
  const output = sentText(section);
  await expect(output).toHaveAttribute("data-count", String(count));
  await expect(output).toHaveAttribute("data-state", "sent");
  expect(await output.textContent()).toBe(text);
}

/** What the editor holds selected, as its state has it. */
async function selectedText(text: Locator) {
  return text.evaluate((element) => {
    type State = {
      doc: { textBetween(a: number, b: number, separator: string): string };
      selection: { from: number; to: number };
    };
    const { state } = (element as HTMLElement & { editor: { state: State } })
      .editor;
    return state.doc.textBetween(
      state.selection.from,
      state.selection.to,
      "\n",
    );
  });
}

/** A paste as the browser delivers it, with the clipboard's types. */
async function paste(target: Locator, data: Record<string, string>) {
  await target.evaluate((element, entries) => {
    const transfer = new DataTransfer();
    for (const [type, value] of Object.entries(entries))
      transfer.setData(type, value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, data);
}

/** Drops `data` from outside the page onto the middle of `target`. */
async function drop(target: Locator, data: Record<string, string>) {
  await target.evaluate((element, entries) => {
    const transfer = new DataTransfer();
    for (const [type, value] of Object.entries(entries))
      transfer.setData(type, value);
    const box = element.getBoundingClientRect();
    element.dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transfer,
        clientX: box.left + 8,
        clientY: box.top + box.height / 2,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, data);
}

/**
 * A click in `text` between the `at`-th and the next character of the
 * first occurrence of `word`, as a person puts the caret back there.
 */
async function clickInWord(text: Locator, word: string, at: number) {
  const point = await text.evaluate(
    (element, [word, at]) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const seen: Text[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        seen.push(node as Text);
      const whole = seen.map((node) => node.data).join("");
      let offset = whole.indexOf(word) + at;
      for (const node of seen) {
        if (offset <= node.data.length) {
          // A click is a point in the window: the word is brought into it,
          // at once (the page scrolls smoothly, and the box is read now).
          node.parentElement?.scrollIntoView({
            block: "center",
            behavior: "instant",
          });
          const range = document.createRange();
          range.setStart(node, offset);
          range.setEnd(node, offset);
          const box = range.getBoundingClientRect();
          return { x: box.left, y: box.top + box.height / 2 };
        }
        offset -= node.data.length;
      }
      return null;
    },
    [word, at] as const,
  );
  expect(point, `${word} is in the text`).not.toBeNull();
  await text.page().mouse.click(point!.x, point!.y);
}

/** Whether the element drawn at the middle of `target` belongs to it. */
async function onTop(target: Locator) {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return Boolean(hit && element.contains(hit));
  });
}

/**
 * Whether the window's top left and bottom right corners, as far as a fixed
 * layer reaches, are drawn by the full screen frame `text` is in (the layer
 * under the body it was put in). A fixed layer ends before the strip the
 * root keeps for a classic scrollbar (`scrollbar-gutter: stable`), where
 * nothing can be drawn or hit and `clientWidth` still counts it; that strip
 * is `scrollbarStripVeiled`'s.
 */
async function coveredByFullScreen(text: Locator) {
  return text.evaluate((element) => {
    let layer: Element = element;
    while (layer.parentElement && layer.parentElement !== document.body)
      layer = layer.parentElement;
    const reach = document.createElement("div");
    reach.style.cssText =
      "position: fixed; inset: 0; visibility: hidden; pointer-events: none";
    document.body.append(reach);
    const { right, bottom } = reach.getBoundingClientRect();
    reach.remove();
    return [
      [4, 4],
      [right - 4, bottom - 4],
    ].map(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && layer.contains(hit));
    });
  });
}

/**
 * Whether the root shows what the strip a classic scrollbar's room leaves at
 * the right edge should show beside the full screen, as under every modal
 * (`rootVeilClass`): the page's canvas under the scrim
 * (`--overlay-scrim-root`), or below 621px, where the frame fills the
 * window, the frame's own surface (`bg-overlay`).
 */
async function scrollbarStripVeiled(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = matchMedia("(width < 621px)").matches
      ? "var(--color-overlay)"
      : "var(--overlay-scrim-root)";
    document.body.append(probe);
    const veiled = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return (
      getComputedStyle(document.documentElement).backgroundColor === veiled
    );
  });
}

const PEOPLE = [
  {
    id: "00000000-0000-4000-8000-00000000a001",
    username: "ana",
    displayName: "Ana Lima",
    avatarUrl: null,
    verified: false,
  },
  {
    id: "00000000-0000-4000-8000-00000000a002",
    username: "andre",
    // Longer than the list is wide: it is cut, inside the list.
    displayName: "André Souza de Albuquerque Cavalcanti Montenegro",
    avatarUrl: null,
    verified: true,
  },
];

async function answerPeople(page: Page) {
  await page.route(/\/api\/people\/suggest\?/, (route) =>
    route.fulfill({ json: { data: PEOPLE } }),
  );
}

/** Two of the harness catalogue's games, as its search answers them. */
const GAMES = [1, 2].map((number) => ({
  id: 900_000 + number,
  name: `E2E Game ${String(number).padStart(2, "0")}`,
  slug: `e2e-game-${number}`,
  coverUrl: `/api/e2e/cover/${900_000 + number}`,
}));

async function answerGames(page: Page) {
  await page.route(/\/api\/igdb\/search\?/, (route) =>
    route.fulfill({ json: { results: GAMES } }),
  );
}

test("the shortcuts write their Markdown into the review, drawn as the page reads it, and its form sends it as typed", async ({
  page,
}) => {
  await openHarness(page);
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  const bold = review.getByRole("button", { name: "Negrito (Ctrl+B)" });
  const look = (name: string) => text.locator(`[data-look="${name}"]`);

  // The asterisks are written and stay, dimmed; the word between them is
  // bold, and the bar says so.
  await text.click();
  await page.keyboard.type("negrito");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(look("strong")).toHaveText("negrito");
  await expect.poll(() => linesOf(text)).toEqual(["**negrito**"]);
  await expect(
    text.locator("[data-line]").first().locator('[data-look="marker"]'),
  ).toHaveText(["**", "**"]);
  await expect(bold).toHaveAttribute("aria-pressed", "true");

  // Enter after End breaks the line at its end, not over the words still
  // selected a moment before.
  await pressBeforeSelectionChange(page, "End", "Enter");
  await expect.poll(() => linesOf(text)).toEqual(["**negrito**", ""]);
  await expect(bold).toHaveAttribute("aria-pressed", "false");

  // With nothing selected a format writes its pair, the caret inside, and
  // the same key steps out past the closing one.
  await page.keyboard.press("ControlOrMeta+i");
  await page.keyboard.type("itálico");
  await page.keyboard.press("ControlOrMeta+i");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+x");
  await page.keyboard.type("riscado");
  await page.keyboard.press("ControlOrMeta+Shift+x");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+e");
  await page.keyboard.type("código");
  await page.keyboard.press("ControlOrMeta+e");
  await page.keyboard.press("Enter");
  await expect(look("emphasis")).toHaveText(["itálico"]);
  await expect(look("strike")).toHaveText(["riscado"]);
  await expect(look("code")).toHaveText(["código"]);

  // Ctrl+K asks for the address of the words selected.
  await page.keyboard.type("site");
  await pressBeforeSelectionChange(page, "Shift+Home", "ControlOrMeta+k");
  const linkForm = page.getByRole("dialog", { name: "Link (Ctrl+K)" });
  await expect(linkForm).toBeVisible();
  await linkForm.getByLabel("Endereço do link").fill("example.com");
  await linkForm.getByRole("button", { name: "Inserir" }).click();
  await expect(linkForm).toBeHidden();
  await expect(look("link")).toHaveText(["site"]);
  await expect(look("url")).toHaveText(["https://example.com"]);
  await expect(text).toBeFocused();

  // With the caret in a link, Ctrl+K edits it: the form opens with its
  // address, and its words stay.
  await look("link").click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(linkForm).toBeVisible();
  const address = linkForm.getByLabel("Endereço do link");
  await expect(address).toHaveValue("https://example.com");
  await address.fill("example.org");
  await linkForm.getByRole("button", { name: "Aplicar" }).click();
  await expect(linkForm).toBeHidden();
  await expect(look("link")).toHaveText(["site"]);
  await expect(look("url")).toHaveText(["https://example.org"]);
  await expect(text).toBeFocused();

  // A list's marker on a blank line; Enter writes the next item's, and
  // Enter on an item with no words takes it away, ending the list.
  await moveCaret(page, text, "End", "line end");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+l");
  await page.keyboard.type("item");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+o");
  await page.keyboard.type("primeiro");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  // The review's bar has no code block, so its fence is typed; Enter adds
  // a line of code, and Tab in it writes a tab rather than leave the text.
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("x = 1");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```");

  const typed = [
    "**negrito**",
    "*itálico*",
    "~~riscado~~",
    "`código`",
    "[site](https://example.org)",
    "- item",
    "1. primeiro",
    "```",
    "\tx = 1",
    "```",
  ];
  await expect.poll(() => linesOf(text)).toEqual(typed);
  // The block's three lines on the code band, fences included.
  const code = text.locator('[data-looks~="code"]');
  await expect(code).toHaveCount(3);
  await expect(code.nth(1)).toContainText("x = 1");

  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, typed.join("\n"));
});

test("the @ list is worked by the keyboard and puts the person in the comment", async ({
  page,
}) => {
  await answerPeople(page);
  await openHarness(page);
  const comment = region(page, "Comentário");
  const text = await compactEditor(comment);

  await text.click();
  await page.keyboard.type("Oi @an");
  const list = page.getByRole("listbox", { name: "Pessoas para mencionar" });
  await expect(list).toBeVisible();
  await expect(list).not.toHaveAttribute("aria-busy", "true");
  const options = list.getByRole("option");
  await expect(options).toHaveCount(2);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(
    comment.getByRole("status").filter({ hasText: "pessoas encontradas" }),
  ).toHaveText("2 pessoas encontradas");
  expect(await onTop(list)).toBe(true);
  expect(
    await list.evaluate((element) => {
      const edge = element.getBoundingClientRect().right;
      return [...element.querySelectorAll("[role=option] *")].every(
        (part) => part.getBoundingClientRect().right <= edge + 0.5,
      );
    }),
  ).toBe(true);
  // The text says which person is highlighted, as a combobox's input does.
  await expect(text).toHaveAttribute("aria-autocomplete", "list");
  await expect(text).toHaveAttribute(
    "aria-activedescendant",
    (await options.first().getAttribute("id"))!,
  );

  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(text).toHaveAttribute(
    "aria-activedescendant",
    (await options.nth(1).getAttribute("id"))!,
  );
  // Enter picks the person; it does not send the comment. The name is
  // written as text, drawn as a mention.
  await page.keyboard.press("Enter");
  await expect(list).toBeHidden();
  await expect(text.locator('[data-look="mention"]')).toHaveText("@andre");
  await expect(text).toHaveText("Oi @andre");
  await expect(text).not.toHaveAttribute("aria-activedescendant");

  // Escape dismisses the list for that @, and it stays dismissed.
  await page.keyboard.type("e @a");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await page.keyboard.type("n");
  await expect(list).toBeHidden();

  // Out of the text and back, as Discord's list does: a click anywhere in
  // the last "@an" lists the people for the whole name again, right after
  // the `@` too, and a click outside it does not.
  await page.keyboard.press("Tab");
  await expect(text).not.toBeFocused();
  await clickInWord(text, "e @an", 4);
  await expect(list).toBeVisible();
  await expect(list).not.toHaveAttribute("aria-busy", "true");
  await expect(list.getByRole("option")).toHaveCount(2);
  await clickInWord(text, "Oi", 1);
  await expect(list).toBeHidden();
  await clickInWord(text, "e @an", 3);
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await moveCaret(page, text, "End", "line end");

  await expect(sentText(comment)).toHaveAttribute("data-count", "0");
  await comment.getByRole("button", { name: "Enviar" }).click();
  await expectSent(comment, 1, "Oi @andre e @an");
});

test("a comment keeps its markers in sight and formats what is between them, as Discord does", async ({
  page,
}) => {
  await openHarness(page);
  const comment = region(page, "Comentário");
  const text = await compactEditor(comment);
  await text.click();
  const typed = ["linha", "um **x** e ||segredo|| e `**y**`"];
  await page.keyboard.type(typed[0]);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(typed[1]);

  // Every character typed is there: the asterisks, the bars, the backticks.
  const lines = text.locator("[data-line]");
  await expect(lines).toHaveText(typed);
  // The word between the asterisks is bold; the asterisks are not, and are
  // dimmer than the text.
  const strong = text.locator('[data-look="strong"]');
  await expect(strong).toHaveText("x");
  const markers = text.locator('[data-look="marker"]');
  await expect(markers).toHaveText(["**", "**"]);
  const weight = (locator: Locator) =>
    locator.evaluate((element) => Number(getComputedStyle(element).fontWeight));
  const color = (locator: Locator) =>
    locator.evaluate((element) => getComputedStyle(element).color);
  expect(await weight(strong)).toBeGreaterThanOrEqual(600);
  expect(await weight(markers.first())).toBeLessThan(600);
  expect(await color(markers.first())).not.toBe(await color(strong));
  // The spoiler on its band, its bars kept; the code in its chip, with the
  // asterisks inside it left alone.
  const spoiler = text.locator('[data-look="spoiler"]');
  await expect(spoiler).toHaveText("segredo");
  expect(
    await spoiler.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    ),
  ).not.toBe("rgba(0, 0, 0, 0)");
  await expect(text.locator('[data-look="spoilerOpen"]')).toHaveText("||");
  const code = text.locator('[data-look="code"]');
  await expect(code).toHaveText("**y**");
  expect(
    await code.evaluate((element) => getComputedStyle(element).fontFamily),
  ).toMatch(/mono/i);
  await expect(strong).toHaveCount(1);

  // A fenced block: its fences and language stay, its lines are code, and
  // no line changes height as it becomes code.
  for (const line of ["```js", "const a = 1;", "```"]) {
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type(line);
  }
  await expect(lines).toHaveCount(5);
  await expect(lines.nth(3)).toHaveAttribute("data-looks", /\bcode\b/);
  await expect(text.locator(".hljs-keyword")).toHaveText("const", {
    timeout: 10_000,
  });
  const heights = await lines.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().height),
  );
  for (const height of heights)
    expect(Math.abs(height - heights[0])).toBeLessThan(1.5);

  // Ctrl+B wraps the selected word in `**`, and takes them away again.
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("palavra");
  for (let step = 0; step < "palavra".length; step++)
    await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(lines.last()).toHaveText("**palavra**");
  await expect(strong.last()).toHaveText("palavra");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(lines.last()).toHaveText("palavra");

  // What is sent is what was typed.
  await comment.getByRole("button", { name: "Enviar" }).click();
  await expectSent(
    comment,
    1,
    [...typed, "```js", "const a = 1;", "```", "palavra"].join("\n"),
  );
});

test("an emoji lands at the caret, from the picker in a comment and in the review, and by its shortcode in the review", async ({
  page,
}) => {
  await openHarness(page);
  const comment = region(page, "Comentário");
  const text = await compactEditor(comment);
  await text.click();
  await page.keyboard.type("Olá ");

  const picker = page.locator("em-emoji-picker");
  async function pick() {
    await expect(picker).toBeVisible({ timeout: 15_000 });
    await picker.locator("input").fill("grinning");
    await picker
      .getByRole("button", { name: "😀", exact: true })
      .first()
      .click();
    await expect(picker).toBeHidden();
  }

  await comment.getByRole("button", { name: "Inserir emoji" }).click();
  await pick();
  // Back in the text, after the emoji, drawn as Twemoji over the glyph.
  await expect(text).toBeFocused();
  await expect(text.locator("[data-twemoji]")).toHaveText("😀");
  await page.keyboard.type("!");
  await comment.getByRole("button", { name: "Enviar" }).click();
  await expectSent(comment, 1, "Olá 😀!");

  const review = region(page, "Resenha");
  const full = await fullEditor(review, "Resenha");
  await full.click();
  await page.keyboard.type("Bom jogo ");
  await review.getByRole("button", { name: "Inserir emoji" }).click();
  await pick();
  await expect(full).toBeFocused();
  // `:` and two letters list emoji there too, as in the compact field (the
  // list showing says their data is here), and a whole `:shortcode:`
  // becomes its emoji as it is typed.
  await page.keyboard.type(" :fi");
  const emojiList = page.getByRole("listbox", { name: "Emojis para inserir" });
  await expect(emojiList).toBeVisible();
  // Closed, then a click back between its letters lists them again.
  await page.keyboard.press("Escape");
  await expect(emojiList).toBeHidden();
  await clickInWord(full, ":fi", 2);
  await expect(emojiList).toBeVisible();
  await moveCaret(page, full, "End", "line end");
  await expect(emojiList).toBeVisible();
  await page.keyboard.type("re:");
  await expect(emojiList).toBeHidden();
  await expect.poll(() => linesOf(full)).toEqual(["Bom jogo 😀 🔥"]);
  await expect(full.locator("[data-twemoji]")).toHaveCount(2);
  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, "Bom jogo 😀 🔥");
});

test("a paste in the full editor is its text: Markdown as typed, a web page's words, an address over words their link, a long text whole and drawn", async ({
  page,
}) => {
  await openHarness(page);
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  await text.click();

  // Markdown comes in as it was written, and is drawn as the page reads it.
  await paste(text, { "text/plain": "**forte** e _leve_\n\n- um\n- dois" });
  await expect
    .poll(() => linesOf(text))
    .toEqual(["**forte** e _leve_", "", "- um", "- dois"]);
  await expect(text.locator('[data-look="strong"]')).toHaveText("forte");
  await expect(text.locator('[data-look="emphasis"]')).toHaveText("leve");

  // A web page's copy is its plain text: nothing of its HTML, neither the
  // formatting nor the picture. Shift+Enter starts a line with no marker
  // after the list's last item.
  await pressBeforeSelectionChange(page, "ControlOrMeta+End", "Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await paste(text, {
    "text/html":
      '<p><b>negrito</b> <i>torto</i> <font color="red">cor</font><img src="http://example.com/a.png" alt="a"></p>',
    "text/plain": "negrito torto cor",
  });
  // With HTML alone, its words, a line per block.
  await page.keyboard.press("Shift+Enter");
  await paste(text, { "text/html": "<p><b>um</b> e</p><p>outro</p>" });

  // An address pasted over words makes them its link.
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("site");
  await page.keyboard.press("Shift+Home");
  await expect.poll(() => selectedText(text)).toBe("site");
  await paste(text, { "text/plain": "https://example.com" });
  await expect(text.locator('[data-look="link"]')).toHaveText("site");

  const typed = [
    "**forte** e _leve_",
    "",
    "- um",
    "- dois",
    "",
    "negrito torto cor",
    "um e",
    "outro",
    "[site](https://example.com)",
  ];
  await expect.poll(() => linesOf(text)).toEqual(typed);
  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, typed.join("\n"));

  // A one-line field takes the lines as spaces.
  const thought = region(page, "Pensamento");
  const line = await compactEditor(thought);
  await line.click();
  await paste(line, { "text/plain": "linha um\nlinha dois" });
  await expect(line).toHaveText("linha um linha dois");
  await thought.getByRole("button", { name: "Salvar" }).click();
  await expectSent(thought, 1, "linha um linha dois");

  // A long Markdown paste in the showcase, past the 2000 characters above
  // which the text is read again only after a pause: it comes in whole,
  // and its formatting is drawn once it has been read. The same again
  // would pass the harness showcase's 4000, and is refused whole.
  const long = Array.from(
    { length: 80 },
    (_, index) => `linha ${index + 1} com **forte** no meio`,
  );
  expect(long.join("\n").length).toBeGreaterThan(2000);
  const showcase = region(page, "Vitrine");
  await showcase.getByRole("button", { name: "Editar a vitrine" }).click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  const canvas = await fullEditor(dialog, "Vitrine");
  await canvas.click();
  await paste(canvas, { "text/plain": long.join("\n") });
  await expect.poll(() => linesOf(canvas)).toEqual(long);
  await expect(canvas.locator('[data-look="strong"]')).toHaveCount(long.length);
  await paste(canvas, { "text/plain": long.join("\n") });
  await expect(
    dialog.getByText("Limite de caracteres atingido."),
  ).toBeVisible();
  await expect.poll(() => linesOf(canvas)).toEqual(long);
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  await expectSent(showcase, 1, long.join("\n"));
});

test("a drop into a comment is its text, a line per line, its looks in place", async ({
  page,
}) => {
  await openHarness(page);
  const comment = region(page, "Comentário");
  const text = await compactEditor(comment);
  // HTML alone: its line breaks inside a paragraph and its `<br>` are
  // lines, never a break held inside one line, which shifted every look
  // after it, nor words run together.
  await drop(text, { "text/html": "<p>**um**<br>dois</p><p>a\nb</p>" });
  const lines = text.locator("[data-line]");
  await expect(lines).toHaveText(["**um**", "dois", "a", "b"]);
  await expect(text.locator('[data-look="strong"]')).toHaveText("um");
  await comment.getByRole("button", { name: "Enviar" }).click();
  await expectSent(comment, 1, "**um**\ndois\na\nb");

  // With plain text beside it, the plain text.
  await text.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(lines).toHaveText([""]);
  await drop(text, {
    "text/plain": "*leve*\ntrês",
    "text/html": "<p><b>outra</b> coisa</p>",
  });
  await expect(lines).toHaveText(["*leve*", "três"]);
  await expect(text.locator('[data-look="emphasis"]')).toHaveText("leve");

  // A one-line field takes the lines as spaces.
  const thought = region(page, "Pensamento");
  const line = await compactEditor(thought);
  await drop(line, { "text/html": "<p>linha um</p><p>linha dois</p>" });
  await expect(line).toHaveText("linha um linha dois");
  await thought.getByRole("button", { name: "Salvar" }).click();
  await expectSent(thought, 1, "linha um linha dois");
});

test("the counter measures the stored text and the limit holds", async ({
  page,
}) => {
  await openHarness(page, { review: "a".repeat(4995) });

  // A thought counts its Markdown: bold is four characters more, and the
  // four are there to see.
  const thought = region(page, "Pensamento");
  const line = await compactEditor(thought);
  const counter = thought.locator("footer small");
  // The same two letters, plain and then bold. Typed with the bold on rather
  // than selected and made bold: a phone's keyboard has no End to leave a
  // selection with. Ctrl+B with nothing selected writes `****` with the
  // caret inside, as Discord does.
  await line.click();
  await page.keyboard.type("oi");
  await expect(counter).toHaveText("2/100");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(counter).toHaveText("0/100");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(line).toHaveText("****");
  await expect(counter).toHaveText("4/100");
  await page.keyboard.type("oi");
  await expect(line).toHaveText("**oi**");
  await expect(line.locator('[data-look="strong"]')).toHaveText("oi");
  await expect(counter).toHaveText("6/100");
  // Bold off again (the caret steps past the closing `**`), then past the
  // limit.
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type(" " + "b".repeat(100));
  await expect(counter).toHaveText("100/100");
  await expect(counter).toHaveAttribute("data-warning", "");
  await expect(
    thought.getByText("Limite de caracteres atingido."),
  ).toBeVisible();
  await thought.getByRole("button", { name: "Salvar" }).click();
  await expectSent(thought, 1, `**oi** ${"b".repeat(93)}`);

  // The review starts 5 short of its 5000: typing stops at the limit, and a
  // paste that would pass it is refused whole.
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  await text.click();
  await moveCaret(page, text, "ControlOrMeta+End", "text end");
  await page.keyboard.type("bcdefgh");
  await expect(
    review.getByText("Limite de caracteres atingido."),
  ).toBeVisible();
  // The full editor's counter is at its foot, on a phone as on a desktop.
  await expect(review.getByText("5.000/5.000", { exact: true })).toBeVisible();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await paste(text, { "text/plain": "longo demais" });
  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, `${"a".repeat(4995)}bcd`);
});

test("full screen covers the page, and its menus and tooltips open over it", async ({
  page,
}) => {
  await answerPeople(page);
  await openHarness(page);
  const review = region(page, "Resenha");
  await fullEditor(review, "Resenha");

  await review.getByRole("button", { name: "Tela cheia", exact: true }).click();
  const exit = page
    .getByRole("button", { name: "Sair da tela cheia" })
    .filter({ has: page.locator("svg") });
  await expect(exit).toBeFocused();
  const text = page.getByRole("textbox", { name: "Resenha", exact: true });
  await expect(text).toBeVisible();
  expect(await onTop(text)).toBe(true);
  // Nothing of the page shows through: the window's corners, the one the
  // phone's floating button sits in too, are the full screen's, and the
  // scrollbar's strip is veiled with it (it fades in with the root).
  expect(await coveredByFullScreen(text)).toEqual([true, true]);
  await expect.poll(() => scrollbarStripVeiled(page)).toBe(true);

  await page.getByRole("button", { name: "Título", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  expect(await onTop(menu.getByRole("menuitem").first())).toBe(true);
  // The menu takes its own Escape: full screen stays.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(fullScreen(page)).toBeVisible();

  // A tooltip belongs to a pointer that hovers; a finger has none.
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
    await page.getByRole("button", { name: "Negrito (Ctrl+B)" }).hover();
    const tip = page.locator(".app-tooltip[data-open]");
    await expect(tip).toHaveText("Negrito (Ctrl+B)");
    expect(await onTop(tip)).toBe(true);
  }

  await exit.click();
  await expect(
    review.getByRole("button", { name: "Tela cheia", exact: true }),
  ).toBeFocused();

  // In a dialog: the full screen is drawn in the dialog's portal, so the "+"
  // menu and the @ list still open over it.
  const showcase = region(page, "Vitrine");
  await showcase.getByRole("button", { name: "Editar a vitrine" }).click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  await expect(dialog).toBeVisible();
  await fullEditor(dialog, "Vitrine");
  await dialog.getByRole("button", { name: "Tela cheia", exact: true }).click();
  // Drawn again beside the dialog's popup, in its portal.
  const canvas = page.getByRole("textbox", { name: "Vitrine", exact: true });
  await expect(canvas).toBeVisible();
  expect(await onTop(canvas)).toBe(true);
  expect(await coveredByFullScreen(canvas)).toEqual([true, true]);
  await page.getByRole("button", { name: "Inserir", exact: true }).click();
  const insert = page.getByRole("menu");
  await expect(insert).toBeVisible();
  expect(
    await onTop(insert.getByRole("menuitem", { name: "Card de jogo" })),
  ).toBe(true);
  // The menu's Escape closes the menu alone: full screen and the dialog
  // stay.
  await page.keyboard.press("Escape");
  await expect(insert).toBeHidden();
  await expect(fullScreen(page)).toBeVisible();
  await expect(dialog).toBeVisible();
  await canvas.click();
  await page.keyboard.type("Feito por @an");
  const list = page.getByRole("listbox", { name: "Pessoas para mencionar" });
  await expect(list).toBeVisible();
  expect(await onTop(list.getByRole("option").first())).toBe(true);
  await page.keyboard.press("Enter");
  await expect(canvas.locator('[data-look="mention"]')).toHaveText("@ana");

  // With people listed, Escape closes the list and goes no further.
  await page.keyboard.type("e @a");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(fullScreen(page)).toBeVisible();
  await expect(dialog).toBeVisible();
  // The next leaves full screen; the dialog stays open, and the text keeps
  // its focus and its caret.
  await page.keyboard.press("Escape");
  await expect(fullScreen(page)).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(canvas).toBeFocused();
  await page.keyboard.type("n obrigado");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  await expectSent(showcase, 1, "Feito por @ana e @an obrigado");
});

test("Escape in full screen closes a menu first, then full screen, and only then the dialog", async ({
  page,
}) => {
  await openHarness(page);
  await region(page, "Vitrine")
    .getByRole("button", { name: "Editar a vitrine" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  await fullEditor(dialog, "Vitrine");
  await dialog.getByRole("button", { name: "Tela cheia", exact: true }).click();
  const frame = fullScreen(page);
  await expect(frame).toBeVisible();

  // The heading menu's Escape is its own.
  await frame.getByRole("button", { name: "Título", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(frame).toBeVisible();
  await expect(dialog).toBeVisible();

  // From the text, Escape leaves full screen, and the text keeps its focus.
  const canvas = page.getByRole("textbox", { name: "Vitrine", exact: true });
  await canvas.click();
  await page.keyboard.type("oi");
  await page.keyboard.press("Escape");
  await expect(frame).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(canvas).toBeFocused();
  // Out of full screen, with nothing open, Escape is the dialog's.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("after full screen the caret is in view where it was, the words typed just before are drawn, and undo reaches them", async ({
  page,
}) => {
  // Past 2000 characters a change is drawn by moving the looks with it,
  // and the text is read again only once the typing pauses
  // (`sourceFormattingPlugin`). Full screen makes the text's view again,
  // and the new view must still read what the old one owed.
  const lines = Array.from({ length: 250 }, (_, index) => `linha ${index + 1}`);
  expect(lines.join("\n").length).toBeGreaterThan(2000);
  await openHarness(page, { review: lines.join("\n") });
  const review = region(page, "Resenha");
  await fullEditor(review, "Resenha");
  // Found on the page, not in its section: full screen draws it elsewhere.
  const text = page.getByRole("textbox", { name: "Resenha", exact: true });
  const last = text.locator("[data-line]").last();
  await text.click();
  await moveCaret(page, text, "ControlOrMeta+End", "text end");
  await page.keyboard.type(" **fim**");

  // Full screen draws a new pane, at its top: the caret's line is
  // scrolled to, and the word typed just before is bold there.
  await review.getByRole("button", { name: "Tela cheia", exact: true }).click();
  await expect(fullScreen(page)).toBeVisible();
  await expect(last).toBeInViewport();
  await expect(last.locator('[data-look="strong"]')).toHaveText("fim");
  await last.click();
  await moveCaret(page, text, "End", "line end");
  await page.keyboard.type(" _mais_");

  // Escape from the text, at once, before the pause that has the text read
  // again, leaves full screen with the caret where it was, in view, the
  // word just typed drawn all the same, and typing goes on there. The look
  // is checked before typing again, which would start a new wait.
  await page.keyboard.press("Escape");
  await expect(fullScreen(page)).toHaveCount(0);
  await expect(text).toBeFocused();
  await expect(last).toBeInViewport();
  await expect(last.locator('[data-look="emphasis"]')).toHaveText("mais");
  await page.keyboard.type(" ainda");
  await expect(last).toHaveText("linha 250 **fim** _mais_ ainda");

  // The history is whole: undo reaches the words typed before full screen.
  // The text loaded is outside it, so a press too many changes nothing.
  for (
    let press = 0;
    press < 6 && (await last.textContent()) !== "linha 250";
    press++
  )
    await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => linesOf(text)).toEqual(lines);
});

test("a click in the empty part of the stage puts the caret in the text", async ({
  page,
}) => {
  await openHarness(page, { review: "oi" });
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  await text.scrollIntoViewIfNeeded();
  // The stage ends at the foot, whose counter describes the text.
  const counter = page.locator(
    `[id="${await text.getAttribute("aria-describedby")}"]`,
  );
  await expect(counter).toHaveText("2/5.000");
  const foot = (await counter.locator("xpath=..").boundingBox())!;
  const line = (await text.locator("[data-line]").first().boundingBox())!;
  const stage = (await text.boundingBox())!;
  // Far below the one line, past its end, just above the foot: the text
  // itself is there, as tall as its stage.
  const x = stage.x + stage.width * 0.75;
  const y = foot.y - 12;
  expect(y).toBeGreaterThan(line.y + line.height + 40);
  expect(
    await text.evaluate(
      (element, [left, top]) => {
        const hit = document.elementFromPoint(left, top);
        return Boolean(hit && element.contains(hit));
      },
      [x, y],
    ),
  ).toBe(true);

  await page.mouse.click(x, y);
  await expect(text).toBeFocused();
  await page.keyboard.type("!");
  await expect.poll(() => linesOf(text)).toEqual(["oi!"]);
});

test("the page behind keeps its scroll lock, under the dialog with the editor in it and after full screen", async ({
  page,
}) => {
  await openHarness(page);
  // What a scroll lock writes: Base UI's on the root or the body (a
  // dialog's), full screen's on the body.
  const lock = () =>
    page.evaluate(() => {
      const { documentElement: root, body } = document;
      return {
        root: [root.style.overflowX, root.style.overflowY],
        body: [body.style.overflowX, body.style.overflowY],
      };
    });

  // On the page, full screen gives back what it found.
  const review = region(page, "Resenha");
  await fullEditor(review, "Resenha");
  const free = await lock();
  await review.getByRole("button", { name: "Tela cheia", exact: true }).click();
  const exit = page
    .getByRole("button", { name: "Sair da tela cheia" })
    .filter({ has: page.locator("svg") });
  await expect(exit).toBeFocused();
  // Escape from its button leaves full screen, focus back on the button.
  await page.keyboard.press("Escape");
  await expect(fullScreen(page)).toHaveCount(0);
  await expect(
    review.getByRole("button", { name: "Tela cheia", exact: true }),
  ).toBeFocused();
  await expect.poll(lock).toEqual(free);

  // A dialog locks the page, and the editor loaded in it leaves the lock
  // as it was, through full screen and out of it.
  await region(page, "Vitrine")
    .getByRole("button", { name: "Editar a vitrine" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  await fullEditor(dialog, "Vitrine");
  await expect.poll(lock).not.toEqual(free);
  const locked = await lock();
  await dialog.getByRole("button", { name: "Tela cheia", exact: true }).click();
  await expect(exit).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(fullScreen(page)).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Tela cheia", exact: true }),
  ).toBeFocused();
  await expect.poll(lock).toEqual(locked);
});

test.describe("Enter under a mouse", () => {
  test.use({
    isMobile: false,
    hasTouch: false,
    viewport: { width: 1280, height: 800 },
  });

  test("sends a comment, while Shift+Enter, a list and the @ list keep it", async ({
    page,
  }) => {
    await answerPeople(page);
    await openHarness(page);
    expect(
      await page.evaluate(() => matchMedia("(pointer: fine)").matches),
    ).toBe(true);
    const comment = region(page, "Comentário");
    const text = await compactEditor(comment);
    await text.click();
    await page.keyboard.type("primeira");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("segunda");
    await expect(sentText(comment)).toHaveAttribute("data-count", "0");
    await page.keyboard.press("Enter");
    await expectSent(comment, 1, "primeira\nsegunda");

    // In a list, Enter writes the next item's marker.
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("- um");
    await page.keyboard.press("Enter");
    await page.keyboard.type("dois");
    await expect(text.locator("[data-line]")).toHaveText(["- um", "- dois"]);
    await expect(text.locator('[data-look="marker"]')).toHaveText(["-", "-"]);
    await expect(sentText(comment)).toHaveAttribute("data-count", "1");
    // Mod+Enter sends from anywhere.
    await page.keyboard.press("ControlOrMeta+Enter");
    await expectSent(comment, 2, "- um\n- dois");

    // A line inside a spoiler starts with the spoiler's tag on the page, so
    // it is no list item: its dash is covered with the words, and Enter
    // sends rather than writing a marker.
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("||Plot:");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("- Aerith morre||");
    await expect(text.locator('[data-look="marker"]')).toHaveCount(0);
    await expect(text.locator('[data-look="spoiler"]')).toHaveText([
      "Plot:",
      "- Aerith morre",
    ]);
    await page.keyboard.press("Enter");
    await expectSent(comment, 3, "||Plot:\n- Aerith morre||");

    // The thought, one line: Enter submits its form.
    const thought = region(page, "Pensamento");
    const line = await compactEditor(thought);
    await line.click();
    await page.keyboard.type("jogando agora");
    await page.keyboard.press("Enter");
    await expectSent(thought, 1, "jogando agora");
  });
});

test.describe("Enter under a finger", () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });

  test("breaks the line, and the send button sends", async ({ page }) => {
    await openHarness(page);
    expect(
      await page.evaluate(() => matchMedia("(pointer: fine)").matches),
    ).toBe(false);
    const comment = region(page, "Comentário");
    const text = await compactEditor(comment);
    await text.tap();
    await page.keyboard.type("linha um");
    await page.keyboard.press("Enter");
    await page.keyboard.type("linha dois");
    // A line of the text each, as typed.
    await expect(text.locator("[data-line]")).toHaveText([
      "linha um",
      "linha dois",
    ]);
    await expect(sentText(comment)).toHaveAttribute("data-count", "0");
    await comment.getByRole("button", { name: "Enviar" }).tap();
    await expectSent(comment, 1, "linha um\nlinha dois");
  });
});

test("Enter goes on with a quote and a list, Shift+Enter writes a line with no marker, and Backspace takes a marker whole", async ({
  page,
}) => {
  await openHarness(page);
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  await text.click();

  // A quote's next line starts with its `> `, as typed.
  await page.keyboard.type("> citação");
  await page.keyboard.press("Enter");
  await expect.poll(() => linesOf(text)).toEqual(["> citação", "> "]);
  await page.keyboard.type("segunda");
  await expect(text.locator('[data-looks~="quote"]')).toHaveCount(2);
  // Enter on a quote's line with nothing past its `> ` ends the quote.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => linesOf(text))
    .toEqual(["> citação", "> segunda", ""]);
  // Backspace right after a marker takes all of it, not its last
  // character.
  await page.keyboard.type("> ");
  await page.keyboard.press("Backspace");
  await expect
    .poll(() => linesOf(text))
    .toEqual(["> citação", "> segunda", ""]);

  // A list goes on with its marker; Shift+Enter writes a line with none.
  await page.keyboard.press("Enter");
  await page.keyboard.type("- um");
  await page.keyboard.press("Enter");
  await page.keyboard.type("dois");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("sem marcador");
  const typed = [
    "> citação",
    "> segunda",
    "",
    "- um",
    "- dois",
    "sem marcador",
  ];
  await expect.poll(() => linesOf(text)).toEqual(typed);

  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, typed.join("\n"));
});

test("the game tools write their shortcode through the catalogue search, and edit the one under the caret", async ({
  page,
}) => {
  await answerGames(page);
  await openHarness(page);
  const showcase = region(page, "Vitrine");
  await showcase.getByRole("button", { name: "Editar a vitrine" }).click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  const text = await fullEditor(dialog, "Vitrine");
  const games = text.locator('[data-look="game"]');

  /** A game tool from the "+" menu, its picker searching the catalogue. */
  async function openTool(name: string) {
    await dialog.getByRole("button", { name: "Inserir", exact: true }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
    const picker = page.getByRole("dialog", { name });
    await expect(picker).toBeVisible();
    await picker
      .getByRole("searchbox", { name: "Buscar jogos" })
      .fill("e2e game");
    return picker;
  }
  const result = (picker: Locator, name: string) =>
    picker.getByRole("button", { name, exact: true });

  // A card is the game picked, by its slug, drawn as a game.
  await text.click();
  let picker = await openTool("Card de jogo");
  await result(picker, "E2E Game 01").click();
  await expect(picker).toBeHidden();
  await expect.poll(() => linesOf(text)).toEqual(["!game(e2e-game-1)"]);
  await expect(games).toHaveText(["e2e-game-1"]);

  // With the caret in it, the tool changes that card rather than add one,
  // and says which game the card holds now.
  await games.first().click();
  picker = await openTool("Card de jogo");
  await expect(picker.getByText(/^Agora: E2e Game 1$/i)).toBeVisible();
  await result(picker, "E2E Game 02").click();
  await expect(picker).toBeHidden();
  await expect.poll(() => linesOf(text)).toEqual(["!game(e2e-game-2)"]);

  // A grid is the games gathered.
  await moveCaret(page, text, "End", "line end");
  await page.keyboard.press("Enter");
  picker = await openTool("Grade de jogos");
  await result(picker, "E2E Game 01").click();
  await result(picker, "E2E Game 02").click();
  await picker.getByRole("button", { name: "Inserir", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect
    .poll(() => linesOf(text))
    .toEqual(["!game(e2e-game-2)", "!game:grid(e2e-game-1, e2e-game-2)"]);
  await expect(games).toHaveText(["e2e-game-2", "e2e-game-1, e2e-game-2"]);

  // With the caret in it, the picker opens with its games picked, and
  // applying writes the ones left.
  await games.last().click();
  picker = await openTool("Grade de jogos");
  await expect(
    picker.getByRole("list", { name: "Escolhidos" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(result(picker, "E2E Game 01")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(result(picker, "E2E Game 02")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await result(picker, "E2E Game 02").click();
  await picker.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect
    .poll(() => linesOf(text))
    .toEqual(["!game(e2e-game-2)", "!game:grid(e2e-game-1)"]);

  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  await expectSent(showcase, 1, "!game(e2e-game-2)\n!game:grid(e2e-game-1)");
});

test("the + menu's Mencionar writes an @ that lists people as a name follows", async ({
  page,
}) => {
  // Tapped on a phone: there the menu takes the focus back for a moment
  // after writing the @, which closed the list for it before it had
  // anything to show (2026-10-25).
  const touch = Boolean(test.info().project.use.hasTouch);
  const press = (target: Locator) => (touch ? target.tap() : target.click());
  await answerPeople(page);
  await openHarness(page);
  const showcase = region(page, "Vitrine");
  await showcase.getByRole("button", { name: "Editar a vitrine" }).click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  const text = await fullEditor(dialog, "Vitrine");
  await text.click();
  await page.keyboard.type("Oi ");
  await press(dialog.getByRole("button", { name: "Inserir", exact: true }));
  await press(page.getByRole("menuitem", { name: "Mencionar" }));
  await expect.poll(() => linesOf(text)).toEqual(["Oi @"]);
  await expect(text).toBeFocused();
  await page.keyboard.type("an");
  await expect(
    page.getByRole("listbox", { name: "Pessoas para mencionar" }),
  ).toBeVisible();
});

test("a typed `- [x]` draws its item done in the showcase, its box as written", async ({
  page,
}) => {
  await openHarness(page);
  const showcase = region(page, "Vitrine");
  await showcase.getByRole("button", { name: "Editar a vitrine" }).click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  const text = await fullEditor(dialog, "Vitrine");
  await text.click();
  await page.keyboard.type("- [x] Platinar");
  // Enter writes the next item with an empty box.
  await page.keyboard.press("Enter");
  await page.keyboard.type("Zerar");
  await expect
    .poll(() => linesOf(text))
    .toEqual(["- [x] Platinar", "- [ ] Zerar"]);

  // The page mutes and strikes a ticked item; the field draws its words
  // so, and keeps the dash and the box, dimmed as markers.
  const done = text.locator('[data-look="done"]');
  await expect(done).toHaveText(["Platinar"]);
  expect(
    await done.evaluate(
      (element) => getComputedStyle(element).textDecorationLine,
    ),
  ).toContain("line-through");
  await expect(text.locator('[data-look="marker"]')).toHaveText([
    "-",
    "[x]",
    "-",
    "[ ]",
  ]);

  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  await expectSent(showcase, 1, "- [x] Platinar\n- [ ] Zerar");
});

test.describe("accessibility", () => {
  // Motion off, as in accessibility.spec.ts: axe reads colours mid-fade.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("the editors have no serious accessibility failures", async ({
    page,
  }) => {
    await answerPeople(page);
    await openHarness(page, { review: "Uma **resenha** com `código`." });
    await fullEditor(region(page, "Resenha"), "Resenha");
    for (const name of ["Comentário", "Bio", "Pensamento"])
      await compactEditor(region(page, name));

    // Base UI's focus guards are left out, and nothing else: the empty spans
    // every open Base UI popup (a popover, a menu, a select) is bracketed
    // by, hidden from screen readers and focusable so that Tab into or out
    // of the popup lands on them and is moved on at once. axe reads that as
    // a hidden element taking focus (`aria-hidden-focus`). They are the
    // library's, the same on every popup of the site, and the people list
    // takes no focus at all: the text keeps it.
    const scan = async () => {
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .exclude("[data-base-ui-focus-guard]")
        .analyze();
      const serious = results.violations.filter(
        (violation) =>
          violation.impact === "serious" || violation.impact === "critical",
      );
      const summary = serious
        .map(
          (violation) =>
            `${violation.id} (${violation.impact}, ${violation.nodes.length}x): ${violation.help}\n    ${violation.nodes[0]?.target.join(" ")}`,
        )
        .join("\n  ");
      expect(serious, `\n  ${summary}`).toEqual([]);
    };
    await scan();

    // With the @ list open over the comment.
    const comment = region(page, "Comentário");
    await (await compactEditor(comment)).click();
    await page.keyboard.type("@an");
    await expect(
      page.getByRole("listbox", { name: "Pessoas para mencionar" }),
    ).toBeVisible();
    await scan();
  });
});

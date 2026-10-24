import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The rich text editors on their test page (docs/architecture/rich-text.md,
 * phase 1): `/harness/rich-text`, which only the harness serves. The full
 * editor holds a review and, in a dialog, the showcase; the compact field a
 * comment, a bio and a thought. Each section shows what its form sent, so
 * these read the stored Markdown rather than the editor's markup.
 *
 * The `@` people are answered here (`page.route`), so nothing depends on
 * who is in the test database.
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

async function sent(section: Locator) {
  return (await sentText(section).textContent()) ?? "";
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

test("the shortcuts format the review and its form sends the stored Markdown", async ({
  page,
}) => {
  await openHarness(page);
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  const bold = review.getByRole("button", { name: "Negrito (Ctrl+B)" });

  await text.click();
  await page.keyboard.type("negrito");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(text.locator("strong")).toHaveText("negrito");
  await expect(bold).toHaveAttribute("aria-pressed", "true");

  await pressBeforeSelectionChange(page, "End", "Enter");
  await expect(text.locator("strong")).toHaveText("negrito");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(bold).toHaveAttribute("aria-pressed", "false");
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

  // Ctrl+K asks for the address of the words selected.
  await page.keyboard.type("site");
  await pressBeforeSelectionChange(page, "Shift+Home", "ControlOrMeta+k");
  const linkForm = page.getByRole("dialog", { name: "Link (Ctrl+K)" });
  await expect(linkForm).toBeVisible();
  await linkForm.getByLabel("Endereço do link").fill("example.com");
  await linkForm.getByRole("button", { name: "Inserir" }).click();
  await expect(linkForm).toBeHidden();
  await expect(text.locator("a")).toHaveText("site");
  await expect(text).toBeFocused();

  await moveCaret(page, text, "End", "line end");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+l");
  await page.keyboard.type("item");
  await expect(text.locator("ul > li")).toHaveText("item");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+o");
  await page.keyboard.type("primeiro");
  await expect(text.locator("ol > li")).toHaveText("primeiro");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+c");
  await page.keyboard.type("x = 1");
  await expect(text.locator("pre")).toHaveText("x = 1");

  await review.getByRole("button", { name: "Enviar" }).click();
  await expect(sentText(review)).toHaveAttribute("data-count", "1");
  expect(await sent(review)).toBe(
    [
      "**negrito**",
      "*itálico*",
      "~~riscado~~",
      "`código`",
      "[site](https://example.com)",
      "- item",
      "1. primeiro",
      "```\nx = 1\n```",
    ].join("\n\n"),
  );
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

test("an emoji from the picker lands at the caret, in a comment and in the review", async ({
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
  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, "Bom jogo 😀");
});

test("a paste reads Markdown text through the codec and HTML through the schema", async ({
  page,
}) => {
  await openHarness(page);
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  await text.click();

  await paste(text, { "text/plain": "**forte** e _leve_\n\n- um\n- dois" });
  await expect(text.locator("strong")).toHaveText("forte");
  await expect(text.locator("em")).toHaveText("leve");
  await expect(text.locator("ul > li")).toHaveText(["um", "dois"]);

  // A web page's HTML: its formatting stays, what the review has no place
  // for goes, and a picture over plain http is dropped.
  await pressBeforeSelectionChange(page, "ControlOrMeta+End", "Enter");
  await page.keyboard.press("Enter");
  await paste(text, {
    "text/html":
      '<p><b>negrito</b> <i>torto</i> <font color="red">cor</font><img src="http://example.com/a.png" alt="a"></p>',
    "text/plain": "negrito torto cor",
  });
  await expect(text.locator("strong").last()).toHaveText("negrito");
  await expect(text.locator("em").last()).toHaveText("torto");
  await expect(text.locator("img")).toHaveCount(0);
  await expect(text.locator("font")).toHaveCount(0);

  await review.getByRole("button", { name: "Enviar" }).click();
  await expect(sentText(review)).toHaveAttribute("data-count", "1");
  expect(await sent(review)).toBe(
    "**forte** e *leve*\n\n- um\n- dois\n\n**negrito** *torto* cor",
  );

  // A one-line field takes the lines as spaces.
  const thought = region(page, "Pensamento");
  const line = await compactEditor(thought);
  await line.click();
  await paste(line, { "text/plain": "linha um\nlinha dois" });
  await expect(line).toHaveText("linha um linha dois");
  await thought.getByRole("button", { name: "Salvar" }).click();
  await expectSent(thought, 1, "linha um linha dois");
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

  await page.getByRole("button", { name: "Título" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  expect(await onTop(menu.getByRole("menuitem").first())).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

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
  await page.keyboard.press("Escape");
  await canvas.click();
  await page.keyboard.type("Feito por @an");
  const list = page.getByRole("listbox", { name: "Pessoas para mencionar" });
  await expect(list).toBeVisible();
  expect(await onTop(list.getByRole("option").first())).toBe(true);
  await page.keyboard.press("Enter");
  await expect(canvas.locator(".md-mention")).toHaveText("@ana");
  await page.keyboard.type("obrigado");
  await page
    .getByRole("button", { name: "Sair da tela cheia" })
    .filter({ has: page.locator("svg") })
    .click();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  await expectSent(showcase, 1, "Feito por @ana obrigado");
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

test("Editar código reads a source block again", async ({ page }) => {
  await openHarness(page, { review: "<div>oi</div>\n\nantes" });
  const review = region(page, "Resenha");
  const text = await fullEditor(review, "Resenha");
  await expect(text.getByText("Bloco em Markdown")).toBeVisible();
  await expect(text.getByText("<div>oi</div>")).toBeVisible();

  // Still outside the review's dialect: it stays a source block.
  await text.getByRole("button", { name: "Editar código" }).click();
  const code = text.getByLabel("Código", { exact: true });
  await expect(code).toHaveValue("<div>oi</div>");
  await code.fill("<div>tchau</div>");
  await text.getByRole("button", { name: "Aplicar" }).click();
  await expect(text.getByText("<div>tchau</div>")).toBeVisible();

  // Now it fits: it becomes the review's own text.
  await text.getByRole("button", { name: "Editar código" }).click();
  await text.getByLabel("Código", { exact: true }).fill("**oi**");
  await text.getByRole("button", { name: "Aplicar" }).click();
  await expect(text.getByText("Bloco em Markdown")).toHaveCount(0);
  await expect(text.locator("strong")).toHaveText("oi");

  await review.getByRole("button", { name: "Enviar" }).click();
  await expectSent(review, 1, "**oi**\n\nantes");
});

test("a checklist's box sits beside its words, and ticking it is saved", async ({
  page,
}) => {
  await openHarness(page, { showcase: "- [ ] Zerar\n- [x] Platinar" });
  const showcase = region(page, "Vitrine");
  await showcase.getByRole("button", { name: "Editar a vitrine" }).click();
  const dialog = page.getByRole("dialog", { name: "Vitrine" });
  const text = await fullEditor(dialog, "Vitrine");
  const items = text.locator("li[data-checked]");
  await expect(items).toHaveCount(2);
  for (const item of await items.all()) {
    const box = (await item.getByRole("checkbox").boundingBox())!;
    const words = (await item.locator(":scope > div").boundingBox())!;
    // On the words' first line, before them.
    expect(box.x + box.width).toBeLessThanOrEqual(words.x);
    expect(Math.abs(box.y + box.height / 2 - (words.y + 10))).toBeLessThan(8);
  }
  await items.first().getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expectSent(showcase, 1, "- [x] Zerar\n- [x] Platinar");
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

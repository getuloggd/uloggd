import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { openingTags, squash } from "../../../helpers/jsx-source";

/**
 * The inbox is the bell's dropdown, not a modal.
 *
 * It opened as a dialog in the middle of the window under a veil, with a
 * subtitle and a close button, and the owner found it strange beside the
 * header's other menus (2026-10-25: "deveria ser um dropdown e não um
 * modal"). It is a non-modal popover under the bell now, in the menus'
 * panel, its list scrolling inside the room under the bell; the moderation
 * reason a notice opens is still a dialog, beside it.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");
const FILE = "src/features/notifications/components/notification-center.tsx";

test("the inbox opens as a popover under the bell, with no veil", async () => {
  const source = await read(FILE);
  const [content] = openingTags(source, /<Popover\.Content\b/g);
  assert.ok(content, "the inbox is a Popover.Content");
  const tag = squash(content.tag);
  // Under the bell, its end on the bell's end, as the create menu.
  assert.ok(tag.includes('side="bottom"'), tag);
  assert.ok(tag.includes('align="end"'), tag);
  assert.ok(tag.includes("className={PANEL}"), tag);
  // Not modal: the root names no `modal`, so the page keeps its scroll and
  // its clicks.
  const [root] = openingTags(source, /<Popover\.Root\b/g);
  assert.ok(root);
  assert.doesNotMatch(root.tag, /\bmodal\b/);

  // The menus' panel at 400px, or the window less 12px a side.
  const panel = squash(
    source.match(/const PANEL = menuPanelClass\(([\s\S]*?)\);\s*\n/)?.[1] ?? "",
  );
  assert.ok(panel.includes("w-[min(400px,calc(100vw-24px))]"), panel);
  assert.ok(panel.includes("flex-col"), panel);

  // The only veil left is the moderation reason's dialog: one overlay, and
  // it is that dialog's.
  const overlays = openingTags(source, /<Dialog\.Overlay\b/g);
  assert.equal(overlays.length, 1);
  assert.match(overlays[0].tag, /notification-detail-backdrop/);
  assert.doesNotMatch(source, /notification-dialog\b|notification-backdrop/);
});

test("the list scrolls under the panel's header, in the popups' scrollbar", async () => {
  const source = squash(await read(FILE));
  assert.ok(
    source.includes(
      '<divclassName={popupScrollClass()}aria-busy={status==="loading"}>',
    ),
  );
});

test("following a notice closes the panel; a moderation notice opens its reason beside it", async () => {
  const source = squash(await read(FILE));
  // A link closes the panel itself (it was a Dialog.Close around it).
  assert.ok(
    source.includes(
      "onClick={()=>{voidmarkRead(item);setOpen(false);}}>{content}</Link>",
    ),
  );
  // A comment's notice opens the comment's own page, a link like any other;
  // one from a server before those pages closes it on its way to the
  // comment's anchor in the thread.
  assert.ok(source.includes("constdestination=item.comment_path??item.path;"));
  assert.ok(source.includes("`/${lang}/${destination}`"));
  assert.ok(source.includes(':destination?.includes("#comment-")?('));
  assert.match(source, /functionopenComment\(href:string\)\{setOpen\(false\);/);
  // The reason's dialog is opened after the panel closes, and focus goes
  // back to the bell once it is read, since the row that opened it is gone.
  assert.ok(source.includes("setOpen(false);setDetail(item);"));
  assert.ok(
    source.includes(
      'className="notification-detail-dialog"finalFocus={trigger}',
    ),
  );
});

test("the panel has no close button and no way back but its own toggle", async () => {
  const source = await read(FILE);
  // A dropdown closes on a press outside or Escape; the preferences are a
  // toggle in the header, pressed while they show, so nothing says "Voltar".
  assert.doesNotMatch(source, /<Popover\.Close\b/);
  // The dictionaries' "Voltar" went with it; the reason dialog's X is a
  // close, not a way back.
  assert.doesNotMatch(source, /labels\.back\b/);
  assert.match(source, /<Dialog\.Close aria-label=\{t\.close\}>/);
  assert.match(source, /aria-pressed=\{view === "preferences"\}/);
  assert.doesNotMatch(source, /\btitle=/);
});

test("on a narrow phone the mark-all label wraps before the title is cut", async () => {
  const source = await read(FILE);
  // The title never shrinks; the actions' group can, and the label in it
  // breaks onto two lines rather than pushing the title to an ellipsis.
  const [title] = openingTags(source, /<Popover\.Title\b/g);
  assert.ok(title, "the panel is named by its Popover.Title");
  assert.match(title.tag, /\bshrink-0\b/);
  assert.doesNotMatch(title.tag, /\btruncate\b/);
  assert.ok(
    squash(source).includes(
      '<spanclassName="leading-[1.2]text-balance">{labels.markAll}</span>',
    ),
  );
});

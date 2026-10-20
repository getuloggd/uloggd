import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { newGalleryItem } from "@/features/screenshots/components/gallery-upload-model.ts";
import {
  attachGalleryBatch,
  cancelGalleryItem,
  confirmGalleryAccountChange,
  detachGalleryBatch,
  dismissGalleryUploads,
  dispatchGalleryQueue,
  editGalleryBatch,
  galleryAccountChangeFailed,
  galleryUploadsHoldPage,
  getGalleryAccountQuestion,
  getGalleryQueue,
  itemController,
  queueGalleryItems,
  stopGalleryUploadsForAccount,
  takeAbortReason,
} from "@/features/screenshots/upload/upload-queue.ts";
import {
  ACCOUNT_CHANGE_WAIT_MS,
  findQueued,
  type QueuedSend,
} from "@/features/screenshots/upload/upload-queue-model.ts";

/**
 * The tab's upload queue as the account menus and the tray use it: the
 * question before an account change, what a yes stops and what it waits
 * for, the tab asking before it closes, and the files' addresses going with
 * their items. Module state, so the steps run in order.
 */

const game = { id: 7, slug: "e2e-game-1", name: "Game" };
const send: QueuedSend = {
  visibility: "PUBLIC",
  commentsScope: "EVERYONE",
  draft: null,
};
const shot = (name: string) =>
  newGalleryItem(
    new File([new Uint8Array(8)], name, { type: "image/png" }),
    "shot",
    `blob:${name}`,
  );
const read = (file: string) => readFile(file, "utf8");

test("an account change asks while items are still to go; a yes stops what has not started and waits for the item being sent", async () => {
  // Nothing queued: the change goes ahead without a word.
  assert.equal(await confirmGalleryAccountChange("switch"), true);
  assert.equal(galleryUploadsHoldPage(), false);

  const revoked: string[] = [];
  const original = URL.revokeObjectURL;
  URL.revokeObjectURL = (address: string) => {
    revoked.push(address);
  };
  try {
    const a = shot("a.png");
    const b = shot("b.png");
    const c = shot("c.png");
    attachGalleryBatch({ id: "one", game, viewer: "viewer-a", items: [] });
    editGalleryBatch("one", { type: "add", items: [a, b, c] });
    queueGalleryItems("one", { [a.key]: send, [b.key]: send });
    // c was only being written: closing the dialog drops it, and its
    // address goes with it.
    detachGalleryBatch("one");
    assert.deepEqual(revoked, ["blob:c.png"]);
    // The runner is not loaded here: a goes on its way by hand.
    dispatchGalleryQueue({ type: "begin", key: a.key });
    dispatchGalleryQueue({
      type: "item",
      id: "one",
      action: {
        type: "status",
        key: a.key,
        status: { phase: "sending", progress: 20 },
      },
    });
    const controller = itemController(a.key);
    assert.equal(galleryUploadsHoldPage(), true);

    // "Continuar enviando": nothing changes. The question is held by the
    // store until the tray's dialog answers it.
    const declined = confirmGalleryAccountChange("signout");
    const asked = pendingQuestion();
    assert.equal(asked.kind, "signout");
    asked.answer(false);
    assert.equal(getGalleryAccountQuestion(), null);
    assert.equal(await declined, false);
    assert.deepEqual(getGalleryQueue().pending, [b.key]);
    assert.equal(controller.signal.aborted, false);

    // "Cancelar e sair": b leaves the queue. a, already being sent, would
    // be cut off by the page loading as the next account, so the change
    // waits for it: the question stays up, finishing, and does not answer.
    const agreed = confirmGalleryAccountChange("signout");
    let answered: boolean | null = null;
    void agreed.then((go) => (answered = go));
    pendingQuestion().answer(true);
    assert.deepEqual(getGalleryQueue().pending, []);
    assert.equal(findQueued(getGalleryQueue(), b.key), null);
    assert.ok(revoked.includes("blob:b.png"));
    assert.equal(controller.signal.aborted, false);
    const finishing = pendingQuestion();
    assert.equal(finishing.stage, "finishing");
    assert.equal(finishing.sending, a.key);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(answered, null);
    // Still sending: closing the tab still asks.
    assert.equal(galleryUploadsHoldPage(), true);

    // a is published: now the change goes.
    dispatchGalleryQueue({
      type: "settle",
      key: a.key,
      outcome: { published: { id: "s1", kind: "shot" } },
    });
    assert.equal(await agreed, true);
    assert.equal(getGalleryAccountQuestion(), null);
    assert.equal(controller.signal.aborted, false);
    dismissGalleryUploads();
    assert.deepEqual(getGalleryQueue().batches, []);
    assert.ok(revoked.includes("blob:a.png"));
  } finally {
    URL.revokeObjectURL = original;
  }
});

test('finishing: "Mudar agora" calls the send back, "Ficar nesta conta" keeps it, and a failed change asks again', async () => {
  const x = shot("x1.png");
  const y = shot("y1.png");
  attachGalleryBatch({ id: "now", game, viewer: "viewer-a", items: [x, y] });
  queueGalleryItems("now", { [x.key]: send, [y.key]: send });
  detachGalleryBatch("now");
  dispatchGalleryQueue({ type: "begin", key: x.key });
  editGalleryBatch("now", {
    type: "status",
    key: x.key,
    status: { phase: "sending", progress: 40 },
  });
  const first = itemController(x.key);

  // Agreed, then "Ficar nesta conta" while it waits: no change, x goes on.
  const stayed = confirmGalleryAccountChange("switch");
  pendingQuestion().answer(true);
  assert.equal(pendingQuestion().stage, "finishing");
  assert.equal(findQueued(getGalleryQueue(), y.key), null);
  pendingQuestion().answer(false);
  assert.equal(await stayed, false);
  assert.equal(first.signal.aborted, false);
  assert.equal(galleryUploadsHoldPage(), true);

  // Agreed again, then "Mudar agora": the send is called back on purpose,
  // and the change goes at once.
  const now = confirmGalleryAccountChange("switch");
  assert.equal(pendingQuestion().stage, "asking");
  pendingQuestion().answer(true);
  assert.equal(pendingQuestion().stage, "finishing");
  pendingQuestion().answer(true);
  assert.equal(await now, true);
  assert.equal(first.signal.aborted, true);
  // On its way out: the tab does not ask, nor does a second change.
  assert.equal(galleryUploadsHoldPage(), false);
  assert.equal(await confirmGalleryAccountChange("signout"), true);

  // The switch itself failed (refused, no network): the page stays as this
  // account, so the guards stand again.
  galleryAccountChangeFailed();
  assert.equal(galleryUploadsHoldPage(), true);
  const again = confirmGalleryAccountChange("signout");
  assert.equal(pendingQuestion().stage, "asking");
  pendingQuestion().answer(false);
  assert.equal(await again, false);

  // What the runner reports once the request it called back rejects.
  dispatchGalleryQueue({
    type: "settle",
    key: x.key,
    outcome: { aborted: true, requested: true },
  });
  assert.equal(
    findQueued(getGalleryQueue(), x.key)?.item.status.phase,
    "cancelled",
  );
  dismissGalleryUploads();
  assert.deepEqual(getGalleryQueue().batches, []);
});

test("finishing has a bound: past it, the send is called back and the change goes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const z = shot("z1.png");
  attachGalleryBatch({ id: "slow", game, viewer: "viewer-a", items: [z] });
  queueGalleryItems("slow", { [z.key]: send });
  dispatchGalleryQueue({ type: "begin", key: z.key });
  editGalleryBatch("slow", {
    type: "status",
    key: z.key,
    status: { phase: "sending", progress: 10 },
  });
  const controller = itemController(z.key);
  const agreed = confirmGalleryAccountChange("signout");
  let answered: boolean | null = null;
  void agreed.then((go) => (answered = go));
  pendingQuestion().answer(true);
  t.mock.timers.tick(ACCOUNT_CHANGE_WAIT_MS - 1);
  await Promise.resolve();
  assert.equal(answered, null);
  assert.equal(controller.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(await agreed, true);
  assert.equal(controller.signal.aborted, true);
  assert.equal(getGalleryAccountQuestion(), null);

  galleryAccountChangeFailed();
  dispatchGalleryQueue({
    type: "settle",
    key: z.key,
    outcome: { aborted: true, requested: true },
  });
  detachGalleryBatch("slow");
  dismissGalleryUploads();
  assert.deepEqual(getGalleryQueue().batches, []);
});

test("another tab moving the account fails what waits, and stops a compression with the reason", () => {
  const a = shot("x.png");
  const b = shot("y.png");
  attachGalleryBatch({ id: "two", game, viewer: "viewer-a", items: [a, b] });
  queueGalleryItems("two", { [a.key]: send, [b.key]: send });
  // A new batch asks before closing the tab again.
  assert.equal(galleryUploadsHoldPage(), true);
  dispatchGalleryQueue({ type: "begin", key: a.key });
  dispatchGalleryQueue({
    type: "item",
    id: "two",
    action: {
      type: "status",
      key: a.key,
      status: { phase: "compressing", state: "encoding", progress: 0.3 },
    },
  });
  const controller = itemController(a.key);
  stopGalleryUploadsForAccount();
  assert.equal(controller.signal.aborted, true);
  // The runner, called back, reads why: it fails rather than vanishing.
  assert.deepEqual(takeAbortReason(a.key), { code: "account_changed" });
  assert.equal(takeAbortReason(a.key), null);
  assert.deepEqual(findQueued(getGalleryQueue(), b.key)?.item.status, {
    phase: "failed",
    failure: { code: "account_changed" },
  });
  dispatchGalleryQueue({
    type: "settle",
    key: a.key,
    outcome: { failure: { code: "account_changed" } },
  });

  // The member calling back an item being compressed: aborted, no reason.
  const c = shot("z.png");
  editGalleryBatch("two", { type: "add", items: [c] });
  queueGalleryItems("two", { [c.key]: send });
  dispatchGalleryQueue({ type: "begin", key: c.key });
  const own = itemController(c.key);
  cancelGalleryItem(c.key);
  assert.equal(own.signal.aborted, true);
  assert.equal(takeAbortReason(c.key), null);
  dispatchGalleryQueue({
    type: "settle",
    key: c.key,
    outcome: { aborted: true },
  });
  assert.equal(findQueued(getGalleryQueue(), c.key), null);
  detachGalleryBatch("two");
  dismissGalleryUploads();
  assert.deepEqual(getGalleryQueue().batches, []);
});

test("the tray is the layout's, and the account menus ask before they change the account", async () => {
  const layout = await read("src/app/[lang]/layout.tsx");
  // Under every route group, inside the tooltips' provider.
  assert.match(
    layout,
    /<TooltipProvider>[\s\S]*<GalleryUploadTray lang=\{lang\} \/>[\s\S]*<\/TooltipProvider>/,
  );
  for (const group of ["(platform)", "(editor)", "(player)"])
    assert.doesNotMatch(
      await read(`src/app/[lang]/${group}/layout.tsx`),
      /GalleryUploadTray/,
      group,
    );

  const switcher = await read("src/components/layout/account-switcher.tsx");
  assert.match(
    switcher,
    /if \(!\(await confirmGalleryAccountChange\("switch"\)\)\) return;\s*setBusy\(\{ kind: "switch"/,
  );
  assert.match(
    switcher,
    /if \(leavingActive && !\(await confirmGalleryAccountChange\("signout"\)\)\)\s*return;\s*setBusy\(\{ kind: "leave"/,
  );
  // A change that fails leaves the page as this account: the guards stand
  // again, in the switch's and the sign-out's failures alike.
  assert.equal(
    switcher.match(
      /\} catch \(failure\) \{[\s\S]{0,900}?galleryAccountChangeFailed\(\);/g,
    )?.length,
    2,
  );
  // A row that stays open for its spinner closes when the question comes.
  assert.match(switcher, /closeOnClick=\{asks\}/);
  assert.match(switcher, /closeOnClick=\{account\.active \|\| asks\}/);
  const menu = await read("src/components/layout/account-menu.tsx");
  assert.match(
    menu,
    /if \(signingOut\) return false;[\s\S]{0,300}if \(!\(await confirmGalleryAccountChange\("signout"\)\)\) return false;\s*setSigningOut\(true\);/,
  );
  assert.match(
    menu,
    /\} catch \{[\s\S]{0,120}galleryAccountChangeFailed\(\);\s*setSigningOut\(false\);/,
  );

  const tray = await read(
    "src/features/screenshots/components/gallery-upload-tray.tsx",
  );
  assert.match(
    tray,
    /if \(galleryUploadsHoldPage\(\) && !leavingWithoutAsking\(\)\)\s*event\.preventDefault\(\);/,
  );
  // Only while the queue works: a beforeunload listener keeps a page out
  // of Firefox's back/forward cache, and the tray is on every page.
  assert.match(
    tray,
    /useEffect\(\(\) => \{\s*if \(!working\) return;[\s\S]{0,300}window\.addEventListener\("beforeunload", beforeUnload\);[\s\S]{0,200}\}, \[working\]\);/,
  );
  assert.equal(tray.match(/addEventListener\("beforeunload"/g)?.length, 1);
  assert.match(
    tray,
    /window\.addEventListener\(\s*ACCOUNT_SWITCHED_EVENT,\s*stopGalleryUploadsForAccount,?\s*\)/,
  );
  // A live region that is always there, and bars a screen reader can read.
  assert.match(tray, /role="status" aria-live="polite"/);
  const bars = await read(
    "src/features/screenshots/components/gallery-upload-progress.tsx",
  );
  assert.match(bars, /role="progressbar"/);
  assert.match(bars, /aria-valuenow=\{percent \?\? undefined\}/);
  assert.match(bars, /aria-valuetext=\{valueText\}/);
  // It moves in only when it appears, and never with the page.
  assert.match(tray, /starting:translate-y-2 starting:opacity-0/);
});

/** The question the store holds, as the tray's dialog reads it. */
function pendingQuestion() {
  const asked = getGalleryAccountQuestion();
  assert.ok(asked, "a question is held");
  return asked;
}

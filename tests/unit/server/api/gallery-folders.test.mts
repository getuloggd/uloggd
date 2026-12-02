import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What the gallery folder routes answer and ask the database (migration
 * 0144): the caller's folders and somebody's, making one (a name already
 * used is that folder), renaming and ordering it, deleting it, filing an
 * item through `PATCH /api/v1/screenshots/{id}` and the gallery's `folder`
 * filter. Every write names the caller as the owner, so a folder a visitor
 * can read is still not theirs to change.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the rate counter, the transaction, the media queue and the
 * catalogue replaced. What the database does with the statements is
 * tests/db/gallery-folders.test.mts.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/gallery-folders-probe.mts",
);

type Call = { sql: string; values: unknown[] };
type Answer = {
  status: number;
  body: {
    data?: Record<string, unknown> & { [key: string]: unknown };
    error?: { code: string; message: string };
    [key: string]: unknown;
  } | null;
  calls: Call[];
};
type Probed = {
  ids: { VIEWER: string; OWNER: string; FOLDER: string; SHOT: string };
  answers: Record<string, Answer>;
};

let probed: Promise<Probed>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
async function answer(name: string) {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
}
const call = (found: Answer, marker: string) =>
  found.calls.find((one) => one.sql.includes(marker));
function refused(found: Answer, status: number, code: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body?.error?.code, code);
  assert.equal(
    found.calls.some((one) => /^(insert|update|delete)/.test(one.sql)),
    false,
    "a refused request wrote something",
  );
}

test("the caller's folders and somebody's come with their counts and what sits at the root", async () => {
  const { VIEWER, OWNER } = (await probe()).ids;
  const mine = await answer("list");
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.deepEqual(mine.body?.unfiled, { shots: 2, clips: 0 });
  const [first] = mine.body?.data as unknown as Record<string, unknown>[];
  assert.equal(first.name, "Chefes");
  assert.equal(first.shots, 3);
  assert.equal(call(mine, "from public.gallery_folders f")?.values[0], VIEWER);

  // Nobody signed in has no folders of their own to list.
  assert.equal((await answer("listAnon")).status, 401);

  // Somebody's, to anybody: read for the profile the address names.
  const theirs = await answer("theirs");
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  assert.equal(call(theirs, "from public.gallery_folders f")?.values[0], OWNER);
});

test("a folder is made trimmed, as the caller, and a name already used is that folder", async () => {
  const { VIEWER } = (await probe()).ids;
  const created = await answer("created");
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body?.created, true);
  assert.deepEqual(
    call(created, "insert into public.gallery_folders")?.values,
    [VIEWER, "Chefes", 2],
  );

  const again = await answer("again");
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body?.created, false);
  assert.equal(again.body?.data?.name, "Chefes");

  refused(await answer("blank"), 400, "invalid_request");
  refused(await answer("tooLong"), 400, "invalid_request");
  // The hundredth is the last, and the database says so in words.
  const full = await answer("full");
  assert.equal(full.status, 400, JSON.stringify(full.body));
  assert.equal(full.body?.error?.code, "invalid_request");
  assert.match(full.body?.error?.message ?? "", /at most 100 folders/);

  refused(await answer("readKey"), 403, "insufficient_scope");
  assert.equal((await answer("writeKey")).status, 201);
});

test("renaming, ordering and deleting touch only the caller's own folder", async () => {
  const { VIEWER, FOLDER } = (await probe()).ids;
  const renamed = await answer("renamed");
  assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
  assert.deepEqual(call(renamed, "update public.gallery_folders")?.values, [
    "Fold3r0001",
    VIEWER,
    "Chefões",
    4,
  ]);
  assert.match(
    call(renamed, "update public.gallery_folders")!.sql,
    /and profile_id = \$2/,
  );
  refused(await answer("renameNothing"), 400, "invalid_request");
  // Somebody else's, or none: the statement finds nothing to change.
  const missing = await answer("renameMissing");
  assert.equal(missing.status, 404, JSON.stringify(missing.body));
  assert.equal(missing.body?.error?.code, "not_found");

  const deleted = await answer("deleted");
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
  assert.deepEqual(deleted.body?.data, { id: FOLDER, deleted: true });
  assert.deepEqual(
    call(deleted, "delete from public.gallery_folders")?.values,
    [FOLDER, VIEWER],
  );
  assert.equal((await answer("deleteMissing")).status, 404);
});

test("an item is filed only in a folder of the caller's, and a move is not an edit", async () => {
  const { VIEWER, FOLDER } = (await probe()).ids;
  const moved = await answer("moved");
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body?.data?.folder_id, FOLDER);
  assert.deepEqual(call(moved, "from public.gallery_folders")?.values, [
    FOLDER,
    VIEWER,
  ]);
  const update = call(moved, "update public.screenshots")!;
  // moving, the folder, and not an edit: updated_at stays.
  assert.deepEqual(update.values.slice(6), [true, FOLDER, false]);
  // Nor does a move alone reach the comment scope.
  assert.equal(call(moved, "comments_scope =") ?? null, null);

  const elsewhere = await answer("movedElsewhere");
  assert.equal(elsewhere.status, 404, JSON.stringify(elsewhere.body));
  assert.equal(call(elsewhere, "update public.screenshots") ?? null, null);

  const unfiled = await answer("unfiled");
  assert.equal(unfiled.status, 200, JSON.stringify(unfiled.body));
  assert.deepEqual(
    call(unfiled, "update public.screenshots")!.values.slice(6),
    [true, null, false],
  );
  assert.equal(call(unfiled, "from public.gallery_folders") ?? null, null);

  refused(await answer("moveBadId"), 400, "invalid_request");

  // An edit alone leaves the folder as it is and is still an edit.
  const edited = await answer("edited");
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.deepEqual(call(edited, "update public.screenshots")!.values.slice(6), [
    false,
    null,
    true,
  ]);
});

test("the gallery reads one folder, the root, or everything", async () => {
  const root = await answer("root");
  assert.equal(root.status, 200, JSON.stringify(root.body));
  const items = call(root, "limit 48 offset")!;
  assert.equal(items.values[6], "NONE");
  assert.match(items.sql, /folder_id is null/);
  assert.match(items.sql, /,folder_id/);

  const inFolder = await answer("inFolder");
  assert.equal(call(inFolder, "limit 48 offset")!.values[6], "Fold3r0001");
  // The tabs' counts are the open folder's too.
  const counts = call(inFolder, "as clip_count")!;
  assert.equal(counts.values[2], "Fold3r0001");

  const everywhere = await answer("everywhere");
  assert.equal(call(everywhere, "limit 48 offset")!.values[6], null);

  assert.equal((await answer("badFolder")).status, 400);
});

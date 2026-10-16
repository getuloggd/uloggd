import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * System notices (moderation, and Arcade's review and safety decisions)
 * reach the phone with no actor: no moderator's name in the text and no
 * moderator's avatar as the icon, only the site's. Until this, a moderation
 * push showed the moderator's avatar to the person they had acted on
 * (docs/architecture/arcade.md 0.4 and 9.4). People's own actions keep their
 * name and face. Delivery runs for real in a child process (see the probe).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/push-delivery-probe.mts",
);
const SITE_ICON = "/icons/icon-192.png";
const ARCADE_KINDS = [
  "arcade_release_decided",
  "arcade_listing_decided",
  "arcade_app_suspended",
  "arcade_app_restored",
  "arcade_app_hidden",
];

type Sent = {
  kind: string;
  id: string;
  payload: { body: string; icon: string | null; tag: string; url: string };
  topic?: string;
};
type Observed = {
  statuses: Record<string, number>;
  sent: Sent[];
  avatar: string;
  moderator: { username: string; display_name: string };
  recipient: string;
  game: string;
};

let probed: Promise<Observed> | undefined;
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
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

function payloadFor(observed: Observed, kind: string) {
  return observed.sent.find((entry) => entry.kind === kind)?.payload;
}

function assertAnonymous(observed: Observed, kind: string) {
  assert.equal(observed.statuses[kind], 204, kind);
  const payload = payloadFor(observed, kind);
  assert.ok(payload, `${kind} sent nothing`);
  assert.equal(payload.icon, SITE_ICON, `${kind} icon`);
  assert.ok(
    !payload.body.includes(observed.moderator.display_name) &&
      !payload.body.includes(observed.moderator.username),
    `${kind} names the moderator: ${payload.body}`,
  );
}

test("a person's action keeps their name and avatar", async () => {
  const observed = await probe();
  assert.equal(observed.statuses.follow, 204);
  const payload = payloadFor(observed, "follow");
  assert.ok(payload?.body.startsWith(observed.moderator.display_name));
  assert.equal(payload?.icon, observed.avatar);
});

test("every push names its recipient, read as that account", async () => {
  // A browser can hold several accounts and keeps pushing for the one that
  // turned notifications on there, so the lock screen says whose it is. The
  // recipient's English, from the payload's locale.
  const observed = await probe();
  assert.ok(observed.sent.length > 0);
  for (const entry of observed.sent)
    assert.ok(
      entry.payload.body.endsWith(`\nfor @${observed.recipient}`),
      `${entry.kind}: ${entry.payload.body}`,
    );
});

test("moderation notices carry no actor and the site's icon", async () => {
  const observed = await probe();
  for (const kind of [
    "moderation_warning",
    "moderation_review_removed",
    "moderation_suspended",
  ])
    assertAnonymous(observed, kind);
});

test("Arcade notices carry no actor and the site's icon", async () => {
  const observed = await probe();
  for (const kind of ARCADE_KINDS) assertAnonymous(observed, kind);
});

test("Arcade notices open the game's Arcade page in the portal", async () => {
  // Resolved by the real resolvePushTarget, for a recipient reading in
  // English: the page with the decision, its reasons and the timeline.
  const observed = await probe();
  const page = `/en/developers/applications/${observed.game}/arcade`;
  for (const kind of ARCADE_KINDS) {
    const sent = observed.sent.filter((entry) => entry.kind === kind);
    assert.ok(sent.length, `${kind} sent nothing`);
    for (const entry of sent) assert.equal(entry.payload.url, page, kind);
  }
});

test("a newer Arcade notice replaces the older one on the device, as in the inbox", async () => {
  const observed = await probe();
  const suspended = observed.sent.filter(
    (entry) => entry.kind === "arcade_app_suspended",
  );
  assert.equal(suspended.length, 2);
  const [older, newer] = suspended;
  // Two rows, as arcade_notify inserts the newer one anew...
  assert.notEqual(older.id, newer.id);
  // ...but one tag and one topic, from the kind and the game.
  const tag = `arcade:arcade_app_suspended:${observed.game}`;
  assert.equal(older.payload.tag, tag);
  assert.equal(newer.payload.tag, tag);
  assert.ok(older.topic && /^[A-Za-z0-9_-]{1,32}$/.test(older.topic));
  assert.equal(newer.topic, older.topic);
  // Each kind about the game keeps its own place.
  const topics = new Set(
    ARCADE_KINDS.map(
      (kind) => observed.sent.find((entry) => entry.kind === kind)?.topic,
    ),
  );
  assert.equal(topics.size, ARCADE_KINDS.length);
});

test("anything else is replaced only by a retry of itself", async () => {
  const observed = await probe();
  for (const kind of ["follow", "moderation_warning"]) {
    const entry = observed.sent.find((sent) => sent.kind === kind)!;
    assert.equal(entry.payload.tag, entry.id, kind);
    assert.equal(entry.topic, entry.id.replace(/-/g, ""), kind);
  }
});

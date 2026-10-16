import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { backfillScreenshotThumbnails } from "@/server/media/screenshot-thumbnail-backfill.ts";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * The thumbnail backfill (`npm run media:screenshot-thumbnails`) against
 * the real lease functions of 0133, as uloggd_backend, with the picture
 * host and the storage replaced by recorders (no file is read or written).
 *
 * The job's own control flow is pinned in
 * tests/unit/server/media/screenshot-thumbnail-backfill.test.mts; this
 * proves the two agree: what the job sends is what the functions take, a
 * capture whose picture changes mid-run keeps no thumbnail of the old one
 * and the job removes that upload, a picture that cannot decode is given
 * up, and a second run picks up exactly what the first left.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function asPipeline(tx: Tx) {
  await tx.query("reset role");
  await tx.query("set local role uloggd_backend");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

test(
  "the backfill stores, skips and gives up through the real leases",
  { skip, timeout: 30_000 },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "thumbjob" });
      const key = (extension: "avif" | "webp") =>
        `screenshots/${owner}/${randomUUID()}.${extension}`;
      const owned = key("avif");
      const legacy = "https://cdn.imgchest.com/files/thumb-job-legacy.jpg";
      const moving = key("avif");
      const moved = key("avif");
      const broken = key("avif");
      // Dated far ahead, so they are the newest captures without a
      // thumbnail in this database and the first a claim takes.
      const shots: Record<string, string> = {};
      for (const [name, image, day] of [
        ["owned", owned, "3000-01-04"],
        ["legacy", legacy, "3000-01-03"],
        ["moving", moving, "3000-01-02"],
        ["broken", broken, "3000-01-01"],
      ] as const) {
        const [row] = await tx.query<{ id: string }>(
          `insert into public.screenshots
             (profile_id, igdb_id, game_slug, width, height, image_url, created_at)
           values ($1, 7304, 'thumb-job', 1920, 1080, $2, $3) returning id`,
          [owner, image, day],
        );
        shots[name] = row.id;
      }

      const landscape = await sharp({
        create: { width: 1920, height: 1080, channels: 3, background: "#335" },
      })
        .avif()
        .toBuffer();
      const photo = await sharp({
        create: { width: 1280, height: 1024, channels: 3, background: "#753" },
      })
        .jpeg()
        .toBuffer();

      const uploaded: string[] = [];
      const removed: string[] = [];
      const edges = {
        db: {
          query: async (text: string, values?: unknown[]) => ({
            rows: await tx.query(text, values),
          }),
        },
        download: async (reference: string) => {
          if (reference === broken) return Buffer.from("not a picture");
          if (reference === moving) {
            // The owner's picture is replaced while the job works on it.
            await asSuperuser(tx);
            await tx.query(
              `update public.screenshots set image_url = $2 where id = $1`,
              [shots.moving, moved],
            );
            await asPipeline(tx);
          }
          return reference === legacy ? photo : landscape;
        },
        upload: async (_image: unknown, profile: string) => {
          assert.equal(profile, owner);
          const stored = key("webp");
          uploaded.push(stored);
          return { key: stored };
        },
        remove: async (stored: string, profile: string) => {
          assert.equal(profile, owner);
          removed.push(stored);
        },
        log: () => {},
      };

      await asPipeline(tx);
      const dry = await backfillScreenshotThumbnails(edges, { dryRun: true });
      assert.equal(dry.claimed, 0);
      assert.ok((dry.backlog?.missing ?? 0) >= 4);
      assert.equal(uploaded.length, 0, "a dry run uploaded");

      const first = await backfillScreenshotThumbnails(edges, {
        batch: 2,
        limit: 4,
      });
      assert.deepEqual(
        {
          claimed: first.claimed,
          stored: first.stored,
          skipped: first.skipped,
          failed: first.failed,
        },
        { claimed: 4, stored: 2, skipped: 1, failed: 1 },
      );
      assert.equal(uploaded.length, 3, "one upload per decodable picture");

      await asSuperuser(tx);
      const rows = await tx.query<{
        id: string;
        image_url: string;
        thumbnail_url: string | null;
        thumbnail_width: number | null;
        thumbnail_height: number | null;
      }>(
        `select id, image_url, thumbnail_url, thumbnail_width, thumbnail_height
           from public.screenshots where profile_id = $1`,
        [owner],
      );
      const byId = new Map(rows.map((row) => [row.id, row]));
      assert.deepEqual(
        [
          byId.get(shots.owned)?.thumbnail_width,
          byId.get(shots.owned)?.thumbnail_height,
        ],
        [640, 360],
      );
      assert.ok(uploaded.includes(byId.get(shots.owned)!.thumbnail_url!));
      assert.deepEqual(
        [
          byId.get(shots.legacy)?.thumbnail_width,
          byId.get(shots.legacy)?.thumbnail_height,
        ],
        [640, 512],
      );
      // The picture changed under the job: no thumbnail of the old one, and
      // the file made from it is removed.
      assert.equal(byId.get(shots.moving)?.thumbnail_url, null);
      assert.equal(removed.length, 1);
      assert.ok(uploaded.includes(removed[0]));
      assert.equal(byId.get(shots.broken)?.thumbnail_url, null);
      const [job] = await tx.query<{ attempts: number; last_error: string }>(
        `select attempts, last_error from private.screenshot_thumbnail_jobs
          where screenshot_id = $1`,
        [shots.broken],
      );
      assert.deepEqual(job, { attempts: 5, last_error: "undecodable" });

      // Resuming takes exactly what is left: the capture with its new
      // picture, and not the one given up or the ones already done.
      await asPipeline(tx);
      const second = await backfillScreenshotThumbnails(edges, { limit: 1 });
      assert.deepEqual([second.claimed, second.stored], [1, 1]);
      await asSuperuser(tx);
      const [again] = await tx.query<{ thumbnail_url: string | null }>(
        `select thumbnail_url from public.screenshots where id = $1`,
        [shots.moving],
      );
      assert.ok(again.thumbnail_url, "the changed capture got its thumbnail");
      const [given] = await tx.query<{ thumbnail_url: string | null }>(
        `select thumbnail_url from public.screenshots where id = $1`,
        [shots.broken],
      );
      assert.equal(given.thumbnail_url, null, "a given-up capture was retried");
    });
  },
);

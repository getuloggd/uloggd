import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveJourney,
  signIn,
  fixtureQuery,
} from "./fixtures/account";

test("screened screenshot and journal routes publish safe images", async ({
  context,
}) => {
  test.skip(!canSignIn || !process.env.SQUARE_BLOB_ACCESS_KEY_ID);
  test.setTimeout(180_000);
  const owner = await createAccount("screenuploads");
  const screenshotIds: string[] = [];
  let journalImageId: string | null = null;
  try {
    const journey = await giveJourney(owner, {
      game: 1,
      title: "Image screening run",
      sessions: [{ daysAgo: 1, note: "A safe image" }],
    });
    await signIn(context, owner);
    const [entry] = await fixtureQuery<{ id: string }>(
      owner,
      "select id from public.diary_entries where profile_id=$1 and journey_id=$2",
      [owner.id, journey.id],
    );
    expect(entry?.id).toBeTruthy();
    const image = await readFile("public/logo.jpg");
    const file = {
      name: "safe.jpg",
      mimeType: "image/jpeg",
      buffer: image,
    };

    const website = await context.request.post("/api/screenshots", {
      multipart: {
        gameId: "900001",
        gameSlug: "e2e-game-1",
        image: file,
      },
    });
    expect(website.status(), await website.text()).toBe(201);
    const websitePublicId = (await website.json()).id as string;
    const [websiteRow] = await fixtureQuery<{
      id: string;
      sensitive: boolean;
      sensitive_detected: boolean;
    }>(
      owner,
      "select id,sensitive,sensitive_detected from public.screenshots where profile_id=$1 and public_id=$2",
      [owner.id, websitePublicId],
    );
    expect(websiteRow?.sensitive).toBe(false);
    expect(websiteRow?.sensitive_detected).toBe(false);
    screenshotIds.push(websiteRow!.id);

    const api = await context.request.post("/api/v1/screenshots", {
      multipart: {
        igdb_id: "900001",
        game_slug: "e2e-game-1",
        image: {
          ...file,
          name: "tinted.png",
          mimeType: "image/png",
          buffer: await sharp(image).tint("#9e64da").png().toBuffer(),
        },
      },
    });
    expect(api.status(), await api.text()).toBe(201);
    const apiId = (await api.json()).data.id as string;
    screenshotIds.push(apiId);

    const journal = await context.request.post("/api/journal/images", {
      multipart: {
        entryId: entry!.id,
        image: {
          ...file,
          name: "blurred.png",
          mimeType: "image/png",
          buffer: await sharp(image).blur(3).png().toBuffer(),
        },
      },
    });
    expect(journal.status(), await journal.text()).toBe(201);
    journalImageId = (await journal.json()).id as string;
  } finally {
    if (journalImageId)
      await context.request.delete(`/api/journal/images?id=${journalImageId}`);
    for (const id of screenshotIds)
      await context.request.delete(`/api/screenshots?id=${id}`);
    await destroyAccount(owner);
  }
});

const clipFixture = async (name: string) => ({
  name,
  mimeType: name.endsWith(".mp4") ? "video/mp4" : "video/webm",
  buffer: await readFile(`media-native/fixtures/${name}`),
});

/**
 * A clip through the website's form route, with the server's real pipeline:
 * the native probe, the keyframes, the screening. Its refusals need nothing
 * outside this machine; publishing needs the media host, so without Blob
 * credentials a clip that passes every check is refused at that last step,
 * which still proves every step before it ran.
 */
test("the website's route checks a clip with the server's own pipeline", async ({
  context,
}) => {
  test.skip(!canSignIn);
  test.setTimeout(180_000);
  const owner = await createAccount("clipuploads");
  const published: string[] = [];
  try {
    await signIn(context, owner);
    const fields = { gameId: "900001", gameSlug: "e2e-game-1" };
    type Part = string | { name: string; mimeType: string; buffer: Buffer };
    const send = (multipart: Record<string, Part>) =>
      context.request.post("/api/screenshots", {
        multipart: { ...fields, ...multipart },
      });

    const tracks = await send({ video: await clipFixture("two-video.webm") });
    expect(tracks.status(), await tracks.text()).toBe(400);
    expect(await tracks.json()).toEqual({ error: "clip_tracks" });
    const heavy = await send({
      video: {
        name: "heavy.webm",
        mimeType: "video/webm",
        buffer: Buffer.alloc(7 * 1024 * 1024 + 1),
      },
    });
    expect(heavy.status()).toBe(400);
    expect(await heavy.json()).toEqual({ error: "clip_size" });
    // Drafts hold pictures only.
    const drafted = await send({
      video: await clipFixture("vp9-opus.webm"),
      draft: "AbCdEf2345",
    });
    expect(drafted.status()).toBe(400);
    expect(await drafted.json()).toEqual({ error: "invalid_input" });

    for (const name of ["vp9-opus.webm", "h264-aac.mp4"]) {
      const clip = await send({
        video: await clipFixture(name),
        posterMs: "500",
        description: `A clip from ${name}`,
      });
      if (!process.env.SQUARE_BLOB_ACCESS_KEY_ID) {
        expect(clip.status(), await clip.text()).toBe(502);
        expect(await clip.json()).toEqual({ error: "upload_failed" });
        continue;
      }
      expect(clip.status(), await clip.text()).toBe(201);
      const { id, kind } = (await clip.json()) as { id: string; kind: string };
      expect(kind).toBe("clip");
      const [row] = await fixtureQuery<{
        id: string;
        media_kind: string;
        video_container: string;
        video_url: string;
      }>(
        owner,
        "select id, media_kind, video_container, video_url from public.screenshots where profile_id = $1 and public_id = $2",
        [owner.id, id],
      );
      published.push(row.id);
      expect(row.media_kind).toBe("video");
      expect(row.video_container).toBe(name.endsWith(".mp4") ? "mp4" : "webm");
      expect(row.video_url).toMatch(
        new RegExp(`^clips/${owner.id}/[0-9a-f-]{36}\\.(webm|mp4)$`),
      );
    }

    // A day's ten clips used: refused before the clip is read.
    await fixtureQuery(
      owner,
      `insert into private.rate_events (profile_id, action)
       select $1::uuid, 'clip_publish' from generate_series(1, 10)`,
      [owner.id],
    );
    const full = await send({ video: await clipFixture("two-video.webm") });
    expect(full.status()).toBe(429);
    const day = (await full.json()) as { error: string; retry_after: number };
    expect(day.error).toBe("clip_quota_daily");
    expect(day.retry_after).toBeGreaterThan(80_000);
    expect(Number(full.headers()["retry-after"])).toBe(day.retry_after);
  } finally {
    for (const id of published)
      await context.request.delete(`/api/screenshots?id=${id}`);
    await fixtureQuery(
      owner,
      "delete from private.rate_events where profile_id = $1",
      [owner.id],
    );
    await destroyAccount(owner);
  }
});

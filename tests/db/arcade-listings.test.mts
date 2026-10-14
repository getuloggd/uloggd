import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  approvedListing,
  arcadeApp,
  asSuperuser,
  developer,
  listingFields,
  refusal,
} from "./arcade-fixtures.mts";

/**
 * The store page (db/migrations/0127_arcade.sql, arcade.md 2.2 and 9.2): one
 * draft at a time, checked field by field, immutable once submitted, with
 * its images under the owner's own keys.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SAVE = "select * from public.save_arcade_listing($1, $2::jsonb)";
const MEDIA =
  "select public.set_arcade_listing_media($1, $2, $3::smallint, $4) as media";

const avatarKey = (owner: string) => `avatars/${owner}/${randomUUID()}.webp`;
const layoutKey = (owner: string) => `layout/${owner}/${randomUUID()}.avif`;

test(
  "one draft at a time, saved again in place, and every field checked",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { app } = await arcadeApp(tx);
      const [first] = await tx.query<{
        id: string;
        number: number;
        status: string;
      }>(SAVE, [app, JSON.stringify(listingFields())]);
      assert.equal(first.number, 1);
      assert.equal(first.status, "draft");
      const [again] = await tx.query<{ id: string; name: string }>(SAVE, [
        app,
        JSON.stringify(listingFields({ name: "  Pixel Quest II  " })),
      ]);
      assert.equal(again.id, first.id, "a second draft was made");
      assert.equal(again.name, "Pixel Quest II");

      const bad: [Record<string, unknown>, string][] = [
        [{ name: "P" }, "name"],
        [{ name: "x".repeat(41) }, "name"],
        [{ name: "Official Pixel" }, "name_reserved"],
        [{ name: "uIoggd Arcade" }, "name_reserved"],
        [{ name: "Pixel" + String.fromCharCode(0x202e) + "Quest" }, "name"],
        [{ tagline: "y".repeat(81) }, "tagline"],
        [{ tagline: "The verified puzzle" }, "tagline_reserved"],
        [
          { description: { default_locale: "en", "pt-BR": "só em português" } },
          "description",
        ],
        [
          { description: { default_locale: "pt-BR", "pt-BR": "x", fr: "y" } },
          "description",
        ],
        [
          {
            description: { default_locale: "pt-BR", "pt-BR": "z".repeat(2001) },
          },
          "description",
        ],
        [{ tags: ["puzzle", "made-up"] }, "tags"],
        [
          { tags: ["puzzle", "casual", "retro", "word", "idle", "music"] },
          "tags",
        ],
        [{ age_rating: "18" }, "age_rating"],
        [{ orientation: "sideways" }, "orientation"],
        [{ platforms: [] }, "platforms"],
        [{ platforms: ["desktop", "console"] }, "platforms"],
        [{ privacy_url: "http://studio.example.com/privacy" }, "privacy_url"],
        [{ terms_url: "javascript:alert(1)" }, "terms_url"],
        [{ support_url: "https://studio example.com" }, "support_url"],
        [{ controller_name: "X" }, "controller_name"],
        [{ controller_country: "br" }, "controller_country"],
        [{ privacy_contact: "not an address" }, "privacy_contact"],
      ];
      for (const [over, field] of bad) {
        const answer = await refusal(
          tx,
          `select (public.save_arcade_listing($1, $2::jsonb)).id`,
          [app, JSON.stringify(listingFields(over))],
        );
        assert.equal(answer, "22023 fields_invalid", JSON.stringify(over));
        // DETAIL names the field; read it from the error itself.
        try {
          await tx.query("savepoint detail");
          await tx.query(SAVE, [app, JSON.stringify(listingFields(over))]);
        } catch (error) {
          assert.equal(
            (error as { detail?: string }).detail,
            field,
            JSON.stringify(over),
          );
        } finally {
          await tx.query("rollback to savepoint detail");
        }
      }
      // An https privacy page counts as a contact too; "Arcade" in a name is fine.
      await tx.query(SAVE, [
        app,
        JSON.stringify(
          listingFields({
            name: "Arcade Blast",
            privacy_contact: "https://studio.example.com/contact",
          }),
        ),
      ]);

      // A stranger touches nothing.
      const stranger = await developer(tx);
      await act(tx, "authenticated", stranger);
      assert.equal(
        await refusal(tx, SAVE, [app, JSON.stringify(listingFields())]),
        "42501 not_owner",
      );
      const read = await tx.query(
        "select id from public.arcade_listings where app_id = $1",
        [app],
      );
      assert.equal(read.length, 0);
    });
  },
);

test(
  "submitting freezes the listing; the next edit starts a new draft with its images",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      await tx.query(SAVE, [app, JSON.stringify(listingFields())]);
      const icon = avatarKey(owner);
      const shot = layoutKey(owner);
      await tx.query(MEDIA, [app, "icon", 0, icon]);
      await tx.query(MEDIA, [app, "screenshot", 3, shot]);
      const [sent] = await tx.query<{
        id: string;
        status: string;
        submitted_at: string;
      }>("select * from public.submit_arcade_listing($1)", [app]);
      assert.equal(sent.status, "submitted");
      assert.ok(sent.submitted_at);
      assert.equal(
        await refusal(tx, "select * from public.submit_arcade_listing($1)", [
          app,
        ]),
        "P0002 listing_not_found",
      );

      // Nothing changes a submitted listing, not even the superuser by hand.
      await asSuperuser(tx);
      assert.equal(
        await refusal(
          tx,
          "update public.arcade_listings set name = 'Changed' where id = $1",
          [sent.id],
        ),
        "55006 listing_locked",
      );
      assert.equal(
        await refusal(
          tx,
          "update public.arcade_listings set status = 'draft' where id = $1",
          [sent.id],
        ),
        "55006 listing_locked",
      );
      await tx.query(
        "update public.arcade_listings set status = 'in_review', updated_at = now() where id = $1",
        [sent.id],
      );

      // Editing again makes draft 2 from the pending revision, images included.
      await act(tx, "authenticated", owner);
      const [draft] = await tx.query<{
        id: string;
        number: number;
        name: string;
      }>(SAVE, [
        app,
        JSON.stringify(listingFields({ name: "Pixel Quest Deluxe" })),
      ]);
      assert.equal(draft.number, 2);
      const media = await tx.query<{
        kind: string;
        position: number;
        image_url: string;
      }>(
        "select kind, position, image_url from public.arcade_app_media where listing_id = $1 order by kind",
        [draft.id],
      );
      assert.deepEqual(
        media.map((m) => [m.kind, m.position, m.image_url]),
        [
          ["icon", 0, icon],
          ["screenshot", 3, shot],
        ],
      );
      // Removing it from the draft leaves the pending revision's row, so the
      // object stays referenced and is not deleted from storage.
      await tx.query(MEDIA, [app, "icon", 0, null]);
      await asSuperuser(tx);
      const [still] = await tx.query<{ referenced: boolean }>(
        "select public.media_is_referenced($1) as referenced",
        [icon],
      );
      assert.equal(still.referenced, true);

      // Submitting the new draft supersedes the pending one.
      await act(tx, "authenticated", owner);
      await tx.query("select * from public.submit_arcade_listing($1)", [app]);
      const statuses = await tx.query<{ number: number; status: string }>(
        "select number, status from public.arcade_listings where app_id = $1 order by number",
        [app],
      );
      assert.deepEqual(
        statuses.map((row) => [row.number, row.status]),
        [
          [1, "superseded"],
          [2, "submitted"],
        ],
      );
    });
  },
);

test(
  "images: the owner's own keys of the right kind, in the slots that exist",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      assert.equal(
        await refusal(tx, MEDIA, [app, "icon", 0, avatarKey(owner)]),
        "P0002 listing_not_found",
        "an image before any listing",
      );
      await tx.query(SAVE, [app, JSON.stringify(listingFields())]);
      const other = await developer(tx);
      await act(tx, "authenticated", owner);
      const refusedKeys: [string, number, string][] = [
        ["icon", 0, layoutKey(owner)],
        ["cover", 0, avatarKey(owner)],
        ["icon", 0, avatarKey(other)],
        ["icon", 0, "https://cdn.imgchest.com/files/abc.png"],
        ["screenshot", 6, layoutKey(owner)],
        ["cover", 1, layoutKey(owner)],
        ["banner", 0, layoutKey(owner)],
      ];
      for (const [kind, position, key] of refusedKeys)
        assert.equal(
          await refusal(tx, MEDIA, [app, kind, position, key]),
          "22023 media_invalid",
          `${kind} ${position} ${key}`,
        );
      const tile = avatarKey(owner);
      const [set] = await tx.query<{ media: Record<string, unknown> }>(MEDIA, [
        app,
        "tile",
        0,
        tile,
      ]);
      assert.deepEqual(set.media, {
        kind: "tile",
        position: 0,
        image_url: tile,
      });
      // Replacing queues the old key for cleanup, which asks first.
      const replacement = avatarKey(owner);
      await tx.query(MEDIA, [app, "tile", 0, replacement]);
      await asSuperuser(tx);
      const queued = await tx.query(
        "select 1 from public.media_delete_queue where storage_key = $1",
        [tile],
      );
      assert.equal(queued.length, 1);
      const [gone] = await tx.query<{ referenced: boolean }>(
        "select public.media_is_referenced($1) as referenced",
        [tile],
      );
      assert.equal(gone.referenced, false);
      const [kept] = await tx.query<{ referenced: boolean }>(
        "select public.media_is_referenced($1) as referenced",
        [replacement],
      );
      assert.equal(kept.referenced, true);
      // Six screenshots at most: the seventh slot does not exist.
      await act(tx, "authenticated", owner);
      for (let position = 0; position < 6; position += 1)
        await tx.query(MEDIA, [app, "screenshot", position, layoutKey(owner)]);
      const [count] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.arcade_app_media where app_id = $1 and kind = 'screenshot'",
        [app],
      );
      assert.equal(count.n, 6);
    });
  },
);

test(
  "a higher rating applies at submission; a lower one waits for approval",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      await approvedListing(tx, owner, app, { age_rating: "12" });
      const floor = async () => {
        await asSuperuser(tx);
        const [row] = await tx.query<{ age_rating_floor: string | null }>(
          "select age_rating_floor from public.arcade_apps where id = $1",
          [app],
        );
        await act(tx, "authenticated", owner);
        return row.age_rating_floor;
      };
      const first = await floor();
      await tx.query(SAVE, [
        app,
        JSON.stringify(listingFields({ age_rating: "10" })),
      ]);
      await tx.query("select * from public.submit_arcade_listing($1)", [app]);
      assert.equal(
        await floor(),
        first,
        "a lower rating took effect before approval",
      );
      await tx.query(SAVE, [
        app,
        JSON.stringify(listingFields({ age_rating: "16" })),
      ]);
      await tx.query("select * from public.submit_arcade_listing($1)", [app]);
      assert.equal(await floor(), "16");
    });
  },
);

test(
  "listing submissions are limited to five a day per app",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { app } = await arcadeApp(tx);
      for (let i = 0; i < 5; i += 1) {
        await tx.query(SAVE, [
          app,
          JSON.stringify(listingFields({ name: `Pixel ${i}` })),
        ]);
        await tx.query("select * from public.submit_arcade_listing($1)", [app]);
      }
      await tx.query(SAVE, [
        app,
        JSON.stringify(listingFields({ name: "Pixel six" })),
      ]);
      assert.equal(
        (
          await refusal(tx, "select * from public.submit_arcade_listing($1)", [
            app,
          ])
        )?.slice(0, 5),
        "53400",
      );
    });
  },
);

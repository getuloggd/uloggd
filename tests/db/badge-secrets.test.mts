import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Badges, migration 0166: the families for the parts of the site that had
 * none (the shop, linked platforms, a Backloggd import, development, the
 * account's protection, a complete profile, folders) and the secret
 * badges, seven counted from rows and three found in the browser through
 * public.claim_discovery. Each rule is exercised the way the site writes
 * its rows, with what must not count beside what must.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function earned(tx: Tx, profile: string) {
  await tx.query("reset role");
  const rows = await tx.query<{ slug: string; earned_at: Date }>(
    "select slug, earned_at from public.profile_badges where profile_id = $1 order by slug",
    [profile],
  );
  return new Map(rows.map((row) => [row.slug, row.earned_at.toISOString()]));
}

async function purchase(
  tx: Tx,
  buyer: string,
  recipient: string | null,
  when: string,
) {
  await tx.query(
    `insert into public.shop_purchases (buyer_id, item, mineral, price, recipient_id, created_at)
     values ($1, 'streak-protection', 'COPPER', 2, $2, $3)`,
    [buyer, recipient, when],
  );
}

test(
  "the shop: what was bought, what was given, what was received, the frames owned",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const friend = await makeProfile(tx);
      await tx.query("reset role");
      await purchase(tx, me, null, "2026-11-01T12:00:00Z");
      let mine = await earned(tx, me);
      assert.equal(mine.get("shop-buys-1"), "2026-11-01T12:00:00.000Z");
      assert.equal(mine.has("gifts-given-1"), false, "bought for oneself");

      await purchase(tx, me, friend, "2026-11-02T12:00:00Z");
      mine = await earned(tx, me);
      assert.equal(mine.get("gifts-given-1"), "2026-11-02T12:00:00.000Z");
      assert.equal(mine.has("shop-buys-10"), false, "a gift is not a buy");
      const theirs = await earned(tx, friend);
      assert.equal(theirs.get("secret-gifted"), "2026-11-02T12:00:00.000Z");
      assert.equal(theirs.has("gifts-given-1"), false);
      assert.equal(
        mine.has("secret-gifted"),
        false,
        "the giver received nothing",
      );

      await tx.query(
        `insert into public.shop_cosmetics (profile_id, item, created_at)
         values ($1, 'frame-copper', '2026-11-03T12:00:00Z'),
                ($1, 'frame-neon', '2026-11-04T12:00:00Z'),
                ($1, 'frame-diamond', '2026-11-05T12:00:00Z')`,
        [friend],
      );
      const frames = await earned(tx, friend);
      assert.equal(frames.get("frames-1"), "2026-11-03T12:00:00.000Z");
      assert.equal(frames.get("frames-3"), "2026-11-05T12:00:00.000Z");
      assert.equal(frames.has("frames-6"), false);
    }),
);

test(
  "a profile update counts only when it links a platform or completes the profile",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query("update public.profiles set bio = 'Oi' where id = $1", [
        me,
      ]);
      assert.deepEqual(
        [...(await earned(tx, me)).keys()].filter(
          (slug) => slug !== "early-member",
        ),
        [],
      );

      await tx.query(
        "update public.profiles set steam_id = '76561198000000001' where id = $1",
        [me],
      );
      let mine = await earned(tx, me);
      assert.ok(mine.has("connected-1"));
      assert.equal(mine.has("connected-3"), false);
      await tx.query(
        "update public.profiles set twitch_user_id = 't-1' where id = $1",
        [me],
      );
      await tx.query(
        `insert into public.xbox_accounts (profile_id, xuid, gamertag)
         values ($1, '2533274800000001', 'Gamer')`,
        [me],
      );
      assert.ok((await earned(tx, me)).has("connected-3"));

      assert.equal((await earned(tx, me)).has("profile-complete-1"), false);
      await tx.query(
        `update public.profiles
            set avatar_url = 'https://example.com/a.png', banner_url = 'https://example.com/b.png',
                display_name = 'Ana'
          where id = $1`,
        [me],
      );
      mine = await earned(tx, me);
      assert.ok(mine.has("profile-complete-1"));

      // A blank bio is no bio.
      const blank = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        `update public.profiles
            set avatar_url = 'https://example.com/a.png', banner_url = 'https://example.com/b.png',
                display_name = 'Bia', bio = '   '
          where id = $1`,
        [blank],
      );
      assert.equal((await earned(tx, blank)).has("profile-complete-1"), false);
    }),
);

test(
  "an import that brought games, a developer app or own key, folders",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        `insert into public.backloggd_imports (profile_id, source_username, status, imported_count)
         values ($1, 'me', 'PREVIEWED', 0)`,
        [me],
      );
      assert.equal((await earned(tx, me)).has("imported-1"), false);
      await tx.query(
        `update public.backloggd_imports
            set status = 'COMPLETED', source_count = 12, validated_count = 12, imported_count = 12, committed_at = '2026-11-10T12:00:00Z'
          where profile_id = $1`,
        [me],
      );
      assert.equal(
        (await earned(tx, me)).get("imported-1"),
        "2026-11-10T12:00:00.000Z",
      );

      await tx.query(
        "insert into public.developer_apps (profile_id, name, created_at) values ($1, 'Neon', '2026-11-11T12:00:00Z')",
        [me],
      );
      assert.equal(
        (await earned(tx, me)).get("developer-1"),
        "2026-11-11T12:00:00.000Z",
      );

      await tx.query(
        "insert into public.list_folders (profile_id, name, created_at) values ($1, 'RPGs', '2026-11-12T12:00:00Z')",
        [me],
      );
      assert.equal(
        (await earned(tx, me)).get("folders-1"),
        "2026-11-12T12:00:00.000Z",
      );
      await tx.query(
        `insert into public.gallery_folders (profile_id, name, created_at)
         select $1, 'F' || i, make_timestamptz(2026, 11, 12 + i, 12, 0, 0, 'UTC')
           from generate_series(1, 9) as i`,
        [me],
      );
      assert.equal(
        (await earned(tx, me)).get("folders-10"),
        "2026-11-21T12:00:00.000Z",
      );
    }),
);

test("two-step verification is counted on the owner's own read", { skip }, () =>
  withRollback(async (tx) => {
    const me = await makeProfile(tx);
    await tx.query("reset role");
    await tx.become("authenticated", me);
    await tx.query("select public.claim_my_badges()");
    assert.equal((await earned(tx, me)).has("secure-1"), false);
    await tx.query(
      'update uloggd_auth."user" set two_factor_enabled = true where id = $1',
      [me],
    );
    await tx.become("authenticated", me);
    await tx.query("select public.claim_my_badges()");
    assert.ok((await earned(tx, me)).has("secure-1"));
  }),
);

test(
  "the secret badges counted from sessions, draws and reviews",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      const session = (minutes: number, when: string) =>
        tx.query(
          `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
           values ($1, 7001, 'g-1', date '2026-01-01', $2, $3)`,
          [me, minutes, when],
        );
      // 14h in UTC is 11h in São Paulo: nothing secret about it.
      await session(60, "2026-01-01T14:00:00Z");
      assert.deepEqual(
        [...(await earned(tx, me)).keys()].filter((slug) =>
          slug.startsWith("secret-"),
        ),
        [],
      );
      // 6h30 UTC is 3h30 in São Paulo.
      await session(30, "2026-01-02T06:30:00Z");
      let mine = await earned(tx, me);
      assert.equal(mine.get("secret-night-owl"), "2026-01-02T06:30:00.000Z");
      assert.equal(mine.has("secret-marathon"), false);
      await session(480, "2026-01-03T14:00:00Z");
      assert.equal(
        (await earned(tx, me)).get("secret-marathon"),
        "2026-01-03T14:00:00.000Z",
      );
      assert.equal((await earned(tx, me)).has("secret-comeback"), false);
      await session(30, "2026-07-10T14:00:00Z");
      assert.equal(
        (await earned(tx, me)).get("secret-comeback"),
        "2026-07-10T14:00:00.000Z",
      );

      await tx.query(
        `insert into public.mineral_grants (profile_id, level, mineral, created_at)
         values ($1, 2, 'COPPER', '2026-02-01T12:00:00Z')`,
        [me],
      );
      assert.equal((await earned(tx, me)).has("secret-ruby"), false);
      await tx.query(
        `insert into public.mineral_grants (profile_id, level, mineral, created_at)
         values ($1, 3, 'RUBY', '2026-02-02T12:00:00Z')`,
        [me],
      );
      assert.equal(
        (await earned(tx, me)).get("secret-ruby"),
        "2026-02-02T12:00:00.000Z",
      );

      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, created_at)
         values ($1, 9301, 'r-1', 'Curta.', '2026-03-01T14:00:00Z') returning id`,
        [me],
      );
      mine = await earned(tx, me);
      assert.equal(mine.has("secret-essay"), false);
      assert.equal(mine.has("secret-midnight"), false);
      // Edited into an essay.
      await tx.query(
        "update public.reviews set content = repeat('a', 5000) where id = $1",
        [review.id],
      );
      assert.ok((await earned(tx, me)).has("secret-essay"));
      // 3h30 UTC is 0h30 in São Paulo.
      await tx.query(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, created_at)
         values ($1, 9302, 'r-2', 'Tarde.', '2026-03-02T03:30:00Z')`,
        [me],
      );
      assert.equal(
        (await earned(tx, me)).get("secret-midnight"),
        "2026-03-02T03:30:00.000Z",
      );
    }),
);

test(
  "discoveries: signed in only, a closed list, once each, with their badge",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const other = await makeProfile(tx);
      await tx.query("reset role");
      await tx.become("anon");
      assert.equal(
        await tx.attempt("select public.claim_discovery('konami')"),
        "42501",
      );
      await tx.become("authenticated", me);
      assert.equal(
        await tx.attempt("select public.claim_discovery('anything')"),
        "22023",
      );
      const [first] = await tx.query<{ added: boolean }>(
        "select public.claim_discovery('not_found') as added",
      );
      const [again] = await tx.query<{ added: boolean }>(
        "select public.claim_discovery('not_found') as added",
      );
      assert.equal(first.added, true);
      assert.equal(again.added, false);
      // Nobody writes the table directly.
      assert.equal(
        await tx.attempt(
          "insert into public.profile_discoveries (profile_id, kind) values ($1, 'konami')",
          [me],
        ),
        "42501",
      );
      // The owner reads their own; nobody else does.
      const mineRows = await tx.query(
        "select kind from public.profile_discoveries",
      );
      assert.equal(mineRows.length, 1);
      await tx.become("authenticated", other);
      assert.equal(
        (await tx.query("select kind from public.profile_discoveries")).length,
        0,
      );
      const badges = await earned(tx, me);
      assert.ok(badges.has("secret-lost"));
      assert.equal(badges.has("secret-konami"), false);
      // An earned secret is read as any other badge.
      await tx.become("authenticated", other);
      const seen = await tx.query<{ slug: string }>(
        "select slug from public.profile_badges where profile_id = $1 and slug = 'secret-lost'",
        [me],
      );
      assert.equal(seen.length, 1);
    }),
);

test(
  "the backfill derives the new families as their triggers would",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const friend = await makeProfile(tx);
      await tx.query("reset role");
      const quiet = [
        "shop_purchases",
        "list_folders",
        "diary_entries",
        "reviews",
      ];
      for (const table of quiet)
        await tx.query(
          `alter table public.${table} disable trigger badges_after_insert`,
        );
      await purchase(tx, me, friend, "2026-11-02T12:00:00Z");
      await tx.query(
        "insert into public.list_folders (profile_id, name, created_at) values ($1, 'RPGs', '2026-11-12T12:00:00Z')",
        [me],
      );
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
         values ($1, 7001, 'g-1', date '2026-01-01', 30, '2026-01-02T06:30:00Z')`,
        [me],
      );
      await tx.query(
        "insert into public.profile_discoveries (profile_id, kind, discovered_at) values ($1, 'konami', '2026-11-20T12:00:00Z')",
        [me],
      );
      for (const table of quiet)
        await tx.query(
          `alter table public.${table} enable trigger badges_after_insert`,
        );
      let mine = await earned(tx, me);
      for (const slug of [
        "gifts-given-1",
        "folders-1",
        "secret-night-owl",
        "secret-konami",
      ])
        assert.equal(mine.has(slug), false, slug);

      // The migration's last step, over everybody.
      const families = [
        "shop_buys",
        "shop_gifts",
        "frames",
        "connections",
        "imports",
        "developer",
        "security",
        "profile_complete",
        "folders",
        "secret_night_owl",
        "secret_marathon",
        "secret_comeback",
        "secret_ruby",
        "secret_essay",
        "secret_midnight",
        "secret_gifted",
        "secret_lost",
        "secret_konami",
        "secret_brand",
      ];
      const backfill = () =>
        tx.query(
          `do $$ declare f text; begin
             foreach f in array array['${families.join("', '")}'] loop
               perform private.award_badges(f, null);
             end loop;
           end $$`,
        );
      await backfill();
      mine = await earned(tx, me);
      assert.equal(mine.get("gifts-given-1"), "2026-11-02T12:00:00.000Z");
      assert.equal(mine.get("folders-1"), "2026-11-12T12:00:00.000Z");
      assert.equal(mine.get("secret-night-owl"), "2026-01-02T06:30:00.000Z");
      assert.equal(mine.get("secret-konami"), "2026-11-20T12:00:00.000Z");
      assert.equal(mine.has("shop-buys-1"), false, "a gift is not a buy");
      assert.ok((await earned(tx, friend)).has("secret-gifted"));

      // Run again, nothing repeats.
      const count = async () =>
        (
          await tx.query<{ n: string }>(
            "select count(*) as n from public.profile_badges",
          )
        )[0].n;
      const before = await count();
      await backfill();
      assert.equal(await count(), before);
    }),
);

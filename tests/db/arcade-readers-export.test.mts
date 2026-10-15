import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  arcadeApp,
  arcadeSettings,
  asSuperuser,
  check,
  checkResult,
  consent,
  draftRelease,
  launch,
  liveGame,
  person,
  refusal,
} from "./arcade-fixtures.mts";

/**
 * What anyone may read (the directory and store pages, approved snapshots of
 * playable games only), what an account's export holds, and how long the
 * evidence stays (db/migrations/0127_arcade.sql, arcade.md 2.1, 5.6, 9.3).
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const DIRECTORY = "select public.arcade_directory($1, $2, $3) as page";
const PAGE = "select public.arcade_app_page($1) as page";

test(
  "the directory and store pages show approved snapshots of playable games",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      const first = await liveGame(tx, {
        url: "https://first-game.example.com/",
      });
      const second = await liveGame(tx, {
        url: "https://second-game.example.com/",
      });
      const third = await liveGame(tx, {
        url: "https://third-game.example.com/",
      });
      // Distinct names to search for, and approval times to order by.
      await asSuperuser(tx);
      let minutes = 30;
      for (const game of [first, second, third]) {
        await tx.query(
          "update public.arcade_listings set decided_at = now() - make_interval(mins => $2::int) where id = $1",
          [game.listing, minutes],
        );
        minutes -= 10;
      }
      // The draft the owner is editing never shows.
      await act(tx, "authenticated", first.owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [
          first.app,
          JSON.stringify({
            name: `Unreleased ${tag}`,
            tagline: "",
            description: { default_locale: "en", en: "Not yet." },
            tags: [],
            age_rating: "16",
            orientation: "any",
            platforms: ["desktop"],
            privacy_url: "https://studio.example.com/privacy",
            terms_url: null,
            support_url: "https://studio.example.com/support",
            controller_name: "Another Name",
            controller_country: "PT",
            privacy_contact: "privacy@studio.example.com",
          }),
        ],
      );

      await act(tx, "anon");
      const pageOf = async (
        search: string | null,
        cursor: string | null,
        size: number,
      ) =>
        (
          await tx.query<{
            page: {
              data: { slug: string; name: string }[];
              next: string | null;
            };
          }>(DIRECTORY, [search, cursor, size])
        )[0].page;
      const all = await pageOf("Pixel Quest", null, 48);
      const ours = all.data.filter((item) =>
        [first.slug, second.slug, third.slug].includes(item.slug),
      );
      assert.deepEqual(
        ours.map((item) => item.slug),
        [third.slug, second.slug, first.slug],
        "newest approval first",
      );
      assert.equal(
        all.data.some((item) => item.name.includes(tag)),
        false,
      );
      assert.deepEqual(Object.keys(ours[0]).sort(), [
        "age_rating",
        "controller_name",
        "icon_url",
        "name",
        "platforms",
        "slug",
        "tagline",
        "tags",
        "tile_url",
      ]);
      // Paging by cursor walks the same order without repeats.
      const one = await pageOf("Pixel Quest", null, 1);
      assert.equal(one.data.length, 1);
      assert.ok(one.next);
      const two = await pageOf("Pixel Quest", one.next, 1);
      assert.notEqual(two.data[0].slug, one.data[0].slug);
      assert.equal(
        await refusal(tx, DIRECTORY, [null, "not-a-cursor", 10]),
        "22023 fields_invalid",
      );
      // A search with LIKE's wildcards is taken literally.
      assert.equal((await pageOf("%", null, 10)).data.length, 0);

      // A store page, from the approved listing and the live release.
      const [page] = await tx.query<{ page: Record<string, unknown> }>(PAGE, [
        first.slug,
      ]);
      assert.equal(page.page.app_id, first.app);
      assert.equal(page.page.name, "Pixel Quest");
      assert.equal(page.page.controller_country, "BR");
      assert.equal(page.page.host, "first-game.example.com");
      assert.deepEqual(page.page.scopes, ["identify"]);
      assert.deepEqual(page.page.screenshots, []);
      assert.ok(page.page.reviewed_at);

      // Hidden, suspended, removed, flagged or banned: no page, no entry.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_apps set status = 'suspended' where id = $1",
        [second.app],
      );
      await tx.query(
        "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'test')",
        [third.app],
      );
      await act(tx, "anon");
      for (const slug of [second.slug, third.slug, "no-such-game"]) {
        const [gone] = await tx.query<{ page: unknown }>(PAGE, [slug]);
        assert.equal(gone.page, null, slug);
      }
      const after = await pageOf("Pixel Quest", null, 48);
      assert.deepEqual(
        after.data
          .filter((item) =>
            [first.slug, second.slug, third.slug].includes(item.slug),
          )
          .map((item) => item.slug),
        [first.slug],
      );
      // A host on the denylist: the launch refuses it, so nothing offers it.
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_host_denylist (pattern, reason) values ('first-game.example.com', 'phishing')",
      );
      await act(tx, "anon");
      const [denied] = await tx.query<{ page: unknown }>(PAGE, [first.slug]);
      assert.equal(denied.page, null);
      assert.equal(
        (await pageOf("Pixel Quest", null, 48)).data.some(
          (item) => item.slug === first.slug,
        ),
        false,
      );
      // The tables themselves stay closed to visitors.
      for (const table of [
        "arcade_apps",
        "arcade_listings",
        "arcade_releases",
        "arcade_url_checks",
      ])
        assert.equal(
          (await refusal(tx, `select * from public.${table} limit 1`))?.slice(
            0,
            5,
          ),
          "42501",
          table,
        );
    });
  },
);

test(
  "the export holds developer apps and every Arcade row of the account, and nobody else's",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      await tx.query("select public.accept_arcade_notice($1)", [
        record.instance_id,
      ]);
      await consent(tx, record.instance_id);

      await act(tx, "authenticated", game.owner);
      const [developerExport] = await tx.query<{
        data: Record<string, unknown[]>;
      }>("select public.export_account_data() as data");
      const data = developerExport.data;
      assert.equal(data.developer_apps.length, 1);
      assert.equal((data.developer_apps[0] as { id: string }).id, game.app);
      const [app] = data.arcade_apps as {
        id: string;
        listings: { media: unknown[] }[];
        releases: Record<string, unknown>[];
        checks: Record<string, unknown>[];
        events: Record<string, unknown>[];
      }[];
      assert.equal(app.id, game.app);
      assert.equal(app.listings.length, 1);
      assert.equal(app.releases.length, 1);
      assert.ok(app.checks.length >= 2);
      assert.ok(app.events.length >= 2);
      // Never who reviewed or checked, or a check's token.
      assert.equal("review_claimed_by" in app.releases[0], false);
      assert.equal("check_token" in app.checks[0], false);
      assert.equal("requested_by" in app.checks[0], false);
      assert.equal("actor_id" in app.events[0], false);
      assert.equal(data.arcade_developer_terms.length, 1);
      assert.equal(data.arcade_origins.length, 1);
      // 0130: whether staff blocked the account from publishing; null when not.
      assert.equal(data.arcade_publisher_block, null);
      assert.deepEqual(
        data.arcade_grants,
        [],
        "the developer's export holds a player's grant",
      );

      assert.deepEqual(data.arcade_data_events, []);

      // What uloggd keeps and sends the game about the player's grant is
      // theirs too, without the worker's lease.
      await act(tx, "authenticated", player);
      await tx.query("select public.set_arcade_nickname($1, 'Outro Nome')", [
        game.app,
      ]);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      await act(tx, "backend");
      await tx.query("select * from private.claim_arcade_data_events(10)");
      await act(tx, "authenticated", player);
      const [playerExport] = await tx.query<{
        data: Record<string, unknown[]>;
      }>("select public.export_account_data() as data");
      assert.equal(playerExport.data.arcade_grants.length, 1);
      assert.equal(playerExport.data.arcade_notices.length, 1);
      assert.equal(playerExport.data.arcade_plays.length, 1);
      assert.deepEqual(playerExport.data.arcade_apps, []);
      assert.deepEqual(playerExport.data.developer_apps, []);
      const events = playerExport.data.arcade_data_events as Record<
        string,
        unknown
      >[];
      assert.deepEqual(
        events.map((event) => [event.event, event.nickname]),
        [
          ["nickname_changed", "Outro Nome"],
          ["grant_revoked", null],
        ],
      );
      assert.equal("lease_token" in events[0], false);
      assert.equal("lease_until" in events[0], false);
    });
  },
);

test(
  "the export carries each check's registrable domain and network facts, never a registrant",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await arcadeSettings(tx, { network_lookups: true });
      const domain = `export-${randomUUID().slice(0, 8)}.example.com`;
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app, {
        entry_url: `https://play.${domain}/`,
      });
      const base = checkResult();
      // What this build's checker sends, beside what it must never keep.
      const found = {
        ...base,
        network: {
          ...base.network,
          registrable_domain: domain,
          facts: {
            domain: {
              registrar: "Example Registrar, Inc.",
              registered_at: "2020-01-02T03:04:05Z",
              registrant: {
                name: "Fulano de Tal",
                email: "fulano@example.com",
              },
            },
            addresses: [
              { address: "203.0.113.7", asn: 64500, holder: "EXAMPLE-NET" },
            ],
          },
        },
      };
      const done = await check(tx, owner, app, release, "manual", found);

      await act(tx, "authenticated", owner);
      const [{ data }] = await tx.query<{
        data: { arcade_apps: { checks: Record<string, unknown>[] }[] };
      }>("select public.export_account_data() as data");
      const exported = data.arcade_apps[0].checks.find(
        (one) => one.id === done.id,
      );
      assert.ok(exported);
      assert.equal(exported.registrable_domain, domain);
      const facts = exported.network_facts as {
        domain: { registrar: string; registered_at: string };
        addresses: { asn: number }[];
      };
      assert.equal(facts.domain.registrar, "Example Registrar, Inc.");
      assert.equal(
        new Date(facts.domain.registered_at).toISOString(),
        "2020-01-02T03:04:05.000Z",
      );
      assert.deepEqual(
        facts.addresses.map((one) => one.asn),
        [64500],
      );
      assert.equal(JSON.stringify(data).includes("Fulano"), false);
    });
  },
);

test("a directory page holds up to 60 games", skip, async () => {
  await withRollback(async (tx) => {
    // 61 listed games written directly: what the readers need of each is a
    // listed app, its approved listing, its live release and its origin.
    const owner = await person(tx, 30);
    const tag = randomUUID().slice(0, 8);
    await tx.query(
      `with made as (
         select gen_random_uuid() as id, n from generate_series(1, 61) as n
       ), apps as (
         insert into public.arcade_apps (id, profile_id, slug, status, listed_at)
         select m.id, $1, 'page-' || $2 || '-' || m.n, 'listed', now() - make_interval(secs => m.n)
           from made m
         returning id, slug
       ), listings as (
         insert into public.arcade_listings (
           app_id, number, status, name, description, age_rating, platforms,
           privacy_url, support_url, controller_name, controller_country, privacy_contact, decided_at
         )
         select a.id, 1, 'approved', 'Page ' || $2, '{"default_locale": "en", "en": "A game."}',
                'L', array['desktop'], 'https://studio.example.com/privacy',
                'https://studio.example.com/support', 'Studio', 'BR', 'privacy@studio.example.com', now()
           from apps a
         returning id, app_id
       ), releases as (
         insert into public.arcade_releases (app_id, number, status, entry_url, entry_origin, entry_path, platforms, approved_at)
         select a.id, 1, 'approved', 'https://' || a.slug || '.example.com/', 'https://' || a.slug || '.example.com',
                '/', array['desktop'], now()
           from apps a
         returning id, app_id, entry_origin
       )
       insert into private.arcade_origins (origin, app_id, profile_id)
       select r.entry_origin, r.app_id, $1 from releases r`,
      [owner, tag],
    );
    // A statement's own CTEs cannot see what its siblings inserted.
    await tx.query(
      `update public.arcade_apps a
          set approved_listing_id = l.id, live_release_id = r.id
         from public.arcade_listings l, public.arcade_releases r
        where l.app_id = a.id and r.app_id = a.id and a.slug like 'page-' || $1 || '-%'`,
      [tag],
    );
    await act(tx, "anon");
    const [first] = await tx.query<{
      page: { data: unknown[]; next: string | null };
    }>(DIRECTORY, [`Page ${tag}`, null, 100]);
    assert.equal(first.page.data.length, 60, "DIRECTORY_PAGE_MAX");
    assert.ok(first.page.next);
    const [rest] = await tx.query<{
      page: { data: unknown[]; next: string | null };
    }>(DIRECTORY, [`Page ${tag}`, first.page.next, 60]);
    assert.equal(rest.page.data.length, 1);
    assert.equal(rest.page.next, null);
  });
});

test(
  "pruning keeps plays 90 days, checks 180, settled events 30, removed apps 180",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const old = await launch(tx, player, "live", game.slug);
      const recent = await launch(tx, player, "live", game.slug);
      await consent(tx, recent.instance_id);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set last_seen_at = now() - interval '91 days' where id = $1",
        [old.instance_id],
      );
      const [oldCheck] = await tx.query<{ id: string }>(
        "select id from public.arcade_url_checks where app_id = $1 order by created_at limit 1",
        [game.app],
      );
      await tx.query(
        "update public.arcade_url_checks set created_at = now() - interval '181 days' where id = $1",
        [oldCheck.id],
      );
      await tx.query(
        "update private.arcade_data_events set delivered_at = now() - interval '31 days' where app_id = $1",
        [game.app],
      );
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      const remaining = async (sql: string, values: unknown[]) =>
        (await tx.query<{ n: number }>(sql, values))[0].n;
      assert.equal(
        await remaining(
          "select count(*)::int as n from public.arcade_plays where id = $1",
          [old.instance_id],
        ),
        0,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from public.arcade_plays where id = $1",
          [recent.instance_id],
        ),
        1,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from public.arcade_url_checks where id = $1",
          [oldCheck.id],
        ),
        0,
      );
      assert.ok(
        (await remaining(
          "select count(*)::int as n from public.arcade_url_checks where app_id = $1",
          [game.app],
        )) >= 1,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from private.arcade_data_events where app_id = $1",
          [game.app],
        ),
        0,
      );

      // A removed app's evidence stays 180 days, then goes; its slug and
      // origin stay taken, and a grant still live then tells no game, since
      // there is none left to tell.
      const keeper = await person(tx, 30);
      const kept = await launch(tx, keeper, "live", game.slug);
      await consent(tx, kept.instance_id, "Ainda Aqui");
      await act(tx, "authenticated", game.owner);
      await tx.query("select * from public.remove_arcade_app($1)", [game.app]);
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      assert.equal(
        await remaining(
          "select count(*)::int as n from public.arcade_apps where id = $1",
          [game.app],
        ),
        1,
      );
      await tx.query(
        "update public.arcade_apps set removed_at = now() - interval '181 days' where id = $1",
        [game.app],
      );
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      assert.equal(
        await remaining(
          "select count(*)::int as n from public.arcade_apps where id = $1",
          [game.app],
        ),
        0,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from public.arcade_grants where app_id = $1",
          [game.app],
        ),
        0,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from private.arcade_data_events where app_id = $1",
          [game.app],
        ),
        0,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from private.arcade_retired_slugs where slug = $1",
          [game.slug],
        ),
        1,
      );
      assert.equal(
        await remaining(
          "select count(*)::int as n from private.arcade_origins where app_id = $1",
          [game.app],
        ),
        1,
      );
    });
  },
);

test(
  "the backend's small readers: an owner's contact and an app's cache keys",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      await act(tx, "backend");
      const [contact] = await tx.query<{
        email: string;
        locale: string;
        name: string;
      }>("select * from private.arcade_owner_contact($1)", [game.app]);
      assert.match(contact.email, /@uloggd\.invalid$/);
      assert.equal(contact.locale, "pt-BR");
      assert.equal(contact.name, "Pixel Quest");
      const byApp = await tx.query<{ app_id: string; slug: string }>(
        "select * from private.arcade_app_keys($1, null)",
        [game.app],
      );
      assert.deepEqual(byApp, [{ app_id: game.app, slug: game.slug }]);
      const byOwner = await tx.query<{ app_id: string }>(
        "select * from private.arcade_app_keys(null, $1)",
        [game.owner],
      );
      assert.deepEqual(
        byOwner.map((row) => row.app_id),
        [game.app],
      );
      assert.equal(
        (await tx.query("select * from private.arcade_app_keys(null, null)"))
          .length,
        0,
      );
    });
  },
);

test(
  "nobody writes the Arcade tables directly, the owner and the player included",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      await consent(tx, record.instance_id);
      const writes: [string, string, unknown[]][] = [
        [
          game.owner,
          "update public.arcade_apps set status = 'listed', approved_listing_id = null where id = $1",
          [game.app],
        ],
        [
          game.owner,
          "update public.arcade_releases set status = 'approved' where app_id = $1",
          [game.app],
        ],
        [
          game.owner,
          "update public.arcade_listings set status = 'approved' where app_id = $1",
          [game.app],
        ],
        [
          game.owner,
          "delete from public.arcade_url_checks where app_id = $1",
          [game.app],
        ],
        [
          game.owner,
          "insert into public.arcade_app_events (app_id, kind) values ($1, 'relisted')",
          [game.app],
        ],
        [
          player,
          "update public.arcade_grants set nickname = 'Direto' where app_id = $1",
          [game.app],
        ],
        [
          player,
          "update public.arcade_plays set active_seconds = 99999 where app_id = $1",
          [game.app],
        ],
        [
          player,
          "delete from public.arcade_grants where app_id = $1",
          [game.app],
        ],
        [
          player,
          "insert into public.arcade_notices (profile_id, app_id, origin) values (gen_random_uuid(), $1, 'https://x.example.com')",
          [game.app],
        ],
      ];
      for (const [who, sql, values] of writes) {
        await act(tx, "authenticated", who);
        assert.equal(
          (await refusal(tx, sql, values))?.slice(0, 5),
          "42501",
          sql,
        );
      }
      for (const sql of [
        "select * from private.arcade_settings",
        "select * from private.arcade_origins",
        "select * from private.arcade_data_events",
        "select * from private.arcade_flags",
        "select * from private.arcade_publisher_blocks",
        // 0131: the network facts, the origins' domains, the network denylist.
        "select * from private.arcade_domain_facts",
        "select * from private.arcade_address_facts",
        "select * from private.arcade_origin_domains",
        "select * from private.arcade_network_denylist",
      ]) {
        await act(tx, "authenticated", game.owner);
        assert.equal((await refusal(tx, sql))?.slice(0, 5), "42501", sql);
        await act(tx, "backend");
        assert.equal(
          (await refusal(tx, sql))?.slice(0, 5),
          "42501",
          `${sql} as the backend`,
        );
      }
    });
  },
);

import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  act,
  approve,
  approvedListing,
  arcadeApp,
  arcadeSettings,
  asSuperuser,
  check,
  checkResult,
  developerApp,
  draftRelease,
  freshSlug,
  listingFields,
  person,
  refusal,
  refusalHint,
  releaseFields,
  SHA,
  TERMS,
} from "./arcade-fixtures.mts";
import {
  CHECKLIST,
  claim,
  DECIDE_RELEASE,
  PASSKEY,
  personaPlay,
  staffCheck,
  staffMember,
  timeline,
} from "./arcade-staff-fixtures.mts";
import type {
  ArcadeQueueItem,
  ArcadeReviewItem,
} from "../../src/features/arcade/contracts";

/**
 * A host's network (db/migrations/0131_arcade_network_hardening.sql,
 * arcade.md 8.1 and 9.x): what a check keeps of the registrable domain and
 * of the registration and address facts the checker looked up, the
 * checker's cache, the network denylist and its verdict on submitting,
 * approving and making live, a young domain, the ban rule for whole
 * domains, the staff cards and the prune. Each actor is the role a request
 * would use: the owner, staff, the backend, a stranger.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const RESOLVED = "203.0.113.7";
const DAY = 86_400_000;

type NetworkOptions = {
  domain?: string | null;
  registrar?: string;
  /** Days since the registration; null leaves the date out (unknown). */
  registeredDaysAgo?: number | null;
  asn?: number;
  /** false sends no facts at all, as the previous build's checker. */
  facts?: boolean;
  domainError?: string | null;
};

/**
 * A passing check result whose network says the registrable domain and,
 * unless told otherwise, what RDAP and the ASN lookup found, with keys the
 * database must never keep (the registrant and its contacts) and an
 * address the check did not resolve.
 */
function networkResult({
  domain = null,
  registrar = "Example Registrar, Inc.",
  registeredDaysAgo = 400,
  asn = 64500,
  facts = true,
  domainError = null,
}: NetworkOptions = {}) {
  const base = checkResult();
  const now = Date.now();
  const at = (days: number) => new Date(now - days * DAY).toISOString();
  return {
    ...base,
    network: {
      ...base.network,
      registrable_domain: domain,
      ...(facts
        ? {
            facts: {
              domain: {
                registrar,
                registrar_iana_id: 1068,
                ...(registeredDaysAgo === null
                  ? {}
                  : { registered_at: at(registeredDaysAgo) }),
                expires_at: at(-300),
                statuses: ["Client Transfer Prohibited", "active"],
                nameservers: ["NS1.Example-DNS.com.", "not a host!"],
                source: "rdap.example-registry.com",
                error: domainError,
                fetched_at: at(0),
                registrant: {
                  name: "Fulano de Tal",
                  email: "fulano@example.com",
                },
                entities: [{ roles: ["registrant"], handle: "FULANO-1" }],
              },
              addresses: [
                {
                  address: RESOLVED,
                  asn,
                  holder: "EXAMPLE-NET",
                  prefix: "203.0.113.0/24",
                  source: "ripestat",
                  fetched_at: at(0),
                },
                { address: "198.51.100.9", asn: 64501, holder: "ELSEWHERE" },
                { address: RESOLVED, asn: 1, holder: "SECOND COPY" },
              ],
            },
          }
        : {}),
    },
  };
}

/** A fresh registrable domain under example.com, and a host on it. */
function freshDomain() {
  const domain = `net-${randomUUID().slice(0, 8)}.example.com`;
  return { domain, host: `play.${domain}`, url: `https://play.${domain}/` };
}

/**
 * A listed game at `url` whose checks answer `result`. The caller is left
 * as the superuser.
 */
async function liveOn(
  tx: Tx,
  url: string,
  result: ReturnType<typeof networkResult>,
) {
  const { owner, app, slug } = await arcadeApp(tx);
  await approvedListing(tx, owner, app);
  const release = await draftRelease(tx, owner, app, { entry_url: url });
  const submitCheck = await check(tx, owner, app, release, "submit", result);
  await tx.query("select * from public.submit_arcade_release($1, $2, $3)", [
    app,
    release,
    submitCheck.id,
  ]);
  await approve(tx, release);
  const liveCheck = await check(tx, owner, app, release, "make_live", result);
  await tx.query("select * from public.set_arcade_live_release($1, $2, $3)", [
    app,
    release,
    liveCheck.id,
  ]);
  await asSuperuser(tx);
  return { owner, app, slug, release };
}

async function checkRow(tx: Tx, id: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{
    passed: boolean;
    registrable_domain: string | null;
    network_facts: {
      domain: Record<string, unknown> | null;
      addresses: Record<string, unknown>[];
    } | null;
  }>(
    "select passed, registrable_domain, network_facts from public.arcade_url_checks where id = $1",
    [id],
  );
  return row;
}

const NETWORK_DENYLIST =
  "select public.set_arcade_network_denylist($1, $2, $3, $4, $5)";

test(
  "a check keeps its host's registrable domain, and the facts only while lookups are on",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { domain, url } = freshDomain();
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app, { entry_url: url });

      // Lookups off (0130's default): the domain is kept, the facts are not.
      const off = await check(
        tx,
        owner,
        app,
        release,
        "manual",
        networkResult({ domain: domain.toUpperCase() }),
      );
      assert.equal(off.answer.passed, true);
      const offRow = await checkRow(tx, off.id);
      assert.equal(offRow.registrable_domain, domain);
      assert.equal(offRow.network_facts, null);
      const [{ cached }] = await tx.query<{ cached: number }>(
        "select count(*)::int as cached from private.arcade_domain_facts where registrable_domain = $1",
        [domain],
      );
      assert.equal(cached, 0);
      // The claimed origin keeps its registrable domain.
      const [origin] = await tx.query<{ registrable_domain: string }>(
        "select registrable_domain from private.arcade_origin_domains where origin = $1",
        [url.slice(0, -1)],
      );
      assert.equal(origin.registrable_domain, domain);

      // A domain that is not over the host, or not a domain, is not kept.
      for (const wrong of [
        "elsewhere.example.org",
        "example",
        "ay." + domain,
        "x".repeat(300) + ".com",
      ]) {
        const odd = await check(
          tx,
          owner,
          app,
          release,
          "manual",
          networkResult({ domain: wrong, facts: false }),
        );
        assert.equal((await checkRow(tx, odd.id)).registrable_domain, null);
      }

      // Lookups on: the facts the checker found, and nothing else of them.
      await arcadeSettings(tx, { network_lookups: true });
      const on = await check(
        tx,
        owner,
        app,
        release,
        "manual",
        networkResult({ domain }),
      );
      const facts = (await checkRow(tx, on.id)).network_facts;
      assert.ok(facts);
      assert.deepEqual(Object.keys(facts.domain ?? {}).sort(), [
        "changed_at",
        "error",
        "expires_at",
        "fetched_at",
        "nameservers",
        "registered_at",
        "registrable_domain",
        "registrar",
        "registrar_iana_id",
        "source",
        "statuses",
      ]);
      assert.equal(facts.domain?.registrar, "Example Registrar, Inc.");
      assert.equal(facts.domain?.registrar_iana_id, 1068);
      assert.deepEqual(facts.domain?.statuses, [
        "client transfer prohibited",
        "active",
      ]);
      assert.deepEqual(facts.domain?.nameservers, ["ns1.example-dns.com"]);
      assert.equal(JSON.stringify(facts).includes("Fulano"), false);
      assert.equal(JSON.stringify(facts).includes("registrant"), false);
      // Only the address the check resolved, once.
      assert.deepEqual(
        facts.addresses.map((one) => [one.address, one.asn, one.holder]),
        [[RESOLVED, 64500, "EXAMPLE-NET"]],
      );
      assert.equal(facts.addresses[0].prefix, "203.0.113.0/24");

      // The checker's cache has them too.
      const [registration] = await tx.query<{
        registrar: string;
        nameservers: string[];
      }>(
        "select registrar, nameservers from private.arcade_domain_facts where registrable_domain = $1",
        [domain],
      );
      assert.deepEqual(registration, {
        registrar: "Example Registrar, Inc.",
        nameservers: ["ns1.example-dns.com"],
      });
      const [address] = await tx.query<{ asn: string; holder: string }>(
        "select asn::text, holder from private.arcade_address_facts where address = $1::inet",
        [RESOLVED],
      );
      assert.deepEqual(address, { asn: "64500", holder: "EXAMPLE-NET" });

      // A failed lookup never replaces one that answered; a newer answer
      // does.
      await tx.query(
        "update private.arcade_domain_facts set fetched_at = now() - interval '8 days' where registrable_domain = $1",
        [domain],
      );
      await check(
        tx,
        owner,
        app,
        release,
        "manual",
        networkResult({ domain, registrar: "Nobody", domainError: "timeout" }),
      );
      await asSuperuser(tx);
      const [kept] = await tx.query<{
        registrar: string;
        error: string | null;
      }>(
        "select registrar, error from private.arcade_domain_facts where registrable_domain = $1",
        [domain],
      );
      assert.deepEqual(kept, {
        registrar: "Example Registrar, Inc.",
        error: null,
      });
      await check(
        tx,
        owner,
        app,
        release,
        "manual",
        networkResult({ domain, registrar: "Another Registrar" }),
      );
      await asSuperuser(tx);
      const [renewed] = await tx.query<{ registrar: string }>(
        "select registrar from private.arcade_domain_facts where registrable_domain = $1",
        [domain],
      );
      assert.equal(renewed.registrar, "Another Registrar");
    });
  },
);

test(
  "a result without the new keys completes as before, with nothing known",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await arcadeSettings(tx, { network_lookups: true });
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app, {
        entry_url: freshDomain().url,
      });
      const old = await check(tx, owner, app, release, "manual", checkResult());
      assert.equal(old.answer.passed, true);
      const row = await checkRow(tx, old.id);
      assert.deepEqual(row, {
        passed: true,
        registrable_domain: null,
        network_facts: null,
      });
      // Facts that are not an object are nothing either.
      const notAnObject = {
        ...checkResult(),
        network: { ...checkResult().network, facts: "lots" },
      };
      const odd = await check(tx, owner, app, release, "manual", notAnObject);
      assert.equal((await checkRow(tx, odd.id)).network_facts, null);
    });
  },
);

test(
  "the owner reads a check's registrable domain, never its facts",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await arcadeSettings(tx, { network_lookups: true });
      const { domain, url } = freshDomain();
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app, { entry_url: url });
      const done = await check(
        tx,
        owner,
        app,
        release,
        "manual",
        networkResult({ domain }),
      );
      await act(tx, "authenticated", owner);
      const [mine] = await tx.query<{ registrable_domain: string }>(
        "select registrable_domain from public.arcade_url_checks where id = $1",
        [done.id],
      );
      assert.equal(mine.registrable_domain, domain);
      assert.equal(
        await refusal(
          tx,
          "select network_facts from public.arcade_url_checks where id = $1",
          [done.id],
        ),
        "42501 permission denied for table arcade_url_checks",
      );
      // UrlCheck says it too, in the owner view.
      const [{ view }] = await tx.query<{
        view: {
          releases: {
            last_check: { network: Record<string, unknown> } | null;
          }[];
        };
      }>("select public.arcade_owner_view($1) as view", [app]);
      const network = view.releases[0].last_check?.network ?? {};
      assert.equal(network.registrable_domain, domain);
      assert.equal("facts" in network, false);
      assert.equal(JSON.stringify(view).includes("Example Registrar"), false);

      // Staff read the facts through the review item only; a stranger
      // reads no check at all.
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      assert.equal(
        (
          await refusal(
            tx,
            "select network_facts from public.arcade_url_checks where id = $1",
            [done.id],
          )
        )?.slice(0, 5),
        "42501",
      );
      const stranger = await person(tx);
      await act(tx, "authenticated", stranger);
      assert.deepEqual(
        await tx.query(
          "select registrable_domain from public.arcade_url_checks where id = $1",
          [done.id],
        ),
        [],
      );
    });
  },
);

test(
  "the network tables are closed to every role, and the checker's cache is the backend's",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner } = await arcadeApp(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      for (const table of [
        "private.arcade_origin_domains",
        "private.arcade_domain_facts",
        "private.arcade_address_facts",
        "private.arcade_network_denylist",
      ]) {
        for (const [role, who] of [
          ["authenticated", owner],
          ["authenticated", moderator],
          ["anon", null],
          ["backend", null],
        ] as const) {
          await act(tx, role, who);
          assert.equal(
            (await refusal(tx, `select * from ${table} limit 1`))?.slice(0, 5),
            "42501",
            `${table} as ${role}`,
          );
        }
      }
      const READ =
        "select private.arcade_cached_network_facts($1, $2::inet[]) as cached";
      for (const [role, who] of [
        ["authenticated", owner],
        ["authenticated", moderator],
        ["anon", null],
      ] as const) {
        await act(tx, role, who);
        assert.equal(
          (await refusal(tx, READ, ["example.com", []]))?.slice(0, 5),
          "42501",
          role,
        );
      }
      // The denylist's setter is staff's (it checks who calls); the backend
      // and visitors cannot call it at all.
      for (const role of ["anon", "backend"] as const) {
        await act(tx, role);
        assert.equal(
          (
            await refusal(tx, NETWORK_DENYLIST, [
              "asn",
              "1",
              "deny",
              true,
              null,
            ])
          )?.slice(0, 5),
          "42501",
          role,
        );
      }

      // What the checker may skip: fresh answers for a week, failures for
      // an hour; anything missing is stale.
      const { domain } = freshDomain();
      await asSuperuser(tx);
      await tx.query(
        `insert into private.arcade_domain_facts (registrable_domain, registrar, fetched_at)
         values ($1, 'Example Registrar, Inc.', now() - interval '6 days')`,
        [domain],
      );
      await tx.query(
        `insert into private.arcade_address_facts (address, asn, holder, error, fetched_at) values
           ('192.0.2.1', 64500, 'EXAMPLE-NET', null, now() - interval '8 days'),
           ('192.0.2.2', null, null, 'timeout', now() - interval '30 minutes'),
           ('192.0.2.3', null, null, 'timeout', now() - interval '2 hours')`,
      );
      type Cached = {
        lookups: boolean;
        domain: { registrable_domain: string; registrar: string } | null;
        addresses: { address: string; asn: number | null }[];
        stale: { domain: boolean; addresses: string[] };
      };
      const read = async (wanted: string | null, addresses: string[]) => {
        await act(tx, "backend");
        const [{ cached }] = await tx.query<{ cached: Cached }>(READ, [
          wanted,
          addresses,
        ]);
        await asSuperuser(tx);
        return cached;
      };
      const first = await read(domain.toUpperCase(), [
        "192.0.2.3",
        "192.0.2.1",
        "192.0.2.2",
        "192.0.2.4",
        "192.0.2.1",
      ]);
      assert.equal(first.lookups, false);
      assert.equal(first.domain?.registrable_domain, domain);
      assert.equal(first.domain?.registrar, "Example Registrar, Inc.");
      assert.deepEqual(
        first.addresses.map((one) => one.address),
        ["192.0.2.3", "192.0.2.1", "192.0.2.2"],
      );
      assert.deepEqual(first.stale, {
        domain: false,
        addresses: ["192.0.2.3", "192.0.2.1", "192.0.2.4"],
      });
      await tx.query(
        "update private.arcade_domain_facts set fetched_at = now() - interval '8 days' where registrable_domain = $1",
        [domain],
      );
      await arcadeSettings(tx, { network_lookups: true });
      const later = await read(domain, []);
      assert.equal(later.lookups, true);
      assert.equal(later.stale.domain, true);
      const unknown = await read("never-seen.example.com", []);
      assert.equal(unknown.domain, null);
      assert.equal(unknown.stale.domain, true);
      const none = await read(null, []);
      assert.deepEqual(none.stale, { domain: false, addresses: [] });
    });
  },
);

test(
  "the network denylist: any staff member adds, an admin on a passkey session lifts or weakens",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner } = await arcadeApp(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });

      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "deny",
          true,
          null,
        ]),
        "42501 not_reviewer",
      );

      await act(tx, "authenticated", moderator, { passkey: false });
      for (const [kind, value, action, field] of [
        ["host", "64500", "deny", "kind"],
        ["asn", "AS64500", "deny", "value"],
        ["asn", "0", "deny", "value"],
        ["asn", "064500", "deny", "value"],
        ["asn", "4294967296", "deny", "value"],
        ["registrar", "   ", "deny", "value"],
        ["registrar", "Bad‮Name", "deny", "value"],
        ["registrar", "x".repeat(201), "deny", "value"],
        ["asn", "64500", "block", "action"],
      ])
        assert.equal(
          await refusalHint(tx, NETWORK_DENYLIST, [
            kind,
            value,
            action,
            true,
            null,
          ]),
          `22023 fields_invalid ${field}`,
          `${kind} ${value} ${action}`,
        );
      assert.equal(
        await refusalHint(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "deny",
          null,
          null,
        ]),
        "22023 fields_invalid active",
      );

      // Adding: at once, with or without a reason, and a flag made a denial.
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          " 64500 ",
          "flag",
          true,
          "bulletproof hosting",
        ]),
        null,
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "registrar",
          " Shady Names, LLC ",
          "deny",
          true,
          null,
        ]),
        null,
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "deny",
          true,
          null,
        ]),
        null,
      );
      // The same again changes nothing and writes no line; another case of
      // a registrar's name is the same registrar.
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "deny",
          true,
          null,
        ]),
        null,
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "registrar",
          "shady names, llc",
          "deny",
          true,
          null,
        ]),
        null,
      );
      // Weakening a denial, or lifting an entry, is an admin's on a passkey
      // session.
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "flag",
          true,
          null,
        ]),
        "42501 admin_required",
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          null,
          false,
          null,
        ]),
        "42501 admin_required",
      );
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "flag",
          true,
          null,
        ]),
        "42501 passkey_required",
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "registrar",
          "SHADY NAMES, LLC",
          null,
          false,
          null,
        ]),
        "42501 passkey_required",
      );

      await act(tx, "authenticated", admin, PASSKEY);
      const [{ overview }] = await tx.query<{
        overview: {
          network_denylist: {
            kind: string;
            value: string;
            action: string;
            reason: string | null;
            added_at: string;
          }[];
        };
      }>("select public.arcade_access_overview() as overview");
      const ours = overview.network_denylist.filter(
        (row) => row.value === "64500" || row.value === "Shady Names, LLC",
      );
      assert.deepEqual(
        ours.map(({ kind, value, action, reason }) => ({
          kind,
          value,
          action,
          reason,
        })),
        [
          {
            kind: "asn",
            value: "64500",
            action: "deny",
            reason: "bulletproof hosting",
          },
          {
            kind: "registrar",
            value: "Shady Names, LLC",
            action: "deny",
            reason: null,
          },
        ],
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "asn",
          "64500",
          "flag",
          true,
          null,
        ]),
        null,
      );
      assert.equal(
        await refusal(tx, NETWORK_DENYLIST, [
          "registrar",
          "SHADY NAMES, LLC",
          null,
          false,
          null,
        ]),
        null,
      );
      await asSuperuser(tx);
      const left = await tx.query<{
        kind: string;
        value: string;
        action: string;
      }>(
        "select kind, value, action from private.arcade_network_denylist where value in ('64500', 'Shady Names, LLC')",
      );
      assert.deepEqual(left, [{ kind: "asn", value: "64500", action: "flag" }]);

      // One audit line per change, none for what changed nothing. Every
      // line of one transaction has the same time, so they are compared as
      // a set.
      const lines = await tx.query<{
        moderator_id: string;
        reason: string | null;
        metadata: Record<string, unknown>;
      }>(
        `select moderator_id, reason, metadata from public.moderation_actions
          where action = 'ARCADE_ACCESS_CHANGED' and metadata ->> 'access' = 'network_denylist'
            and moderator_id = any($1::uuid[])`,
        [[moderator, admin]],
      );
      const asText = (rows: unknown[][]) =>
        rows.map((row) => JSON.stringify(row)).sort();
      assert.deepEqual(
        asText(
          lines.map((line) => [
            line.moderator_id,
            line.reason,
            line.metadata.kind,
            line.metadata.value,
            line.metadata.action,
            line.metadata.allowed,
          ]),
        ),
        asText([
          [moderator, "bulletproof hosting", "asn", "64500", "flag", false],
          [moderator, null, "registrar", "Shady Names, LLC", "deny", false],
          [moderator, null, "asn", "64500", "deny", false],
          [admin, null, "asn", "64500", "flag", false],
          [admin, null, "registrar", "Shady Names, LLC", null, true],
        ]),
      );
    });
  },
);

test(
  "a denied network refuses submitting and making live; a flag refuses nothing",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await arcadeSettings(tx, { network_lookups: true });
      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      await tx.query(NETWORK_DENYLIST, ["asn", "64500", "deny", true, "abuse"]);

      const { domain, url } = freshDomain();
      const { owner, app } = await arcadeApp(tx);
      await approvedListing(tx, owner, app);
      const release = await draftRelease(tx, owner, app, { entry_url: url });
      const SUBMIT = "select * from public.submit_arcade_release($1, $2, $3)";

      // A check that found no facts says nothing to refuse...
      const blind = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        networkResult({ domain, facts: false }),
      );
      await asSuperuser(tx);
      const [{ verdict }] = await tx.query<{ verdict: string | null }>(
        "select private.arcade_network_verdict(c, false) as verdict from public.arcade_url_checks c where c.id = $1",
        [blind.id],
      );
      assert.equal(verdict, null);
      // ...but this one saw the denied network.
      const seen = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        networkResult({ domain }),
      );
      assert.equal(
        await refusalHint(tx, SUBMIT, [app, release, seen.id]),
        "22023 url_denied network entry_url",
      );
      // A registrar denied by name, in any case, refuses as well.
      await act(tx, "authenticated", moderator);
      await tx.query(NETWORK_DENYLIST, [
        "registrar",
        "example registrar, inc.",
        "deny",
        true,
        null,
      ]);
      const byRegistrar = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        networkResult({ domain, asn: 64999 }),
      );
      assert.equal(
        await refusalHint(tx, SUBMIT, [app, release, byRegistrar.id]),
        "22023 url_denied network entry_url",
      );
      // Nothing was spent or changed by the refusals.
      await asSuperuser(tx);
      const [{ status }] = await tx.query<{ status: string }>(
        "select status from public.arcade_releases where id = $1",
        [release],
      );
      assert.equal(status, "draft");

      // Flags only: the same check goes through.
      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      await act(tx, "authenticated", admin, PASSKEY);
      await tx.query(NETWORK_DENYLIST, ["asn", "64500", "flag", true, null]);
      await tx.query(NETWORK_DENYLIST, [
        "registrar",
        "Example Registrar, Inc.",
        null,
        false,
        null,
      ]);
      await act(tx, "authenticated", owner);
      assert.equal(await refusal(tx, SUBMIT, [app, release, seen.id]), null);

      // Making live reads the make-live check the same way.
      await approve(tx, release);
      await act(tx, "authenticated", moderator);
      await tx.query(NETWORK_DENYLIST, ["asn", "64500", "deny", true, null]);
      const live = await check(
        tx,
        owner,
        app,
        release,
        "make_live",
        networkResult({ domain }),
      );
      const LIVE = "select * from public.set_arcade_live_release($1, $2, $3)";
      assert.equal(
        await refusalHint(tx, LIVE, [app, release, live.id]),
        "22023 url_denied network entry_url",
      );
      await act(tx, "authenticated", admin, PASSKEY);
      await tx.query(NETWORK_DENYLIST, ["asn", "64500", null, false, null]);
      await act(tx, "authenticated", owner);
      assert.equal(await refusal(tx, LIVE, [app, release, live.id]), null);
    });
  },
);

test(
  "approving reads the approval check: a denial refuses it, a flag does not",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await arcadeSettings(tx, { network_lookups: true });
      const { domain, url } = freshDomain();
      const { owner, app } = await arcadeApp(tx);
      await act(tx, "authenticated", owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [app, JSON.stringify(listingFields())],
      );
      const release = await draftRelease(tx, owner, app, { entry_url: url });
      const submitCheck = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        networkResult({ domain }),
      );
      await tx.query("select * from public.submit_arcade_release($1, $2, $3)", [
        app,
        release,
        submitCheck.id,
      ]);

      const reviewer = await staffMember(tx);
      await act(tx, "authenticated", reviewer);
      await tx.query(NETWORK_DENYLIST, ["asn", "64500", "deny", true, null]);
      await claim(tx, reviewer, "release", release);
      await personaPlay(tx, reviewer, release, 180);
      const approval = await staffCheck(
        tx,
        reviewer,
        app,
        release,
        "approval",
        networkResult({ domain }),
      );
      const decision = [
        release,
        "approved",
        [],
        null,
        null,
        JSON.stringify(CHECKLIST),
        approval,
      ];
      assert.equal(
        await refusalHint(tx, DECIDE_RELEASE, decision),
        "22023 url_denied network entry_url",
      );

      const admin = await staffMember(tx, { role: "ADMIN", reviewer: false });
      await act(tx, "authenticated", admin, PASSKEY);
      await tx.query(NETWORK_DENYLIST, ["asn", "64500", "flag", true, null]);

      // The flag is the reviewer's to weigh: the item and the queue say it.
      await act(tx, "authenticated", reviewer, PASSKEY);
      const [{ item }] = await tx.query<{ item: ArcadeReviewItem }>(
        "select public.arcade_review_item('release', $1) as item",
        [release],
      );
      assert.deepEqual(item.network?.flags, [
        { kind: "asn", value: "64500", action: "flag", reason: null },
      ]);
      const [{ page }] = await tx.query<{ page: { data: ArcadeQueueItem[] } }>(
        "select public.arcade_review_queue('mine', null, 100) as page",
      );
      const queued = page.data.find((one) => one.id === release);
      assert.deepEqual(queued?.network, { flagged: true });

      assert.equal(await refusal(tx, DECIDE_RELEASE, decision), null);
    });
  },
);

test(
  "a young domain refuses only a developer who is not invited, and only when its age is known",
  skip,
  async () => {
    await withRollback(async (tx) => {
      // Open publishing on: with it off, an account that is not invited
      // submits nothing at all (`not_allowlisted`, the publisher gate).
      await arcadeSettings(tx, {
        open_publishing: true,
        network_lookups: true,
        min_domain_age_days: 30,
      });
      const SUBMIT = "select * from public.submit_arcade_release($1, $2, $3)";
      /** A draft of a game of an account invited or not, on a domain of its own. */
      const draftOf = async (invited: boolean) => {
        const { owner, app } = await arcadeApp(tx);
        if (!invited) {
          await asSuperuser(tx);
          await tx.query(
            "delete from private.arcade_publishers where profile_id = $1",
            [owner],
          );
        }
        const { domain, url } = freshDomain();
        const release = await draftRelease(tx, owner, app, { entry_url: url });
        return { owner, app, release, domain };
      };
      const submitWith = async (
        game: Awaited<ReturnType<typeof draftOf>>,
        options: NetworkOptions,
      ) => {
        const done = await check(
          tx,
          game.owner,
          game.app,
          game.release,
          "submit",
          networkResult({ domain: game.domain, ...options }),
        );
        return refusal(tx, SUBMIT, [game.app, game.release, done.id]);
      };

      const outsider = await draftOf(false);
      assert.equal(
        await submitWith(outsider, { registeredDaysAgo: 10 }),
        "55006 domain_too_new",
      );
      // An unknown registration date says nothing.
      assert.equal(
        await submitWith(outsider, { registeredDaysAgo: null }),
        null,
      );
      // Old enough.
      assert.equal(
        await submitWith(await draftOf(false), { registeredDaysAgo: 31 }),
        null,
      );
      // Invited: no minimum.
      assert.equal(
        await submitWith(await draftOf(true), { registeredDaysAgo: 1 }),
        null,
      );
      // With lookups off nothing is known, so nothing is refused.
      await arcadeSettings(tx, { network_lookups: false });
      assert.equal(
        await submitWith(await draftOf(false), { registeredDaysAgo: 1 }),
        null,
      );
      // And with no minimum, a young domain is a fact for staff only.
      await arcadeSettings(tx, {
        network_lookups: true,
        min_domain_age_days: 0,
      });
      assert.equal(
        await submitWith(await draftOf(false), { registeredDaysAgo: 1 }),
        null,
      );
    });
  },
);

test(
  "the review item's network and publisher cards, and the queue's",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await arcadeSettings(tx, { network_lookups: true });
      const { domain, host, url } = freshDomain();
      const { owner, app } = await arcadeApp(tx);
      await act(tx, "authenticated", owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [app, JSON.stringify(listingFields())],
      );
      const release = await draftRelease(tx, owner, app, { entry_url: url });
      const done = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        networkResult({ domain }),
      );
      await tx.query("select * from public.submit_arcade_release($1, $2, $3)", [
        app,
        release,
        done.id,
      ]);
      // Another account holds an origin under the same domain.
      const neighbour = await person(tx);
      await asSuperuser(tx);
      await tx.query(
        "insert into private.arcade_origins (origin, app_id, profile_id) values ($1, gen_random_uuid(), $2)",
        [`https://other.${domain}`, neighbour],
      );

      const moderator = await staffMember(tx, { reviewer: false });
      const read = async () => {
        await act(tx, "authenticated", moderator);
        const [{ item }] = await tx.query<{ item: ArcadeReviewItem }>(
          "select public.arcade_review_item('release', $1) as item",
          [release],
        );
        return item;
      };
      const item = await read();
      assert.ok(item.network);
      const { domain_age_days, registered_at, ...rest } = item.network;
      assert.ok(registered_at);
      assert.ok(
        domain_age_days === 399 || domain_age_days === 400,
        `${domain_age_days}`,
      );
      assert.deepEqual(rest, {
        registrable_domain: domain,
        host_unicode: null,
        registrar: "Example Registrar, Inc.",
        asns: [{ asn: 64500, holder: "EXAMPLE-NET" }],
        flags: [],
        same_domain_accounts: 1,
        same_domain_banned: 0,
      });
      assert.deepEqual(item.publisher, {
        invited: true,
        open_publishing: false,
        account_age_days: 60,
      });
      assert.equal(host, `play.${domain}`);

      // The queue row says who publishes and whether the host needs a look
      // at its network card; it is read as the queue reads it, since the
      // shared test database may hold more pending items than one page.
      await asSuperuser(tx);
      const QUEUE_ROW =
        "select private.arcade_queue_item($1, $2, $3, now(), null, null, $4) as row";
      const [{ row: before }] = await tx.query<{ row: ArcadeQueueItem }>(
        QUEUE_ROW,
        ["release", release, app, moderator],
      );
      assert.deepEqual(before.network, { flagged: false });

      // A banned neighbour is counted as such, and marks the queue row.
      await act(tx, "authenticated", moderator);
      await tx.query("select public.moderate_profile($1, 'BAN', 'spam', 3)", [
        neighbour,
      ]);
      const after = await read();
      assert.equal(after.network?.same_domain_accounts, 1);
      assert.equal(after.network?.same_domain_banned, 1);
      await asSuperuser(tx);
      const [{ row }] = await tx.query<{ row: ArcadeQueueItem }>(QUEUE_ROW, [
        "release",
        release,
        app,
        moderator,
      ]);
      assert.deepEqual(row.publisher, { invited: true });
      assert.deepEqual(row.network, { flagged: true });
      await tx.query(
        "delete from private.arcade_publishers where profile_id = $1",
        [owner],
      );
      const [{ row: uninvited }] = await tx.query<{ row: ArcadeQueueItem }>(
        QUEUE_ROW,
        ["release", release, app, moderator],
      );
      assert.deepEqual(uninvited.publisher, { invited: false });
      await tx.query(
        "insert into private.arcade_publishers (profile_id) values ($1)",
        [owner],
      );

      // A listing has no host to judge.
      await asSuperuser(tx);
      const [listing] = await tx.query<{ id: string }>(
        "select id from public.arcade_listings where app_id = $1",
        [app],
      );
      await act(tx, "authenticated", owner);
      await tx.query("select * from public.submit_arcade_listing($1)", [app]);
      await act(tx, "authenticated", moderator);
      const [{ listingItem }] = await tx.query<{
        listingItem: ArcadeReviewItem;
      }>("select public.arcade_review_item('listing', $1) as \"listingItem\"", [
        listing.id,
      ]);
      assert.equal(listingItem.network, null);
      assert.deepEqual(listingItem.publisher?.invited, true);

      // An internationalized host is decoded beside the ASCII one.
      await arcadeSettings(tx, { allow_idn: true });
      const idn = "https://xn--pxel-xxa.example.com/";
      const second = await draftRelease(tx, owner, app, { entry_url: idn });
      await act(tx, "authenticated", moderator);
      const [{ idnItem }] = await tx.query<{ idnItem: ArcadeReviewItem }>(
        "select public.arcade_review_item('release', $1) as \"idnItem\"",
        [second],
      );
      await asSuperuser(tx);
      const [{ decoded }] = await tx.query<{ decoded: string }>(
        "select private.arcade_idn_unicode('xn--pxel-xxa.example.com') as decoded",
      );
      assert.ok(decoded && decoded !== "xn--pxel-xxa.example.com");
      assert.equal(idnItem.network?.host_unicode, decoded);
      assert.equal(idnItem.network?.registrable_domain, null);
      assert.equal(idnItem.network?.registrar, null);
      assert.deepEqual(idnItem.network?.asns, []);
    });
  },
);

test(
  "a ban denies a domain nobody else holds, and withholds one another account holds, sending its live games to a re-review",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const alone = freshDomain();
      const shared = freshDomain();
      // The developer to be banned: one game on a domain of its own, one on
      // a domain another account uses too.
      const first = await liveOn(
        tx,
        alone.url,
        networkResult({ domain: alone.domain, facts: false }),
      );
      const developer = first.owner;
      // The same developer's second game, submitted for review.
      const secondApp = await developerApp(tx, developer, "Second game");
      await act(tx, "authenticated", developer);
      await tx.query("select * from public.enable_arcade_app($1, $2, $3, $4)", [
        secondApp,
        freshSlug(),
        TERMS,
        SHA,
      ]);
      await approvedListing(tx, developer, secondApp);
      const sharedRelease = await draftRelease(tx, developer, secondApp, {
        entry_url: shared.url,
      });
      const sharedCheck = await check(
        tx,
        developer,
        secondApp,
        sharedRelease,
        "submit",
        networkResult({ domain: shared.domain, facts: false }),
      );
      await tx.query("select * from public.submit_arcade_release($1, $2, $3)", [
        secondApp,
        sharedRelease,
        sharedCheck.id,
      ]);
      // Somebody else's live game under the shared domain.
      const neighbour = await liveOn(
        tx,
        `https://other.${shared.domain}/`,
        networkResult({ domain: shared.domain, facts: false }),
      );

      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      await tx.query(
        "select public.moderate_profile($1, 'BAN', 'golpe com o jogo', 7)",
        [developer],
      );
      await asSuperuser(tx);
      const denied = await tx.query<{ pattern: string; added_by: string }>(
        "select pattern, added_by from private.arcade_host_denylist where pattern like any($1::text[]) order by pattern",
        [[`%${alone.domain}`, `%${shared.domain}`]],
      );
      assert.deepEqual(
        denied.map((row) => row.pattern),
        [`*.${alone.domain}`, alone.host, shared.host].sort(),
      );
      assert.ok(denied.every((row) => row.added_by === moderator));

      const [{ metadata }] = await tx.query<{
        metadata: Record<string, unknown>;
      }>(
        "select metadata from public.arcade_app_events where app_id = $1 and kind = 'banned'",
        [first.app],
      );
      assert.deepEqual(metadata.hosts, [alone.host, shared.host].sort());
      assert.deepEqual(metadata.domains_denied, [alone.domain]);
      assert.deepEqual(metadata.domains_withheld, [shared.domain]);

      // The neighbour's game is not denied, and waits for a re-review that
      // nobody tells its developer about.
      const [state] = await tx.query<{
        status: string;
        rereview_requested_at: string | null;
      }>(
        "select status, rereview_requested_at from public.arcade_apps where id = $1",
        [neighbour.app],
      );
      assert.equal(state.status, "listed");
      assert.ok(state.rereview_requested_at);
      const scheduled = await tx.query<{
        actor_id: string | null;
        release_id: string;
        metadata: Record<string, unknown>;
      }>(
        "select actor_id, release_id, metadata from public.arcade_app_events where app_id = $1 and kind = 'rereview_scheduled'",
        [neighbour.app],
      );
      assert.deepEqual(scheduled, [
        {
          actor_id: null,
          release_id: neighbour.release,
          metadata: {
            source: "domain_withheld",
            domain: shared.domain,
            banned_profile_id: developer,
          },
        },
      ]);
      const [{ notified }] = await tx.query<{ notified: number }>(
        "select count(*)::int as notified from public.notifications where recipient_id = $1 and target_id = $2",
        [neighbour.owner, neighbour.app],
      );
      assert.equal(notified, 0);
      await act(tx, "authenticated", neighbour.owner);
      const [{ view }] = await tx.query<{
        view: { events: { kind: string }[] };
      }>("select public.arcade_owner_view($1) as view", [neighbour.app]);
      assert.equal(
        view.events.some((event) => event.kind === "rereview_scheduled"),
        false,
      );
      const launcher = await person(tx);
      await act(tx, "authenticated", launcher);
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR')",
          [neighbour.slug],
        ),
        null,
      );

      // Staff find it in the re-review queue, with why.
      await act(tx, "authenticated", moderator);
      const [{ page }] = await tx.query<{ page: { data: ArcadeQueueItem[] } }>(
        "select public.arcade_review_queue('rereview', null, 100) as page",
      );
      const queued = page.data.find((one) => one.app_id === neighbour.app);
      assert.equal(queued?.rereview_source, "domain_withheld");
      const [{ item }] = await tx.query<{ item: ArcadeReviewItem }>(
        "select public.arcade_review_item('rereview', $1) as item",
        [neighbour.app],
      );
      assert.equal(item.rereview?.source, "domain_withheld");
      assert.equal(
        (await timeline(tx, neighbour.app)).filter(
          (event) => event.kind === "rereview_scheduled",
        ).length,
        1,
      );
    });
  },
);

test(
  "a banned account does not keep a domain off the denylist, and a domain unknown keeps the exact hosts",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const shared = freshDomain();
      const developer = await liveOn(
        tx,
        shared.url,
        networkResult({ domain: shared.domain, facts: false }),
      );
      const earlier = await liveOn(
        tx,
        `https://other.${shared.domain}/`,
        networkResult({ domain: shared.domain, facts: false }),
      );
      // A game whose checks never said its domain.
      const unknown = freshDomain();
      const blind = await liveOn(
        tx,
        unknown.url,
        networkResult({ domain: null, facts: false }),
      );

      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      await tx.query("select public.moderate_profile($1, 'BAN', 'alt', 7)", [
        earlier.owner,
      ]);
      await tx.query("select public.moderate_profile($1, 'BAN', 'main', 7)", [
        developer.owner,
      ]);
      await tx.query("select public.moderate_profile($1, 'BAN', 'other', 7)", [
        blind.owner,
      ]);
      await asSuperuser(tx);
      const patterns = (
        await tx.query<{ pattern: string }>(
          "select pattern from private.arcade_host_denylist where pattern like any($1::text[]) order by pattern",
          [[`%${shared.domain}`, `%${unknown.domain}`]],
        )
      ).map((row) => row.pattern);
      // The first ban withheld the domain (the main account held it), the
      // second denied it whole (the only other holder was banned by then).
      assert.deepEqual(
        patterns,
        [
          `*.${shared.domain}`,
          shared.host,
          `other.${shared.domain}`,
          unknown.host,
        ].sort(),
      );
      const [{ metadata }] = await tx.query<{
        metadata: Record<string, unknown>;
      }>(
        "select metadata from public.arcade_app_events where app_id = $1 and kind = 'banned'",
        [blind.app],
      );
      assert.deepEqual(metadata.domains_denied, []);
      assert.deepEqual(metadata.domains_withheld, []);
      // The first ban sent the main account's game to a re-review; the
      // second, which withheld nothing, sent none of the banned alt's.
      const [{ waiting }] = await tx.query<{ waiting: string | null }>(
        "select rereview_requested_at as waiting from public.arcade_apps where id = $1",
        [developer.app],
      );
      assert.ok(waiting, "the main account's game waits since the first ban");
      const [{ events }] = await tx.query<{ events: number }>(
        "select count(*)::int as events from public.arcade_app_events where app_id = $1 and kind = 'rereview_scheduled'",
        [earlier.app],
      );
      assert.equal(events, 0);
    });
  },
);

test(
  "what a removed game left behind does not withhold a domain from a ban, and the queue marks what comes in under a domain a ban withheld",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const SUBMIT = "select * from public.submit_arcade_release($1, $2, $3)";
      const QUEUE_ROW =
        "select private.arcade_queue_item('release', $1, $2, now(), null, null, $3) as row";
      /**
       * A second account's game whose submitted release claimed a host
       * under `domain`, as a person expecting a ban would prepare one.
       */
      const sock = async (domain: string) => {
        const { owner, app } = await arcadeApp(tx);
        const release = await draftRelease(tx, owner, app, {
          entry_url: `https://sock.${domain}/`,
        });
        const done = await check(
          tx,
          owner,
          app,
          release,
          "submit",
          networkResult({ domain, facts: false }),
        );
        assert.equal(done.answer.passed, true);
        await tx.query(SUBMIT, [app, release, done.id]);
        return { owner, app };
      };

      // One domain whose second account removed its game, one whose second
      // account keeps it, each with a banned developer's live game.
      const removedDomain = freshDomain();
      const keptDomain = freshDomain();
      const first = await liveOn(
        tx,
        removedDomain.url,
        networkResult({ domain: removedDomain.domain, facts: false }),
      );
      const second = await liveOn(
        tx,
        keptDomain.url,
        networkResult({ domain: keptDomain.domain, facts: false }),
      );
      const gone = await sock(removedDomain.domain);
      await act(tx, "authenticated", gone.owner);
      await tx.query("select * from public.remove_arcade_app($1)", [gone.app]);
      const kept = await sock(keptDomain.domain);

      const moderator = await staffMember(tx, { reviewer: false });
      await act(tx, "authenticated", moderator);
      await tx.query("select public.moderate_profile($1, 'BAN', 'golpe', 7)", [
        first.owner,
      ]);
      await tx.query("select public.moderate_profile($1, 'BAN', 'golpe', 7)", [
        second.owner,
      ]);
      await asSuperuser(tx);
      const banned = async (app: string) => {
        const [{ metadata }] = await tx.query<{
          metadata: Record<string, unknown>;
        }>(
          "select metadata from public.arcade_app_events where app_id = $1 and kind = 'banned'",
          [app],
        );
        return metadata;
      };
      // The removed game's claim and submission no longer hold the ban back.
      const firstLine = await banned(first.app);
      assert.deepEqual(firstLine.domains_denied, [removedDomain.domain]);
      assert.deepEqual(firstLine.domains_withheld, []);
      // A game its account keeps still does.
      const secondLine = await banned(second.app);
      assert.deepEqual(secondLine.domains_denied, []);
      assert.deepEqual(secondLine.domains_withheld, [keptDomain.domain]);
      const patterns = (
        await tx.query<{ pattern: string }>(
          "select pattern from private.arcade_host_denylist where pattern like any($1::text[]) order by pattern",
          [[`%${removedDomain.domain}`, `%${keptDomain.domain}`]],
        )
      ).map((row) => row.pattern);
      assert.deepEqual(
        patterns,
        [
          `*.${removedDomain.domain}`,
          removedDomain.host,
          keptDomain.host,
        ].sort(),
      );

      // A newcomer under the denied domain is refused at once; under the
      // withheld one it goes through, and its queue row is marked for the
      // network card, which counts the banned developer.
      const newcomer = await arcadeApp(tx);
      await act(tx, "authenticated", newcomer.owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [newcomer.app, JSON.stringify(listingFields())],
      );
      assert.equal(
        await refusal(
          tx,
          "select id from public.save_arcade_release($1, null, $2::jsonb)",
          [
            newcomer.app,
            JSON.stringify(
              releaseFields({
                entry_url: `https://new.${removedDomain.domain}/`,
              }),
            ),
          ],
        ),
        "22023 url_denied",
      );
      const submitUnder = async (domain: string, host = `new.${domain}`) => {
        const release = await draftRelease(tx, newcomer.owner, newcomer.app, {
          entry_url: `https://${host}/`,
        });
        const done = await check(
          tx,
          newcomer.owner,
          newcomer.app,
          release,
          "submit",
          networkResult({ domain, facts: false }),
        );
        return {
          release,
          refused: await refusal(tx, SUBMIT, [newcomer.app, release, done.id]),
        };
      };
      const underWithheld = await submitUnder(keptDomain.domain);
      assert.equal(underWithheld.refused, null);
      await asSuperuser(tx);
      const [{ row }] = await tx.query<{ row: ArcadeQueueItem }>(QUEUE_ROW, [
        underWithheld.release,
        newcomer.app,
        moderator,
      ]);
      assert.deepEqual(row.network, { flagged: true });
      await act(tx, "authenticated", moderator);
      const [{ item }] = await tx.query<{ item: ArcadeReviewItem }>(
        "select public.arcade_review_item('release', $1) as item",
        [underWithheld.release],
      );
      assert.equal(item.network?.registrable_domain, keptDomain.domain);
      // The banned developer and the second account.
      assert.equal(item.network?.same_domain_accounts, 2);
      assert.equal(item.network?.same_domain_banned, 1);

      // The second account's own submission is marked too; a release under
      // a domain no banned account touched is not.
      await asSuperuser(tx);
      const [{ pending }] = await tx.query<{ pending: string }>(
        "select id as pending from public.arcade_releases where app_id = $1 and status = 'submitted'",
        [kept.app],
      );
      const [{ row: sockRow }] = await tx.query<{ row: ArcadeQueueItem }>(
        QUEUE_ROW,
        [pending, kept.app, moderator],
      );
      assert.deepEqual(sockRow.network, { flagged: true });
      const elsewhere = freshDomain();
      const unrelated = await submitUnder(elsewhere.domain, elsewhere.host);
      assert.equal(unrelated.refused, null);
      await asSuperuser(tx);
      const [{ row: plain }] = await tx.query<{ row: ArcadeQueueItem }>(
        QUEUE_ROW,
        [unrelated.release, newcomer.app, moderator],
      );
      assert.deepEqual(plain.network, { flagged: false });

      // The mark lasts while the ban does.
      await act(tx, "authenticated", moderator);
      await tx.query(
        "select public.moderate_profile($1, 'UNBAN', 'appeal', null)",
        [second.owner],
      );
      await asSuperuser(tx);
      const [{ row: lifted }] = await tx.query<{ row: ArcadeQueueItem }>(
        QUEUE_ROW,
        [underWithheld.release, newcomer.app, moderator],
      );
      assert.deepEqual(lifted.network, { flagged: false });
    });
  },
);

test(
  "the prune drops cached facts nobody refers to 180 days after they were looked up",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const referenced = freshDomain();
      const forgotten = freshDomain();
      const recent = freshDomain();
      const game = await liveOn(
        tx,
        referenced.url,
        networkResult({ domain: referenced.domain, facts: false }),
      );
      assert.ok(game.app);
      const spare = `192.0.2.${10 + Math.floor(Math.random() * 200)}`;
      await asSuperuser(tx);
      await tx.query(
        `insert into private.arcade_domain_facts (registrable_domain, fetched_at) values
           ($1, now() - interval '181 days'),
           ($2, now() - interval '181 days'),
           ($3, now() - interval '179 days')`,
        [referenced.domain, forgotten.domain, recent.domain],
      );
      await tx.query(
        `insert into private.arcade_address_facts (address, asn, fetched_at) values
           ($1::inet, 64500, now() - interval '181 days'),
           ($2::inet, 64501, now() - interval '181 days')
         on conflict (address) do update set fetched_at = excluded.fetched_at`,
        [RESOLVED, spare],
      );
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      const domains = (
        await tx.query<{ registrable_domain: string }>(
          "select registrable_domain from private.arcade_domain_facts where registrable_domain = any($1::text[]) order by 1",
          [[referenced.domain, forgotten.domain, recent.domain]],
        )
      ).map((row) => row.registrable_domain);
      assert.deepEqual(domains, [referenced.domain, recent.domain].sort());
      const addresses = (
        await tx.query<{ address: string }>(
          "select host(address) as address from private.arcade_address_facts where address = any($1::inet[])",
          [[RESOLVED, spare]],
        )
      ).map((row) => row.address);
      // The live game's newest check resolved the first.
      assert.deepEqual(addresses, [RESOLVED]);
      // The origin's registrable domain is never pruned.
      const [{ kept }] = await tx.query<{ kept: number }>(
        "select count(*)::int as kept from private.arcade_origin_domains where registrable_domain = $1",
        [referenced.domain],
      );
      assert.equal(kept, 1);
    });
  },
);

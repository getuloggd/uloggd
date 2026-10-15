import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "../../../src/features/legal/legal-versions";
import { identityTransactionSql } from "../../../src/server/db/transaction-context";
import { loadTestEnvironment } from "../../../scripts/testing/load-test-environment";
import {
  createAccount,
  destroyAccount,
  makeStaff,
  type TestAccount,
} from "./account";

// Fixtures write rows. The config already checked, but a spec can be run in
// ways that skip it, so the fixture refuses production on its own as well.
loadTestEnvironment();

/**
 * Helpers for the Arcade browser specs (arcade.md 12): the outside origins of
 * `scripts/testing/arcade-fixture-server.ts`, which Playwright's config
 * starts, and the rows a game needs before anyone can play it.
 *
 * One app per origin (arcade.md 3.2), so each origin has one app, made once
 * and reused by every spec and every run: the developer origin's for the
 * ordinary specs, the attacker origin's for the specs that change an app's
 * state (a kill), so they never close a game another spec is playing. Specs
 * play in the owner's test mode, which plays any release whose last check
 * passed: each spec makes its own release, on its own scenario path, and so
 * never shares a behaviour with a spec running beside it. The third origin,
 * the developer's own machine, is held by no app: the development URL spec
 * makes an app of its own (`createOverrideApp`) and points it there.
 *
 * The rows are made through the product's own routes and definer functions
 * (arcade-contract.md), signed in as the owner, so a check really fetches the
 * fixture. Only what no route can do is written directly: the account's age
 * and its second factor, the staff grant that puts it on the allowlist, the
 * Arcade worker's claim of data events, which no E2E server runs, and the
 * page of listed games the directory needs before it offers Mais jogos.
 */

export const SITE = "http://localhost:3100";
export const FIXTURE_ORIGIN = "http://arcade-fixture.localhost:3201";
export const ATTACKER_ORIGIN = "http://arcade-evil.localhost:3202";
/**
 * The developer's own machine, for the development URL (arcade.md 7). It
 * serves the same game with no proof file and is not an E2E origin, so no
 * release can name it and no app ever holds it: only a development URL
 * opens it.
 */
export const LOCAL_ORIGIN = "http://arcade-dev.localhost:3203";
/** The origins an app can hold, one app each (`fixtureApp`). */
export type FixtureRole = "developer" | "attacker";
/** Every origin the fixture serves. */
export type FixtureOrigin = FixtureRole | "local";
const ORIGIN: Record<FixtureOrigin, string> = {
  developer: FIXTURE_ORIGIN,
  attacker: ATTACKER_ORIGIN,
  local: LOCAL_ORIGIN,
};
/** Node talks to the fixture by address; the browser by name. */
const CONTROL: Record<FixtureOrigin, string> = {
  developer: "http://127.0.0.1:3201",
  attacker: "http://127.0.0.1:3202",
  local: "http://127.0.0.1:3203",
};
/** The developer terms version this build shows, the one enabling accepts. */
const TERMS_VERSION = ARCADE_DEVELOPER_TERMS_VERSION;

/**
 * The fixture apps' store page, the same for every spec, so whichever runs
 * first leaves the draft the others expect. Its words avoid the reserved
 * ones ("uloggd").
 */
export const FIXTURE_LISTING = {
  name: "Arcade fixture",
  tagline: "Um jogo de teste do Arcade",
  description: {
    default_locale: "pt-BR",
    "pt-BR": "Um jogo feito para os testes do Arcade.\nDuas linhas.",
  },
  tags: ["casual"],
  age_rating: "L",
  orientation: "any",
  platforms: ["desktop", "mobile"],
  privacy_url: "https://arcade-fixture.dev/privacy",
  terms_url: null,
  support_url: "https://arcade-fixture.dev/support",
  controller_name: "Estúdio Fixture",
  controller_country: "BR",
  privacy_contact: "privacidade@arcade-fixture.dev",
};

/**
 * Chromium resolves `*.localhost` to loopback on its own; this pins it, so a
 * resolver that answers ::1 first cannot send the frame somewhere else.
 */
export const ARCADE_BROWSER_ARGS = [
  "--host-resolver-rules=MAP arcade-fixture.localhost 127.0.0.1, MAP arcade-evil.localhost 127.0.0.1, MAP arcade-dev.localhost 127.0.0.1",
];

export type Behaviour =
  | "normal"
  | "slow-handshake"
  | "no-handshake"
  | "redirect-evil"
  | "self-navigate"
  | "reload"
  | "flood"
  | "flood-commands"
  | "wrong-frame-id"
  | "frame-uloggd";

export type FixtureEvent = {
  seq: number;
  at: number;
  origin: FixtureOrigin;
  scenario: string | null;
  kind: string;
  data: Record<string, unknown> | null;
};

// ---------------------------------------------------------------------------
// The fixture server.

async function control(role: FixtureOrigin, body: Record<string, unknown>) {
  const response = await fetch(`${CONTROL[role]}/__control`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch((error: Error) => {
    // Playwright reuses a fixture server that answers on 3201, and one
    // started before the local origin existed answers there but not here.
    throw new Error(
      `The Arcade fixture does not answer at ${CONTROL[role]} (${error.message}): stop any fixture server started before this change and run again`,
    );
  });
  if (!response.ok)
    throw new Error(
      `The Arcade fixture refused ${JSON.stringify(body)}: ${await response.text()}`,
    );
  return response.json();
}

/** Lists an origin's apps in its proof file; the first is the game's app id. */
export function setProofApps(role: FixtureRole, apps: string[]) {
  return control(role, { apps });
}

/**
 * Names the app the local origin's game says it is, and whose identity
 * tokens its backend verifies. The local origin serves no proof file, so
 * this claims nothing; it is one app at a time, which the development URL
 * spec, run alone, is.
 */
export function setLocalApp(appId: string) {
  return control("local", { apps: [appId] });
}

/** Gives a scenario its behaviour, now or later (a game that changes after review). */
export function setBehaviour(
  scenario: string,
  behaviour: Behaviour,
  role: FixtureOrigin = "developer",
) {
  return control(role, { scenario, behaviour });
}

/** A fresh scenario: its own path on the origin, with its own behaviour. */
export async function newScenario(
  behaviour: Behaviour,
  role: FixtureOrigin = "developer",
) {
  const id = `s${randomBytes(6).toString("hex")}`;
  await setBehaviour(id, behaviour, role);
  return { id, role, entryUrl: `${ORIGIN[role]}/s/${id}/` };
}

/** What the fixture saw, from either origin, oldest first. */
export async function fixtureEvents(
  filter: { scenario?: string; kind?: string } = {},
): Promise<FixtureEvent[]> {
  const query = new URLSearchParams(filter as Record<string, string>);
  const response = await fetch(`${CONTROL.developer}/__events?${query}`);
  return ((await response.json()) as { events: FixtureEvent[] }).events;
}

/**
 * Waits for an event the predicate accepts, and returns it. A wait for a
 * data event delivers the due ones on each poll, since nothing else would.
 */
export async function waitForFixtureEvent(
  filter: { scenario?: string; kind?: string },
  accept: (event: FixtureEvent) => boolean = () => true,
  timeout = 30_000,
) {
  let found: FixtureEvent | undefined;
  await expect
    .poll(
      async () => {
        const held =
          filter.kind === "data_event" ? await deliverDataEvents() : null;
        found = (await fixtureEvents(filter)).find(accept);
        // The SDK's own handshake timeout, recorded by the game: it says
        // whether the game gave up or the host never answered.
        const gaveUp =
          !found && filter.kind === "ready"
            ? (await fixtureEvents({ ...filter, kind: "ready-failed" })).find(
                accept,
              )
            : undefined;
        // A timeout prints the last answer: what held a delivery back, or
        // why the game gave up, if anything did.
        if (found) return "seen";
        return (
          held ??
          (gaveUp ? `ready-failed ${JSON.stringify(gaveUp)}` : "not seen")
        );
      },
      { timeout, message: `no fixture event ${JSON.stringify(filter)}` },
    )
    .toBe("seen");
  return found!;
}

/** Every visit the attacker's origin received for a scenario. */
export async function attackerVisits(scenario: string) {
  return (await fixtureEvents({ scenario, kind: "attacker-visit" })).filter(
    (event) => event.origin === "attacker",
  );
}

/**
 * Claimed events whose delivery the site did not settle, by id, with their
 * lease. The route leaves the lease in place when it answers 503, and the
 * claim hands the event out again only once the lease lapses (two minutes,
 * longer than a spec waits), so the next tick posts these again itself.
 */
const unsettled = new Map<string, string>();

/**
 * One tick of the Arcade worker's data events
 * (`src/server/runtime/arcade-worker.js`): claim the due ones as the backend
 * role, and hand each to the site's `/api/arcade/deliver-event`, which signs
 * it and posts it to the game's server. Only the production launcher starts
 * the worker; `npm run e2e:serve` and Playwright's own server do not, so a
 * spec that waits for a data event does this part itself. The dispatch
 * secret is the run's, which the config shares with the server.
 *
 * Answers null, or what held a delivery back for the next tick to try again.
 */
export async function deliverDataEvents() {
  const secret = process.env.ARCADE_DISPATCH_SECRET;
  if (!secret)
    throw new Error(
      "No ARCADE_DISPATCH_SECRET: run the spec through the Playwright config",
    );
  const claimed = await withDatabase(async (client) => {
    await client.query("set role uloggd_backend");
    return (
      await client.query<{ event_id: string; lease_token: string }>(
        "select event_id, lease_token from private.claim_arcade_data_events(10)",
      )
    ).rows;
  });
  for (const { event_id, lease_token } of claimed)
    unsettled.set(event_id, lease_token);
  const statuses = await Promise.all(
    [...unsettled].map(async ([id, token]) => {
      const response = await fetch(`${SITE}/api/arcade/deliver-event`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-arcade-secret": secret,
        },
        body: JSON.stringify({ id, token }),
      });
      await response.body?.cancel();
      // 204 delivered, 202 the database schedules the retry, 409 the lease
      // went elsewhere: the event is no longer this tick's.
      if ([202, 204, 409].includes(response.status)) unsettled.delete(id);
      return response.status;
    }),
  );
  // A server with another run's secret never delivers, however long the
  // spec waits.
  if (statuses.includes(401))
    throw new Error(
      "The site refused a data event delivery with 401: is the server on 3100 from this run, or from npm run e2e:serve?",
    );
  // Anything else, a 503 above all, is retried on the next tick: the route
  // answers 503 for a failed database call as well as for a server with no
  // signing key or no dispatch secret, and a blip must not fail the spec.
  const held = statuses.find((status) => ![202, 204, 409].includes(status));
  return held === undefined
    ? null
    : `the site answered ${held} to a data event delivery (503: no signing key, no dispatch secret or a failed database call)`;
}

// ---------------------------------------------------------------------------
// The database.

async function withDatabase<T>(run: (client: Client) => Promise<T>) {
  const client = new Client({
    connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  });
  await client.connect();
  await client.query("set time zone 'UTC'");
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

/** One transaction as a signed-in account, the way a route runs it. */
async function asIdentity<T>(
  account: TestAccount,
  run: (client: Client) => Promise<T>,
  assurance: { mfa?: boolean; passkey?: boolean } = {},
) {
  if (!account.email.endsWith("@uloggd-e2e.test"))
    throw new Error("Invalid fixture account");
  return withDatabase(async (client) => {
    await client.query(
      identityTransactionSql({
        profileId: account.id,
        mfaVerified: assurance.mfa ?? true,
        passkeyVerified: assurance.passkey ?? false,
      }),
    );
    try {
      const answer = await run(client);
      await client.query("commit");
      return answer;
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}

/**
 * Signs a browser context in with a session that passed its second factor
 * (and, for staff, a passkey), which test mode and the console require. The
 * account fixture's own sessions carry neither.
 */
export async function signInVerified(
  context: BrowserContext,
  account: TestAccount,
  assurance: { passkey?: boolean } = {},
) {
  if (!account.email.endsWith("@uloggd-e2e.test"))
    throw new Error("Invalid fixture account");
  const token = randomBytes(32).toString("base64url");
  await withDatabase((client) =>
    client.query(
      `insert into uloggd_auth.session(id,user_id,token,expires_at,updated_at,user_agent,mfa_verified,passkey_verified)
       values($1,$2,$3,now()+interval '1 hour',now(),'uloggd E2E arcade',true,$4)`,
      [randomUUID(), account.id, token, assurance.passkey === true],
    ),
  );
  const response = await context.request.post(`${SITE}/api/e2e/session`, {
    data: { sessionToken: token },
  });
  if (!response.ok())
    throw new Error(`The fixture session was refused: ${response.status()}`);
}

/**
 * An account Arcade lets publish (arcade.md 2.2): on the allowlist, two-factor
 * on, 60 days old, an adult (the account fixture's birth date is 1995), its
 * email verified. The allowlist is granted by a throwaway admin through the
 * definer the console uses, which is deleted again at once. With
 * `invited: false` it meets everything but the invitation, for open
 * publishing (0130).
 */
export async function createPublisher(
  label = "arcdev",
  { invited = true }: { invited?: boolean } = {},
) {
  const account = await createAccount(label);
  // The caller can delete only what it was given: a step refused here
  // deletes the account itself before passing the refusal on.
  try {
    await withDatabase(async (client) => {
      await client.query(
        `update uloggd_auth."user" set two_factor_enabled=true, created_at=now()-interval '60 days' where id=$1`,
        [account.id],
      );
      await client.query(
        "update public.profiles set created_at=now()-interval '60 days' where id=$1",
        [account.id],
      );
    });
    if (!invited) return account;
    const admin = await createAccount("arcadmin");
    try {
      await makeStaff(admin, "ADMIN");
      await asIdentity(
        admin,
        (client) =>
          client.query(
            "select public.set_arcade_access(access_kind => 'publisher', target_profile => $1, allowed => true, note => 'E2E fixture')",
            [account.id],
          ),
        { mfa: true, passkey: true },
      );
    } finally {
      await destroyAccount(admin);
    }
  } catch (error) {
    await destroyAccount(account);
    throw error;
  }
  return account;
}

/**
 * Arcade's settings a spec may change (`private.arcade_settings`), by
 * column. `open_publishing_min_terms` and `terms_version` are not settings
 * staff change; a spec sets them as a migration would.
 */
export type ArcadeSettingsChanges = Partial<{
  open_publishing: boolean;
  open_publishing_min_terms: string | null;
  open_publisher_app_limit: number;
  allow_idn: boolean;
  network_lookups: boolean;
  min_domain_age_days: number;
  report_hold_mode: "off" | "child_safety" | "all";
  report_hold_threshold: number;
  report_hold_window_hours: number;
  report_hold_daily_cap: number;
  report_hold_child_safety_daily_cap: number;
  terms_version: string;
}>;

const ARCADE_SETTING_COLUMNS: ReadonlySet<string> = new Set([
  "open_publishing",
  "open_publishing_min_terms",
  "open_publisher_app_limit",
  "allow_idn",
  "network_lookups",
  "min_domain_age_days",
  "report_hold_mode",
  "report_hold_threshold",
  "report_hold_window_hours",
  "report_hold_daily_cap",
  "report_hold_child_safety_daily_cap",
  "terms_version",
] satisfies (keyof ArcadeSettingsChanges)[]);

/**
 * Runs `run` with some of Arcade's settings changed, written straight into
 * the test database's one settings row (without the passkey and readiness
 * rules `set_arcade_settings` applies), and puts back what they were in a
 * `finally`. The settings are one row every spec shares, and Playwright runs
 * specs in parallel on both projects, so the whole run holds an advisory
 * lock on one connection of its own: specs that change settings take turns,
 * and none restores over another's. `run` is told how long it waited, which
 * was another worker's time (`creditWait`).
 */
export async function withArcadeSettings<T>(
  changes: ArcadeSettingsChanges,
  run: (waited: number) => Promise<T>,
): Promise<T> {
  const names = Object.keys(changes);
  for (const name of names)
    if (!ARCADE_SETTING_COLUMNS.has(name))
      throw new Error(`Not an Arcade setting a spec may change: ${name}`);
  if (!names.length) return run(0);
  const client = new Client({
    connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  });
  await client.connect();
  const key = "uloggd-e2e-arcade-settings";
  try {
    const asked = Date.now();
    await client.query("select pg_advisory_lock(hashtext($1))", [key]);
    const waited = Date.now() - asked;
    try {
      const columns = names.map((name) => client.escapeIdentifier(name));
      const {
        rows: [before],
      } = await client.query<Record<string, unknown>>(
        `select ${columns.join(", ")} from private.arcade_settings where id`,
      );
      if (!before) throw new Error("The test database has no Arcade settings");
      const write = (values: Record<string, unknown>) =>
        client.query(
          `update private.arcade_settings set ${columns
            .map((column, index) => `${column} = $${index + 1}`)
            .join(", ")} where id`,
          names.map((name) => values[name]),
        );
      await write(changes);
      try {
        return await run(waited);
      } finally {
        await write(before);
      }
    } finally {
      await client.query("select pg_advisory_unlock(hashtext($1))", [key]);
    }
  } finally {
    await client.end();
  }
}

/** A moderator account, for the kill switch. Delete it with `destroyAccount`. */
export async function createModerator() {
  const moderator = await createAccount("arcmod");
  try {
    await makeStaff(moderator, "MODERATOR");
  } catch (error) {
    await destroyAccount(moderator);
    throw error;
  }
  return moderator;
}

export type ArcadeApp = {
  id: string;
  slug: string;
  role: FixtureRole;
  origin: string;
  owner: TestAccount;
};

/** The app that holds a fixture origin, made the first time it is asked for. */
const apps = new Map<FixtureRole, Promise<ArcadeApp>>();
export function fixtureApp(role: FixtureRole = "developer") {
  let app = apps.get(role);
  if (!app) {
    app = withAppLock(role, () => findOrMakeApp(role));
    apps.set(role, app);
    app.catch(() => apps.delete(role));
  }
  return app;
}

/**
 * Runs `run` in one worker at a time across every worker, project and spec:
 * a session advisory lock in the test database, held until `run` ends.
 * `run` is told how long it waited for the lock, which was another worker's
 * time, not its own.
 */
async function withFixtureLock<T>(
  key: string,
  run: (waited: number) => Promise<T>,
) {
  const client = new Client({
    connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  });
  await client.connect();
  try {
    const asked = Date.now();
    await client.query("select pg_advisory_lock(hashtext($1))", [key]);
    return await run(Date.now() - asked);
  } finally {
    await client.end();
  }
}

/**
 * Gives the running test back the time it spent waiting for a lock. Tests
 * only: inside a hook, `testInfo.timeout` is the test's and not the hook's,
 * so this would set the hook a wrong budget.
 */
export function creditWait(waited: number) {
  const info = test.info();
  if (info.timeout > 0) info.setTimeout(info.timeout + waited);
}

/**
 * One worker at a time makes an origin's app: two made at once would both
 * try to claim the origin, and the second would be refused for good.
 */
function withAppLock<T>(role: FixtureRole, run: () => Promise<T>) {
  return withFixtureLock(`uloggd-e2e-arcade-${role}`, run);
}

/**
 * One worker at a time makes the fixture game live (the player flows'
 * `ensureLive`, the staff flows on a fresh database). Two at once would each
 * submit the same store page and claim the same review, and one would be
 * refused (`listing_not_found`, `review_claimed`). Whoever runs second must
 * look again inside the lock: the first has usually made it live by then,
 * which takes about four minutes on a fresh database.
 */
export function withLiveLock<T>(run: (waited: number) => Promise<T>) {
  return withFixtureLock("uloggd-e2e-arcade-live", run);
}

async function findOrMakeApp(role: FixtureRole): Promise<ArcadeApp> {
  const origin = ORIGIN[role];
  // Made by an earlier run: the origin's claim names it (arcade.md 3.2).
  const found = await withDatabase(async (client) => {
    const { rows } = await client.query<{
      id: string;
      slug: string;
      profile_id: string;
      email: string;
      username: string;
    }>(
      `select a.id, a.slug, p.id as profile_id, u.email, p.username
         from private.arcade_origins o
         join public.arcade_apps a on a.id = o.app_id
         join public.profiles p on p.id = a.profile_id
         join uloggd_auth."user" u on u.id = p.id
        where o.origin = $1 and a.status <> 'removed'`,
      [origin],
    );
    return rows[0] ?? null;
  });
  if (found && found.email.endsWith("@uloggd-e2e.test")) {
    await setProofApps(role, [found.id]);
    const owner = {
      id: found.profile_id,
      email: found.email,
      username: found.username,
    };
    // A test launch needs a saved store page (launch_arcade_app answers
    // listing_not_found without one), and an app made by an older run of
    // this fixture may have none.
    if (!(await hasListing(found.id))) {
      const owned = await ownerRequest(owner);
      try {
        await saveListing(owned, found.id);
      } finally {
        await owned.dispose();
      }
    }
    return { id: found.id, slug: found.slug, role, origin, owner };
  }

  // A claim outlives its owner's account (arcade.md 3.2), so after
  // `npm run e2e:clean` the fixture origin stays held by a removed app that
  // nobody owns, and every new fixture app would be refused origin_in_use.
  // On the test database that claim is only a leftover of an earlier run.
  await withDatabase((client) =>
    client.query(
      `delete from private.arcade_origins o using public.arcade_apps a
        where o.origin = $1 and a.id = o.app_id
          and a.status = 'removed' and a.profile_id is null`,
      [origin],
    ),
  );

  let developerApp: string | null = null;
  const owner = await createPublisher(
    role === "developer" ? "arcdev" : "arcevil",
  );
  try {
    developerApp = await withDatabase(
      async (client) =>
        (
          await client.query<{ id: string }>(
            "insert into public.developer_apps(profile_id,name,description) values($1,$2,'E2E Arcade fixture') returning id",
            [
              owner.id,
              role === "developer" ? "Arcade fixture" : "Arcade fixture two",
            ],
          )
        ).rows[0].id,
    );
    // The proof file must name the app before the first check reads it.
    await setProofApps(role, [developerApp]);
    const slug = `e2e-${role === "developer" ? "fixture" : "second"}-${randomBytes(3).toString("hex")}`;
    const owned = await ownerRequest(owner);
    try {
      const enabled = await owned.post(
        `${SITE}/api/v1/account/apps/${developerApp}/arcade`,
        { data: { slug, terms_version: TERMS_VERSION } },
      );
      if (!enabled.ok())
        throw new Error(
          `Enabling Arcade was refused: ${enabled.status()} ${await enabled.text()}`,
        );
      await saveListing(owned, developerApp);
    } finally {
      await owned.dispose();
    }
    const app = { id: developerApp, slug, role, origin, owner };
    // The first passing check claims the origin, inside the lock, so the next
    // worker finds this app by its claim instead of making another.
    await testRelease(app, { id: "root", entryUrl: `${origin}/` });
    return app;
  } catch (error) {
    // A failed attempt takes its owner with it, so a retry does not leave
    // another one behind. Unless the origin was claimed: a claim outlives
    // its owner's account and would refuse every app after it (arcade.md
    // 3.2), and the next run finds this app by that claim instead.
    const claimed =
      developerApp !== null &&
      (await withDatabase(
        async (client) =>
          (
            await client.query(
              "select 1 from private.arcade_origins where origin=$1 and app_id=$2",
              [origin, developerApp],
            )
          ).rowCount !== 0,
      ));
    if (!claimed) await destroyAccount(owner);
    throw error;
  }
}

/** Whether an app has any store page, a draft included. */
async function hasListing(appId: string) {
  return withDatabase(
    async (client) =>
      (
        await client.query(
          "select 1 from public.arcade_listings where app_id=$1",
          [appId],
        )
      ).rowCount !== 0,
  );
}

/**
 * Saves FIXTURE_LISTING as the app's draft store page, which a test launch
 * needs. Later saves (ensureLive, the staff flows) update the same draft.
 */
async function saveListing(owned: APIRequestContext, appId: string) {
  const saved = await owned.put(
    `${SITE}/api/v1/account/apps/${appId}/arcade/listing`,
    { data: FIXTURE_LISTING },
  );
  if (!saved.ok())
    throw new Error(
      `The store page was refused: ${saved.status()} ${await saved.text()}`,
    );
}

/**
 * Runs `run` with the shared owner's consent to the app revoked. In test
 * mode the owner's Permitir is kept like a player's, and every spec and run
 * plays as that owner, so a spec that needs the consent dialog revokes it
 * first. It holds a lock in the test database from the revoke until `run`
 * ends: a Permitir in another spec landing between this revoke and this
 * launch would answer `authorize` with no dialog, and a revoke landing in
 * this play would take its token away. Tests only (it credits the wait).
 */
export function withoutOwnerConsent<T>(app: ArcadeApp, run: () => Promise<T>) {
  return withFixtureLock(
    `uloggd-e2e-arcade-consent-${app.role}`,
    async (waited) => {
      creditWait(waited);
      await revokeOwnerConsent(app);
      return run();
    },
  );
}

/**
 * Revoke, not forget: the launch reads only live grants, and the owner keeps
 * the first-play notice they accepted.
 */
async function revokeOwnerConsent(app: ArcadeApp) {
  const owned = await ownerRequest(app.owner);
  try {
    const revoked = await owned.delete(
      `${SITE}/api/v1/account/arcade/grants/${app.id}`,
    );
    if (!revoked.ok() && revoked.status() !== 404)
      throw new Error(
        `Revoking the owner's consent was refused: ${revoked.status()} ${await revoked.text()}`,
      );
  } finally {
    await owned.dispose();
  }
}

/** An API client signed in as the owner, with a verified session. */
async function ownerRequest(owner: TestAccount) {
  const token = randomBytes(32).toString("base64url");
  await withDatabase((client) =>
    client.query(
      `insert into uloggd_auth.session(id,user_id,token,expires_at,updated_at,user_agent,mfa_verified,passkey_verified)
       values($1,$2,$3,now()+interval '1 hour',now(),'uloggd E2E arcade',true,false)`,
      [randomUUID(), owner.id, token],
    ),
  );
  // A context of its own, so the owner's cookie never lands in the spec's.
  const owned = await playwrightRequest.newContext({ baseURL: SITE });
  const signed = await owned.post(`${SITE}/api/e2e/session`, {
    data: { sessionToken: token },
  });
  if (!signed.ok())
    throw new Error(`The owner session was refused: ${signed.status()}`);
  return owned;
}

export type ArcadeRelease = {
  id: string;
  app: ArcadeApp;
  entryUrl: string;
  scenario: string;
};

/**
 * A draft release of the app on a scenario path, checked by the server
 * against the fixture so the owner may play it in test mode (arcade.md 7).
 * The check really runs: proof, no redirect, framing.
 */
export async function testRelease(
  app: ArcadeApp,
  scenario: { id: string; entryUrl: string },
  options: { capabilities?: ("pointer-lock" | "background-audio")[] } = {},
): Promise<ArcadeRelease> {
  // Launches count against the owner (60 an hour), and every spec plays as
  // the shared owner, so the fixture forgets the owner's past launches.
  await withDatabase((client) =>
    client.query(
      "delete from private.rate_events where profile_id=$1 and action like 'arcade%'",
      [app.owner.id],
    ),
  );
  const owned = await ownerRequest(app.owner);
  try {
    const created = await owned.post(
      `${SITE}/api/v1/account/apps/${app.id}/arcade/releases`,
      {
        data: {
          entry_url: scenario.entryUrl,
          capabilities: options.capabilities ?? [],
          scopes: ["identify"],
          orientation: "any",
          platforms: ["desktop", "mobile"],
          third_parties: [],
          data_events_url: `${app.origin}/uloggd-events`,
          notes: "E2E Arcade security fixture",
        },
      },
    );
    if (!created.ok())
      throw new Error(
        `The release was refused: ${created.status()} ${await created.text()}`,
      );
    const body = await created.json();
    const release = body.release ?? body.data?.release;
    const checked = await owned.post(
      `${SITE}/api/v1/account/apps/${app.id}/arcade/releases/${release.id}/check`,
    );
    if (!checked.ok())
      throw new Error(
        `The check could not run: ${checked.status()} ${await checked.text()}`,
      );
    const answer = await checked.json();
    const check = answer.check ?? answer.data?.check;
    if (!check?.passed)
      throw new Error(`The fixture failed its check: ${JSON.stringify(check)}`);
    return {
      id: release.id as string,
      app,
      entryUrl: scenario.entryUrl,
      scenario: scenario.id,
    };
  } finally {
    await owned.dispose();
  }
}

/** The owner's test page for a release (arcade.md 4.1), as a path. */
export function testPagePath(release: ArcadeRelease, lang = "pt-BR") {
  return `/${lang}/developers/applications/${release.app.id}/arcade/test/${release.id}`;
}

// ---------------------------------------------------------------------------
// The development URL (arcade.md 7).

export type OverrideApp = {
  id: string;
  slug: string;
  owner: TestAccount;
  /** The live release's origin: https, held by the app, fetched by nothing. */
  liveOrigin: string;
  /** The draft release the development URL borrows from, never checked. */
  draft: { id: string; number: number };
};

/** The name on the app's store page; nothing another spec searches for. */
export const OVERRIDE_GAME_NAME = "Jogo em desenvolvimento";

/** Where the owner sets the development URL, as a path. */
export function overridePortalPath(app: { id: string }, lang = "pt-BR") {
  return `/${lang}/developers/applications/${app.id}/arcade/override`;
}

/** The owner's player of the development URL, as a path. */
export function overridePlayPath(app: { id: string }, lang = "pt-BR") {
  return `${overridePortalPath(app, lang)}/play`;
}

/**
 * An app of its own for the development URL spec, owned by a new publisher
 * that only this spec signs in as, so its saves, launches and first-play
 * notice are nobody else's. Its Arcade is enabled through the route, and it
 * has a draft release made through the route, with `identify`, to be the
 * development URL's base. That draft is on the app's own https origin,
 * because both loopback E2E origins are held by the fixture apps (a release
 * on either would be refused origin_in_use); it is never checked, as a
 * development URL's base need not be.
 *
 * It is also listed with a live release, written straight into the test
 * database the way `seedDirectoryGames` writes its games: going live takes
 * a review with three minutes of play, which no route does in a test's
 * time, and the spec needs a live origin to show that the development URL
 * never reaches the live page. The live release has no data events URL, so
 * the account's deletion leaves its events held rather than sent anywhere,
 * and its approval is dated a day back: the directory lists it after any
 * game a spec seeds, and the weekly re-review draw, which looks at games
 * reviewed a week ago or more, never counts it. Delete it with
 * `removeOverrideApp`, in a finally.
 */
export async function createOverrideApp(): Promise<OverrideApp> {
  const run = randomBytes(3).toString("hex");
  const slug = `e2e-devurl-${run}`;
  const liveOrigin = `https://e2e-devurl-${run}.arcade-fixture.dev`;
  let id: string | null = null;
  const owner = await createPublisher("arcdevurl");
  try {
    id = await withDatabase(
      async (client) =>
        (
          await client.query<{ id: string }>(
            "insert into public.developer_apps(profile_id,name,description) values($1,$2,'E2E Arcade development URL') returning id",
            [owner.id, OVERRIDE_GAME_NAME],
          )
        ).rows[0].id,
    );
    const owned = await ownerRequest(owner);
    try {
      const enabled = await owned.post(
        `${SITE}/api/v1/account/apps/${id}/arcade`,
        { data: { slug, terms_version: TERMS_VERSION } },
      );
      if (!enabled.ok())
        throw new Error(
          `Enabling Arcade was refused: ${enabled.status()} ${await enabled.text()}`,
        );
      await seedLive(id, owner.id, liveOrigin);
      const created = await owned.post(
        `${SITE}/api/v1/account/apps/${id}/arcade/releases`,
        {
          data: {
            entry_url: `${liveOrigin}/next/`,
            capabilities: [],
            scopes: ["identify"],
            orientation: "any",
            platforms: ["desktop", "mobile"],
            third_parties: [],
            data_events_url: `${liveOrigin}/uloggd-events`,
            notes: "E2E development URL base",
          },
        },
      );
      if (!created.ok())
        throw new Error(
          `The draft release was refused: ${created.status()} ${await created.text()}`,
        );
      const body = await created.json();
      const release = body.release ?? body.data?.release;
      return {
        id,
        slug,
        owner,
        liveOrigin,
        draft: { id: release.id as string, number: release.number as number },
      };
    } finally {
      await owned.dispose();
    }
  } catch (error) {
    await removeOverrideApp({ id, owner, liveOrigin });
    throw error;
  }
}

/**
 * An approved store page and an approved live release on `liveOrigin`, the
 * origin held by the app and its owner, and the app listed with both.
 */
async function seedLive(appId: string, ownerId: string, liveOrigin: string) {
  await withDatabase(async (client) => {
    await client.query("begin");
    try {
      const listing = await client.query<{ id: string }>(
        `insert into public.arcade_listings(app_id,number,status,name,tagline,description,tags,age_rating,orientation,platforms,
           privacy_url,terms_url,support_url,controller_name,controller_country,privacy_contact,submitted_at,decided_at)
         values($1,1,'approved',$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
           now()-interval '1 day',now()-interval '1 day')
         returning id`,
        [
          appId,
          OVERRIDE_GAME_NAME,
          FIXTURE_LISTING.tagline,
          JSON.stringify(FIXTURE_LISTING.description),
          FIXTURE_LISTING.tags,
          FIXTURE_LISTING.age_rating,
          FIXTURE_LISTING.orientation,
          FIXTURE_LISTING.platforms,
          FIXTURE_LISTING.privacy_url,
          FIXTURE_LISTING.terms_url,
          FIXTURE_LISTING.support_url,
          FIXTURE_LISTING.controller_name,
          FIXTURE_LISTING.controller_country,
          FIXTURE_LISTING.privacy_contact,
        ],
      );
      const release = await client.query<{ id: string }>(
        `insert into public.arcade_releases(app_id,number,status,entry_url,entry_origin,entry_path,platforms,
           submitted_at,decided_at,approved_at,went_live_at)
         values($1,1,'approved',$2::text||'/',$2,'/',$3,
           now()-interval '1 day',now()-interval '1 day',now()-interval '1 day',now()-interval '1 day')
         returning id`,
        [appId, liveOrigin, FIXTURE_LISTING.platforms],
      );
      await client.query(
        "insert into private.arcade_origins(origin,app_id,profile_id) values($1,$2,$3)",
        [liveOrigin, appId, ownerId],
      );
      await client.query(
        `update public.arcade_apps
            set status='listed',listed_at=now()-interval '1 day',approved_listing_id=$2,live_release_id=$3,
                next_check_at=now()+interval '1 day'
          where id=$1`,
        [appId, listing.rows[0].id, release.rows[0].id],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}

/**
 * Deletes the owner, which removes the app (arcade.md 3.2) and its
 * development URL, then the claim on its live origin, which outlives the
 * account and would otherwise stay in the test database for good.
 */
export async function removeOverrideApp(app: {
  id: string | null;
  owner: TestAccount;
  liveOrigin: string;
}) {
  try {
    await destroyAccount(app.owner);
  } finally {
    if (app.id)
      await withDatabase((client) =>
        client.query(
          "delete from private.arcade_origins where origin=$1 and app_id=$2",
          [app.liveOrigin, app.id],
        ),
      );
  }
}

/** Suspends an app through the console's own action, as a moderator. */
export async function killApp(
  moderatorContext: BrowserContext,
  app: ArcadeApp,
) {
  const response = await moderatorContext.request.post(
    `${SITE}/api/moderation`,
    {
      data: {
        // The console's action list is discriminated on `do`.
        do: "arcade_flag",
        level: "app",
        app_id: app.id,
        active: true,
        reason: "E2E kill switch",
      },
    },
  );
  if (!response.ok())
    throw new Error(
      `The kill was refused: ${response.status()} ${await response.text()}`,
    );
}

/**
 * Lifts the kill again, so the app serves the next spec. Also what a kill
 * spec does first: a run stopped between its kill and its revive leaves the
 * app killed, and every launch of it refused, until something lifts it.
 */
export async function reviveApp(app: ArcadeApp) {
  const killed = await withDatabase(
    async (client) =>
      (
        await client.query(
          "select 1 from private.arcade_flags where level='app' and app_id=$1 and cleared_at is null",
          [app.id],
        )
      ).rowCount !== 0,
  );
  // Nothing to lift, so no admin to make.
  if (!killed) return;
  const admin = await createAccount("arcadmin");
  try {
    await makeStaff(admin, "ADMIN");
    await asIdentity(
      admin,
      (client) =>
        client.query(
          "select public.set_arcade_flag(flag_level => 'app', target_app => $1, active => false, reason => 'E2E kill lifted')",
          [app.id],
        ),
      { mfa: true, passkey: true },
    );
  } finally {
    await destroyAccount(admin);
  }
}

/**
 * Listed games for the directory's pages, newest approval first in the order
 * given, written straight into the test database. A page holds 24, and the
 * product lists a game only after a review with three minutes of play, so
 * this is what no route can do in a test's time. Each is what the directory
 * reads and nothing more: an app with no owner, an approved store page
 * (FIXTURE_LISTING under its own name), and a live release on a loopback
 * origin of its own that nothing serves and no test opens. Delete them with
 * `remove`, in a finally: they stay listed until then.
 */
export async function seedDirectoryGames(names: string[]) {
  const run = randomBytes(3).toString("hex");
  const games = names.map((name, index) => ({
    id: randomUUID(),
    name,
    slug: `e2e-directory-${run}-${index}`,
    // A port nothing listens on: 3201 to 3203 are the fixture's.
    origin: `http://e2e-directory-${run}-${index}.localhost:3209`,
    // Seconds apart, so the order is the one given and not a tie broken
    // by the random ids.
    age: index,
  }));
  await withDatabase(async (client) => {
    await client.query("begin");
    try {
      // A run stopped before its finally left its games listed. Any older
      // than a test that seeds can last are such leftovers, not a project
      // running beside this one.
      await client.query(
        `with stale as (
           select id from public.arcade_apps
            where slug like 'e2e-directory-%' and created_at < now() - interval '15 minutes'
         ), origins as (
           delete from private.arcade_origins o using stale where o.app_id = stale.id
         )
         delete from public.arcade_apps a using stale where a.id = stale.id`,
      );
      for (const game of games) {
        await client.query(
          "insert into public.arcade_apps(id,slug) values($1,$2)",
          [game.id, game.slug],
        );
        const listing = await client.query<{ id: string }>(
          `insert into public.arcade_listings(app_id,number,status,name,tagline,description,tags,age_rating,orientation,platforms,
             privacy_url,terms_url,support_url,controller_name,controller_country,privacy_contact,submitted_at,decided_at)
           values($1,1,'approved',$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
             now()-make_interval(secs => $15),now()-make_interval(secs => $15))
           returning id`,
          [
            game.id,
            game.name,
            FIXTURE_LISTING.tagline,
            JSON.stringify(FIXTURE_LISTING.description),
            FIXTURE_LISTING.tags,
            FIXTURE_LISTING.age_rating,
            FIXTURE_LISTING.orientation,
            FIXTURE_LISTING.platforms,
            FIXTURE_LISTING.privacy_url,
            FIXTURE_LISTING.terms_url,
            FIXTURE_LISTING.support_url,
            FIXTURE_LISTING.controller_name,
            FIXTURE_LISTING.controller_country,
            FIXTURE_LISTING.privacy_contact,
            game.age,
          ],
        );
        const release = await client.query<{ id: string }>(
          `insert into public.arcade_releases(app_id,number,status,entry_url,entry_origin,entry_path,platforms,
             submitted_at,decided_at,approved_at,went_live_at)
           values($1,1,'approved',$2::text||'/',$2,'/',$3,now(),now(),now(),now())
           returning id`,
          [game.id, game.origin, FIXTURE_LISTING.platforms],
        );
        // The live release's origin must be the app's for it to be listed.
        await client.query(
          "insert into private.arcade_origins(origin,app_id) values($1,$2)",
          [game.origin, game.id],
        );
        await client.query(
          `update public.arcade_apps
              set status='listed',listed_at=now(),approved_listing_id=$2,live_release_id=$3,
                  next_check_at=now()+interval '1 day'
            where id=$1`,
          [game.id, listing.rows[0].id, release.rows[0].id],
        );
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
  const ids = games.map((game) => game.id);
  return {
    slugs: games.map((game) => game.slug),
    /** Deletes the games, their store pages and releases, and their origins. */
    remove: () =>
      withDatabase(async (client) => {
        await client.query(
          "delete from private.arcade_origins where app_id = any($1::uuid[])",
          [ids],
        );
        await client.query(
          "delete from public.arcade_apps where id = any($1::uuid[])",
          [ids],
        );
      }),
  };
}

// ---------------------------------------------------------------------------
// The player page.

/** The game's frame on the player page. */
export const gameFrame = (page: Page) =>
  page.locator("[data-arcade-frame-host] iframe");

/** The cookie banner arrives after hydration and covers the foot of the page. */
export async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/**
 * Does what starts a play (a Jogar, or a link that carries the play intent),
 * then presses the first-play notice's Jogar when the launch asks for the
 * notice. The launch's answer says so, not the page: the notice opens only
 * after that answer, so a look at the page right after the click finds
 * nothing, and the notice would stay open with the game never mounted.
 */
export async function acceptNoticeAfter(
  page: Page,
  act: () => Promise<unknown>,
) {
  const launched = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/arcade/launch" &&
      response.request().method() === "POST",
    { timeout: 30_000 },
  );
  // An act that fails leaves this wait behind; it must not fail the run.
  launched.catch(() => {});
  await act();
  // The player's routes answer without the v1 `data` envelope.
  const answer = (await (await launched).json().catch(() => null)) as {
    notice_required?: boolean;
  } | null;
  if (answer?.notice_required !== true) return;
  const notice = page.locator("[data-arcade-host-dialog]");
  await expect(notice).toBeVisible({ timeout: 15_000 });
  // Host dialogs ignore activation for their first second (arcade.md 4.6).
  await page.waitForTimeout(1_200);
  await notice.getByRole("button", { name: /^Jogar$/ }).click();
}

/**
 * Asks for the game on a player page already open, the way a deep link does:
 * the page's own Jogar (there is no 15-second intent), then the notice's
 * Jogar when the launch asks for it.
 */
export async function startPlay(page: Page) {
  await acceptNoticeAfter(page, () =>
    page
      .locator("[data-arcade-cover]")
      .getByRole("button", { name: /^Jogar$/ })
      .click({ timeout: 20_000 }),
  );
}

/** Opens a player page and asks for the game. */
export async function openPlayer(page: Page, path: string) {
  const response = await page.goto(path);
  await dismissCookies(page);
  await startPlay(page);
  return response;
}

/** Accepts the consent dialog the game's `authorize` opens. */
export async function allowConsent(page: Page) {
  const dialog = page.locator("[data-arcade-host-dialog]");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_200);
  await dialog.getByRole("button", { name: /^Permitir$/ }).click();
}

/**
 * Whether the game's frame is what a person at its centre would see. The
 * cover sits over the frame until the handshake, so "visible" alone would
 * not tell.
 */
export async function frameUncovered(page: Page) {
  return page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>(
      "[data-arcade-frame-host] iframe",
    );
    if (!frame) return false;
    const box = frame.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    return (
      document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      ) === frame
    );
  });
}

/** Watches, from the page, whether the frame was ever uncovered. */
export async function watchUncovered(page: Page) {
  await page.evaluate(() => {
    const watch = window as unknown as { __arcadeUncovered?: boolean };
    watch.__arcadeUncovered = false;
    const tick = () => {
      const frame = document.querySelector<HTMLIFrameElement>(
        "[data-arcade-frame-host] iframe",
      );
      if (frame) {
        const box = frame.getBoundingClientRect();
        if (
          box.width > 0 &&
          box.height > 0 &&
          document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          ) === frame
        )
          watch.__arcadeUncovered = true;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () =>
    page.evaluate(
      () =>
        (window as unknown as { __arcadeUncovered?: boolean })
          .__arcadeUncovered === true,
    );
}

/** The game's own document, for clicking its buttons. */
export function game(page: Page) {
  return page.frameLocator("[data-arcade-frame-host] iframe");
}

/** Every CSP header a response carried, one entry per header line. */
export function policies(headers: { name: string; value: string }[]) {
  return headers
    .filter(({ name }) => name.toLowerCase() === "content-security-policy")
    .map(({ value }) => value);
}

/** The sources of one directive in a policy. */
export function directive(policy: string, name: string) {
  const found = policy
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .filter(([key]) => key === name);
  return found.length === 1 ? found[0].slice(1) : null;
}

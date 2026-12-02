import type { BrowserContext } from "@playwright/test";
import { Client } from "pg";
import { randomUUID, randomBytes } from "node:crypto";
import { identityTransactionSql } from "../../../src/server/db/transaction-context";
import { loadTestEnvironment } from "../../../scripts/testing/load-test-environment";

// Fixtures write rows. The config already checked, but a spec can be run in
// ways that skip it, so the fixture refuses production on its own as well.
loadTestEnvironment();

export const canSignIn = Boolean(
  process.env.DIRECT_URL || process.env.DATABASE_URL,
);
export type TestAccount = { id: string; username: string; email: string };
const sessions = new Map<string, string>();

/** Test tooling uses a direct connection; production has no account provisioning endpoint. */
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
/** Direct fixture tooling, restricted to rows belonging to the reserved fixture account. */
export async function fixtureQuery<T>(
  account: TestAccount,
  statement: string,
  values: unknown[] = [],
): Promise<T[]> {
  if (!account.email.endsWith("@uloggd-e2e.test"))
    throw new Error("Invalid fixture account");
  if (values[0] !== account.id)
    throw new Error("Fixture query must bind its owner first");
  return withDatabase(
    async (client) => (await client.query(statement, values)).rows as T[],
  );
}
/**
 * Gives a browser context a client address of its own, sent as
 * x-forwarded-for: the header Better Auth keys its rate limits on, which the
 * test server keeps when the client sends one. Every local client is
 * otherwise the same address, and Better Auth allows three calls a
 * two-factor path every ten seconds, so specs confirming codes side by side,
 * or on both projects at once, would spend each other's calls and get 429s.
 */
export async function useOwnClientAddress(context: BrowserContext) {
  const [a, b, c] = randomBytes(3);
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.${a}.${b}.${c}` });
}
async function asAccount<T>(
  account: TestAccount,
  run: (client: Client) => Promise<T>,
) {
  return withDatabase(async (client) => {
    await client.query(
      identityTransactionSql({ profileId: account.id, mfaVerified: false }),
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
export async function createAccount(label: string): Promise<TestAccount> {
  const suffix =
    Date.now().toString(36).slice(-4) + randomBytes(3).toString("hex");
  const username = ("e2e" + label.slice(0, 8) + suffix).toLowerCase();
  const email = username + "@uloggd-e2e.test";
  const id = randomUUID();
  await withDatabase(async (client) => {
    await client.query("begin");
    try {
      await client.query(
        'insert into uloggd_auth."user"(id,name,email,email_verified) values($1,$3,$2,true)',
        [id, email, ""],
      );
      await client.query(
        "update public.profiles set username=$2,display_name=$3,birth_date='1995-06-15',age_assurance_method='self_declared',age_assured_at=now() where id=$1",
        [id, username, "E2E " + label],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
  return { id, username, email };
}
async function mintSession(account: TestAccount) {
  const held = sessions.get(account.id);
  if (held) return held;
  const token = randomBytes(32).toString("base64url");
  await withDatabase((client) =>
    client.query(
      "insert into uloggd_auth.session(id,user_id,token,expires_at,updated_at,user_agent) values($1,$2,$3,now()+interval '1 hour',now(),'uloggd E2E')",
      [randomUUID(), account.id, token],
    ),
  );
  sessions.set(account.id, token);
  return token;
}
export async function signIn(context: BrowserContext, account: TestAccount) {
  const sessionToken = await mintSession(account);
  const response = await context.request.post("/api/e2e/session", {
    data: { sessionToken },
  });
  if (!response.ok())
    throw new Error("The fixture session was refused: " + response.status());
}

/**
 * Signs a browser context in with a session that passed its second factor,
 * which an account with two-factor needs to act. `signIn`'s sessions carry
 * none.
 */
export async function signInVerified(
  context: BrowserContext,
  account: TestAccount,
) {
  if (!account.email.endsWith("@uloggd-e2e.test"))
    throw new Error("Invalid fixture account");
  const sessionToken = randomBytes(32).toString("base64url");
  await withDatabase((client) =>
    client.query(
      "insert into uloggd_auth.session(id,user_id,token,expires_at,updated_at,user_agent,mfa_verified) values($1,$2,$3,now()+interval '1 hour',now(),'uloggd E2E',true)",
      [randomUUID(), account.id, sessionToken],
    ),
  );
  const response = await context.request.post("/api/e2e/session", {
    data: { sessionToken },
  });
  if (!response.ok())
    throw new Error("The fixture session was refused: " + response.status());
}
export async function destroyAccount(account: TestAccount) {
  if (!account.email.endsWith("@uloggd-e2e.test"))
    throw new Error("Invalid fixture account");
  await withDatabase((client) =>
    client.query('delete from uloggd_auth."user" where id=$1 and email=$2', [
      account.id,
      account.email,
    ]),
  );
  sessions.delete(account.id);
}
export async function giveLibrary(
  account: TestAccount,
  entries: Array<{
    game: number;
    status: "PLAYING" | "BACKLOG" | "COMPLETED";
    daysAgo?: number;
  }>,
) {
  await asAccount(account, async (client) => {
    for (const entry of entries)
      await client.query(
        "insert into public.user_games(profile_id,igdb_id,game_slug,status,playing,backlog,updated_at) values($1,$2,$3,$4,$5,$6,now()-make_interval(days=>$7))",
        [
          account.id,
          900000 + entry.game,
          "e2e-game-" + entry.game,
          entry.status,
          entry.status === "PLAYING",
          entry.status === "BACKLOG",
          entry.daysAgo ?? 0,
        ],
      );
  });
}
export async function giveIgnoredGames(account: TestAccount, games: number[]) {
  await asAccount(account, async (client) => {
    await client.query("delete from public.ignored_games where profile_id=$1", [
      account.id,
    ]);
    for (const game of games)
      await client.query(
        "insert into public.ignored_games(profile_id,igdb_id,game_slug) values($1,$2,$3)",
        [account.id, 900000 + game, "e2e-game-" + game],
      );
  });
}
export async function giveProfileImages(account: TestAccount) {
  await withDatabase((client) =>
    client.query(
      "update public.profiles set avatar_url='https://cdn.imgchest.com/files/e2e-avatar.jpg',banner_url='https://cdn.imgchest.com/files/e2e-banner.jpg' where id=$1",
      [account.id],
    ),
  );
}
export async function giveScreenshot(
  account: TestAccount,
  options: {
    game: number;
    visibility?: "PUBLIC" | "PRIVATE";
    description: string;
    sensitive?: boolean;
  },
) {
  return withDatabase(
    async (client) =>
      (
        await client.query<{ id: string; public_id: string }>(
          "insert into public.screenshots(profile_id,igdb_id,game_slug,image_url,width,height,description,visibility,contains_spoilers,sensitive) values($1,$2,$3,'https://cdn.imgchest.com/files/e2e-fixture.png',800,600,$4,$5,false,$6) returning id,public_id",
          [
            account.id,
            900000 + options.game,
            "e2e-game-" + options.game,
            options.description,
            options.visibility ?? "PUBLIC",
            options.sensitive ?? false,
          ],
        )
      ).rows[0],
  );
}
/**
 * A clip of the Galeria, as the pipeline stores one: a `video` row of
 * `public.screenshots` whose video, poster and thumbnail are owned keys under
 * `clips/` (three random names, the extensions the checks require). No file
 * is uploaded: the specs answer those keys from the fixture clips through
 * `serveClipMedia` (`clip-media.ts`). The size and length are the fixture's
 * (`media-native/fixtures/vp9-opus.webm`, 96x54, 3 s at 10 fps). Counts
 * towards the database's 10 clips a day per account.
 */
export async function giveClip(
  account: TestAccount,
  options: {
    game: number;
    visibility?: "PUBLIC" | "PRIVATE";
    description: string;
    sensitive?: boolean;
    spoilers?: boolean;
    durationMs?: number;
    /** A clip recorded without sound: no audio codec. */
    silent?: boolean;
  },
) {
  const key = (extension: string) =>
    `clips/${account.id}/${randomUUID()}.${extension}`;
  const video = key("webm");
  const poster = key("avif");
  const thumbnail = key("webp");
  const row = await withDatabase(
    async (client) =>
      (
        await client.query<{ id: string; public_id: string }>(
          `insert into public.screenshots(
             profile_id,igdb_id,game_slug,media_kind,image_url,thumbnail_url,
             thumbnail_width,thumbnail_height,width,height,description,
             visibility,contains_spoilers,sensitive,video_url,video_container,
             video_codec,audio_codec,duration_ms,video_bytes,frame_rate)
           values($1,$2,$3,'video',$4,$5,320,180,96,54,$6,$7,$8,$9,$10,'webm',
             'vp9',$12,$11,7955,10)
           returning id,public_id`,
          [
            account.id,
            900000 + options.game,
            "e2e-game-" + options.game,
            poster,
            thumbnail,
            options.description,
            options.visibility ?? "PUBLIC",
            options.spoilers ?? false,
            options.sensitive ?? false,
            video,
            options.durationMs ?? 3000,
            options.silent ? null : "opus",
          ],
        )
      ).rows[0],
  );
  return { ...row, video, poster, thumbnail };
}

export async function issueApiKey(account: TestAccount, scopes: string[]) {
  const row = await asAccount(account, async (client) => {
    const { rows } = await client.query<{ id: string; token: string }>(
      "select id, token from public.create_api_key(key_name => $1, key_scopes => $2::text[])",
      [`e2e ${Date.now().toString(36)}`, scopes],
    );
    return rows[0];
  });
  if (!row) throw new Error("could not issue a key: no row");
  return row;
}

/** Revokes a key, so a spec can prove a revoked key stops working. */
export async function revokeApiKey(account: TestAccount, keyId: string) {
  await asAccount(account, (client) =>
    client.query("select public.revoke_api_key(key_id => $1)", [keyId]),
  );
}

/**
 * Makes a throwaway account private.
 *
 * Following one of these is a request rather than a follow, and the database
 * refuses a direct insert into `follows` for exactly that reason, so a spec
 * that never has a private account to point at cannot tell the two apart.
 */
export async function makePrivate(account: TestAccount) {
  await asAccount(account, (client) =>
    client.query("select public.set_profile_privacy(true)"),
  );
}

/**
 * Writes a showcase for a throwaway account.
 *
 * The drawer is the one place on a profile where the markdown extensions run,
 * so anything that only exists inside one, like the auto-scrolling game grid,
 * can be reached no other way.
 */
export async function giveShowcase(account: TestAccount, drawer: string) {
  await asAccount(account, (client) =>
    client.query("update public.profiles set drawer=$2 where id=$1", [
      account.id,
      drawer,
    ]),
  );
}

/**
 * Gives a throwaway account staff rights.
 *
 * `role` is revoked from `the database`, so nothing signed in can grant it
 * and the console's own gate reads it through a definer function. The service
 * role goes around both, which is the only way a spec can ever stand where a
 * moderator stands.
 */
export async function makeStaff(
  account: TestAccount,
  role: "MODERATOR" | "ADMIN" = "MODERATOR",
) {
  await withDatabase((client) =>
    client.query("update public.profiles set role=$2 where id=$1", [
      account.id,
      role,
    ]),
  );
}

/**
 * Files a report against an account, as another account.
 *
 * Inserted rather than posted, because the point is to put a specific row in
 * front of the console, not to exercise the reporting form. The report is
 * keyed to the reporter, so deleting either account takes it.
 */
export async function fileReport(
  reporter: TestAccount,
  target: TestAccount,
  fields: {
    reason?: string;
    details?: string;
    status?: "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";
    contentType?: string;
    contentId?: string;
  } = {},
) {
  return withDatabase(
    async (client) =>
      (
        await client.query<{ id: string }>(
          "insert into public.reports(reporter_id,target_profile_id,reason,details,status,content_type,content_id) values($1,$2,$3,$4,$5,$6,$7) returning id",
          [
            reporter.id,
            target.id,
            fields.reason ?? "HARASSMENT",
            fields.details ?? null,
            fields.status ?? "OPEN",
            fields.contentType ?? "PROFILE",
            fields.contentId ?? null,
          ],
        )
      ).rows[0].id,
  );
}

/**
 * A named playthrough with sessions in it, made the way a person makes one.
 *
 * Through the RPCs as the account rather than by inserting rows, because the
 * functions carry the rules the console and the composer rely on: a journey
 * belongs to one game, a session can only join a journey of the same game,
 * and both are refused without a session.
 */
export async function giveJourney(
  account: TestAccount,
  options: {
    /** 1 to 61; becomes igdb id 900000 + n and slug `e2e-game-n`. */
    game: number;
    title: string;
    sessions: Array<{
      daysAgo: number;
      minutes?: number;
      note?: string;
      marksStart?: boolean;
      marksFinish?: boolean;
    }>;
  },
) {
  return asAccount(account, async (client) => {
    const igdb = 900_000 + options.game;
    const slug = `e2e-game-${options.game}`;
    const { rows } = await client.query<{ id: string; public_id: string }>(
      "select id, public_id from public.create_journey(game_id => $1, game_slug => $2, journey_title => $3)",
      [igdb, slug, options.title],
    );
    const journey = rows[0];
    for (const session of options.sessions) {
      const day = new Date(Date.now() - session.daysAgo * 86_400_000)
        .toISOString()
        .slice(0, 10);
      await client.query(
        `select public.save_diary_entry(
           game_id => $1, game_slug => $2, entry_date => $3::date,
           entry_minutes => $4, entry_note => $5,
           entry_marks_start => $6, entry_marks_finish => $7,
           entry_journey => $8)`,
        [
          igdb,
          slug,
          day,
          session.minutes ?? null,
          session.note ?? null,
          session.marksStart ?? false,
          session.marksFinish ?? false,
          journey.id,
        ],
      );
    }
    return journey;
  });
}

/**
 * Puts an account back before onboarding finished.
 *
 * `createAccount` names and dates every account it makes, because otherwise
 * the proxy sends it to onboarding from every page and no spec reaches what it
 * asked for. A spec about onboarding itself needs the opposite.
 */
export async function unfinishAccount(
  account: TestAccount,
  fields: { username?: boolean; birthDate?: boolean } = { username: true },
) {
  await withDatabase((client) =>
    client.query(
      "update public.profiles set username=case when $2 then null else username end,birth_date=case when $3 then null else birth_date end where id=$1",
      [account.id, fields.username ?? false, fields.birthDate ?? false],
    ),
  );
}

/**
 * A shelf of copies, made straight through the database.
 *
 * Sixty of them through the API would be sixty round trips before a test that
 * is about paging has drawn anything. The rows are the same rows the API
 * writes, and they hang off the account, so cleanup is the same one call.
 */
export async function giveCopies(
  account: TestAccount,
  copies: Array<{
    /** 1 to 61; becomes igdb id 900000 + n and slug `e2e-game-n`. */
    game: number;
    platform?: { id: number; name: string };
    medium?: "PHYSICAL" | "DIGITAL";
    ownership?: "OWNED" | "SUBSCRIPTION" | "BORROWED";
    storefront?: "STEAM" | "PLAYSTATION" | "NINTENDO" | "RETAIL";
    edition?: string;
    acquiredOn?: string;
    /**
     * How long ago the copy was recorded.
     *
     * Left out, every row in the call lands on the transaction's own `now()`,
     * which is the case the cursor has to survive and the one the paging test
     * wants. A test about the order needs them apart, and says so here.
     */
    secondsAgo?: number;
  }>,
) {
  return asAccount(account, async (client) => {
    for (const copy of copies)
      await client.query(
        `insert into public.library_entries
           (profile_id, igdb_id, game_slug, platform_id, platform_name,
            medium, ownership, storefront, edition, acquired_on, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                 now() - make_interval(secs => $11))`,
        [
          account.id,
          900_000 + copy.game,
          `e2e-game-${copy.game}`,
          copy.platform?.id ?? null,
          copy.platform?.name ?? null,
          copy.medium ?? null,
          copy.ownership ?? null,
          copy.storefront ?? null,
          copy.edition ?? null,
          copy.acquiredOn ?? null,
          copy.secondsAgo ?? 0,
        ],
      );
  });
}

/**
 * Recounts uloggd's own numbers for every game from the rows in the database.
 *
 * In production the catalogue sync runs this every few minutes; under the
 * harness nothing does, so a game's page showed "no players here" or not
 * depending on whatever rows an old sync had left. It writes only
 * public.game_community_stats, which is derived from the other tables and
 * holds nobody's own rows, so it is the one fixture that is not tied to an
 * account. Returns how many games have numbers.
 */
export async function rebuildCommunityStats() {
  return withDatabase(
    async (client) =>
      (
        await client.query<{ written: number }>(
          "select private.rebuild_game_community_stats() as written",
        )
      ).rows[0].written,
  );
}

import { mock } from "node:test";

/**
 * Runs the gallery folder routes (`/api/v1/screenshots/folders`, its
 * `/{id}`, `/api/v1/profiles/{username}/screenshots/folders`), the move
 * through `PATCH /api/v1/screenshots/{id}` and the gallery's `folder`
 * filter against a database that only records what it is asked and
 * answers what each scenario gives it, and prints each answer beside the
 * statements behind it. Run in a child process by
 * `tests/unit/server/api/gallery-folders.test.mts`: module mocks have to be
 * in place before a route is imported, and `server-only` needs the
 * react-server condition.
 *
 * Only the edges are replaced (who is asking, the rate counter, the
 * transaction, the media queue, the catalogue); `apiRoute`, the body
 * readers, the refusal reading and the handlers are the real ones. What the
 * database does with the statements is tests/db/gallery-folders.test.mts.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FOLDER = id(0xf1);
const SHOT = id(0xa1);

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];
type Who = "session" | "none" | { key: string };

let who: Who = "session";
let calls: Call[] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async () => {
      if (who === "none") return null;
      if (typeof who === "object")
        return {
          kind: "key",
          keyId: "key",
          profileId: VIEWER,
          scopes: who.key.split(","),
        };
      return {
        kind: "session",
        profileId: VIEWER,
        sessionId: "session",
        mfaVerified: true,
      };
    },
  },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({
      allowed: true,
      limit: 60,
      remaining: 59,
      reset: new Date(0),
    }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      _profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string, values: unknown[] = []) => {
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, values });
          return { rows: respond(clean, values) };
        },
      }),
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: {
    scheduleMediaCleanup: () => {},
    drainMediaCleanup: async () => {},
    rollbackMedia: async () => {},
  },
});
mock.module("@/integrations/igdb/igdb", {
  namedExports: { getGamesForRows: async () => [] },
});

const folders = await import("@/app/api/v1/screenshots/folders/route");
const folder = await import("@/app/api/v1/screenshots/folders/[id]/route");
const theirs =
  await import("@/app/api/v1/profiles/[username]/screenshots/folders/route");
const gallery =
  await import("@/app/api/v1/profiles/[username]/screenshots/route");
const shot = await import("@/app/api/v1/screenshots/[id]/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    as?: Who;
    responder?: Responder;
  } = {},
) {
  calls = [];
  who = init.as ?? "session";
  respond = init.responder ?? (() => []);
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body,
    }),
  );
  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    calls,
  };
}

const refuse = (code: string, message: string) => {
  throw Object.assign(new Error(message), { code });
};

const row = (name: string) => ({
  id: FOLDER,
  public_id: "Fold3r0001",
  name,
  position: 0,
  created_at: "2026-12-01T00:00:00Z",
});
const listed = {
  id: FOLDER,
  public_id: "Fold3r0001",
  name: "Chefes",
  position: 0,
  created_at: "2026-12-01T00:00:00Z",
  shots: 3,
  clips: 1,
  covers: [{ image_url: "screenshots/x.webp", thumbnail_url: null }],
};
const reading: Responder = (sql) => {
  if (sql.includes("from public.gallery_folders f left join lateral"))
    return [listed];
  if (sql.includes("folder_id is null")) return [{ shots: 2, clips: 0 }];
  if (sql.includes("from public.profiles"))
    return [{ id: OWNER, username: "owner" }];
  return [];
};

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};

answers.list = await run(folders.GET, "/api/v1/screenshots/folders", {
  responder: reading,
});
answers.listAnon = await run(folders.GET, "/api/v1/screenshots/folders", {
  as: "none",
});
answers.theirs = await run(
  theirs.GET,
  "/api/v1/profiles/owner/screenshots/folders",
  { as: "none", responder: reading },
);

const post = (body: unknown, init: { as?: Who; responder?: Responder } = {}) =>
  run(folders.POST, "/api/v1/screenshots/folders", {
    method: "POST",
    body,
    responder: (sql, values) =>
      sql.startsWith("insert into public.gallery_folders")
        ? [row(values[1] as string)]
        : [],
    ...init,
  });
answers.created = await post({ name: "  Chefes  ", position: 2 });
answers.again = await post(
  { name: "Chefes" },
  {
    responder: (sql) =>
      sql.startsWith("select id, public_id") ? [row("Chefes")] : [],
  },
);
answers.blank = await post({ name: "   " });
answers.tooLong = await post({ name: "x".repeat(61) });
answers.full = await post(
  { name: "Mais uma" },
  {
    responder: () =>
      refuse(
        "22023",
        "gallery_folder_limit: A gallery holds at most 100 folders.",
      ),
  },
);
answers.readKey = await post(
  { name: "Chefes" },
  { as: { key: "screenshots.read" } },
);
answers.writeKey = await post(
  { name: "Chefes" },
  { as: { key: "screenshots.read,screenshots.write" } },
);

answers.renamed = await run(
  folder.PATCH,
  "/api/v1/screenshots/folders/Fold3r0001",
  {
    method: "PATCH",
    body: { name: " Chefões ", position: 4 },
    responder: (sql, values) =>
      sql.startsWith("update public.gallery_folders")
        ? [{ ...row(values[2] as string), position: values[3] }]
        : [],
  },
);
answers.renameNothing = await run(
  folder.PATCH,
  "/api/v1/screenshots/folders/Fold3r0001",
  { method: "PATCH", body: {} },
);
answers.renameMissing = await run(
  folder.PATCH,
  "/api/v1/screenshots/folders/Fold3r0001",
  { method: "PATCH", body: { name: "Outra" } },
);
answers.deleted = await run(
  folder.DELETE,
  `/api/v1/screenshots/folders/${FOLDER}`,
  {
    method: "DELETE",
    responder: (sql) =>
      sql.startsWith("delete from public.gallery_folders")
        ? [{ id: FOLDER }]
        : [],
  },
);
answers.deleteMissing = await run(
  folder.DELETE,
  `/api/v1/screenshots/folders/${FOLDER}`,
  { method: "DELETE" },
);

const moving =
  (owned: boolean): Responder =>
  (sql, values) => {
    if (sql.startsWith("select 1 from public.gallery_folders"))
      return owned ? [{ "?column?": 1 }] : [];
    if (sql.startsWith("update public.screenshots"))
      return [
        {
          id: SHOT,
          public_id: "Sh0t000001",
          media_kind: "image",
          folder_id: values[7],
        },
      ];
    return [];
  };
answers.moved = await run(shot.PATCH, `/api/v1/screenshots/${SHOT}`, {
  method: "PATCH",
  body: { folder_id: FOLDER },
  responder: moving(true),
});
answers.movedElsewhere = await run(shot.PATCH, `/api/v1/screenshots/${SHOT}`, {
  method: "PATCH",
  body: { folder_id: FOLDER },
  responder: moving(false),
});
answers.unfiled = await run(shot.PATCH, `/api/v1/screenshots/${SHOT}`, {
  method: "PATCH",
  body: { folder_id: null },
  responder: moving(true),
});
answers.moveBadId = await run(shot.PATCH, `/api/v1/screenshots/${SHOT}`, {
  method: "PATCH",
  body: { folder_id: "Fold3r0001" },
});
answers.edited = await run(shot.PATCH, `/api/v1/screenshots/${SHOT}`, {
  method: "PATCH",
  body: { contains_spoilers: true },
  responder: moving(true),
});

const galleryRead: Responder = (sql) => {
  if (sql.includes("from public.profiles"))
    return [{ id: OWNER, username: "owner" }];
  if (sql.startsWith("select count(*) filter")) return [{ total: 0 }];
  if (sql.startsWith("select count(*)::int as count")) return [{ count: 0 }];
  return [];
};
answers.root = await run(
  gallery.GET,
  "/api/v1/profiles/owner/screenshots?folder=NONE",
  { as: "none", responder: galleryRead },
);
answers.inFolder = await run(
  gallery.GET,
  "/api/v1/profiles/owner/screenshots?folder=Fold3r0001&kind=clips",
  { as: "none", responder: galleryRead },
);
answers.everywhere = await run(
  gallery.GET,
  "/api/v1/profiles/owner/screenshots",
  { as: "none", responder: galleryRead },
);
answers.badFolder = await run(
  gallery.GET,
  "/api/v1/profiles/owner/screenshots?folder=a'b",
  { as: "none", responder: galleryRead },
);

console.log(JSON.stringify({ ids: { VIEWER, OWNER, FOLDER, SHOT }, answers }));

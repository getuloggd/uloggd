import { mock } from "node:test";
import { ApiError } from "@/shared/api/api-client";

/**
 * Runs the routes that decide an Arcade page's status before its loading
 * boundary, for `tests/unit/features/arcade/player-routes.test.mts`, and
 * prints how each request ended and what it asked for first. It also asks
 * the development URL's page why it has no policy, from each answer the
 * owner's read can give. A child process
 * because the module mocks must be in place before a route is imported, and
 * the routes' `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: the session, our own API, and the
 * components a route hands its answer to. The layout, the pages, the path
 * and slug rules and Next's own `notFound` and `redirect` are the real ones.
 */

type Read = { status: number; reason?: string } | { data: unknown };

let user: { id: string } | null = null;
let read: Read = { status: 404 };
const asked: string[] = [];

// Next's bundler hands server code this build of `next/navigation`; plain
// Node, even under the react-server condition, would load the client one.
const { notFound, redirect } =
  await import("next/dist/client/components/navigation.react-server.js");
mock.module("next/navigation", { namedExports: { notFound, redirect } });
mock.module("@/server/auth/session", {
  namedExports: {
    getAuthUser: async () => {
      asked.push("session");
      return user;
    },
    getNavigationAccount: async () => null,
  },
});
mock.module("@/server/api/api-server", {
  namedExports: {
    serverApi: {
      get: async (path: string) => {
        asked.push(`read ${path}`);
        if ("status" in read)
          throw new ApiError(
            "refused",
            "refused",
            read.status,
            read.reason ? { reason: read.reason } : {},
          );
        return read.data;
      },
    },
    settleServer: async (call: Promise<unknown>) => {
      try {
        return { data: await call, error: null };
      } catch (error) {
        return { data: null, error };
      }
    },
  },
});
// What the store route draws is tested where it is drawn; here only which
// one it chose matters.
mock.module("@/features/arcade/components/store/store-page", {
  namedExports: { ArcadeStorePage: function ArcadeStorePage() {} },
});
mock.module("@/features/arcade/components/store/directory", {
  namedExports: { arcadeColumnClass: "" },
});
mock.module("@/components/ui/server-read-error", {
  namedExports: { ServerReadError: function ServerReadError() {} },
});

const { default: TestLayout } =
  await import("@/app/[lang]/(player)/developers/applications/[id]/arcade/test/[releaseId]/layout");
const { default: OverrideLayout } =
  await import("@/app/[lang]/(player)/developers/applications/[id]/arcade/override/play/layout");
const { readOverrideUnpinned } =
  await import("@/features/arcade/components/player/player-page");
const store = await import("@/app/[lang]/(platform)/arcade/[slug]/page");

type Outcome = { thrown?: string; drew?: unknown; asked: string[] };

/** The components an element tree names, outermost first. */
function components(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(components);
  if (!node || typeof node !== "object" || !("type" in node)) return [];
  const { type, props } = node as {
    type: unknown;
    props?: { children?: unknown };
  };
  const own = typeof type === "function" ? [type.name] : [];
  return [...own, ...components(props?.children)];
}

/** What a route did: what it threw (Next's digest) or drew, and in what order it asked. */
async function outcome(run: () => unknown): Promise<Outcome> {
  asked.length = 0;
  try {
    const drawn = await run();
    const drew =
      drawn && typeof drawn === "object" && "type" in drawn
        ? components(drawn)
        : drawn;
    return { drew, asked: [...asked] };
  } catch (error) {
    return {
      thrown: (error as { digest?: string }).digest ?? String(error),
      asked: [...asked],
    };
  }
}

const APP = "0f1e2d3c-4b5a-4968-8776-655443322110";
const RELEASE = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";

function test(id = APP) {
  return outcome(() =>
    TestLayout({
      children: "the page",
      params: Promise.resolve({ lang: "pt-BR", id, releaseId: RELEASE }),
    }),
  );
}

function override(id = APP) {
  return outcome(() =>
    OverrideLayout({
      children: "the page",
      params: Promise.resolve({ lang: "pt-BR", id }),
    }),
  );
}

/** Why the development URL's page would say it has no policy. */
function unpinnedWhy() {
  return outcome(() => readOverrideUnpinned(APP));
}

function storePage(slug: string) {
  return outcome(() =>
    store.default({ params: Promise.resolve({ lang: "pt-BR", slug }) }),
  );
}

function storeMetadata(slug: string) {
  return outcome(() =>
    store.generateMetadata({
      params: Promise.resolve({ lang: "pt-BR", slug }),
    }),
  );
}

const answers: Record<string, Outcome> = {};

user = { id: "00000000-0000-4000-8000-000000000002" };
read = { status: 404 };
answers["test: another account's app"] = await test();
read = { status: 403 };
answers["test: an app the reader may not see"] = await test();
read = { status: 500 };
answers["test: the API failed"] = await test();
read = { data: { data: { name: "Neon Run", icon_url: null } } };
answers["test: the owner"] = await test();
answers["test: an id outside the pattern"] = await test("NOT-AN-ID");
user = null;
answers["test: no session"] = await test();

user = { id: "00000000-0000-4000-8000-000000000002" };
read = { status: 404 };
answers["override: another account's app"] = await override();
read = { status: 403 };
answers["override: an app the reader may not see"] = await override();
read = { status: 500 };
answers["override: the API failed"] = await override();
read = { data: { data: { name: "Neon Run", icon_url: null } } };
answers["override: the owner"] = await override();
answers["override: an id outside the pattern"] = await override("NOT-AN-ID");
user = null;
answers["override: no session"] = await override();

const saved = {
  url: "http://localhost:5173/",
  origin: "http://localhost:5173",
  host: "localhost:5173",
  loopback: true,
  release_id: RELEASE,
  release_number: 2,
  set_at: "2026-10-14T12:00:00Z",
  expires_at: "2026-10-15T12:00:00Z",
  expired: false,
  ready: true,
  blocked_reason: null,
  changes_left: 19,
};
read = { data: { data: { override: null } } };
answers["unpinned: none saved"] = await unpinnedWhy();
read = {
  data: {
    data: {
      override: {
        ...saved,
        expired: true,
        ready: false,
        blocked_reason: "override_expired",
      },
    },
  },
};
answers["unpinned: expired"] = await unpinnedWhy();
read = {
  data: {
    data: {
      override: { ...saved, ready: false, blocked_reason: "listing_not_found" },
    },
  },
};
answers["unpinned: blocked"] = await unpinnedWhy();
read = { data: { data: { override: saved } } };
answers["unpinned: it would open"] = await unpinnedWhy();
read = { status: 403, reason: "mfa_required" };
answers["unpinned: the session owes its code"] = await unpinnedWhy();
read = { status: 500 };
answers["unpinned: the read failed"] = await unpinnedWhy();

for (const slug of ["Neon-Run", "x", "foo.bar", "neon-"]) {
  read = { data: { data: { name: "Neon Run" } } };
  answers[`store: ${slug}`] = await storePage(slug);
  answers[`store metadata: ${slug}`] = await storeMetadata(slug);
}
read = { status: 404 };
answers["store: a game that is not listed"] = await storePage("neon-run");
read = { status: 500 };
answers["store: the API failed"] = await storePage("neon-run");
read = { data: { data: { name: "Neon Run" } } };
answers["store: a listed game"] = await storePage("neon-run");

console.log(JSON.stringify({ app: APP, release: RELEASE, answers }));

import type {
  BlockOf,
  BlockType,
} from "@/features/profile/layout/layout-blocks";
import type { SocialEntry } from "@/features/activity/types";
import type { ScreenshotRecord } from "@/features/activity/content-types";
import type { ListPreview } from "@/features/lists/lists-types";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import type { ProfileLevel } from "@/features/profile/profile-level";
import type {
  ProfileLibraryRecord,
  ProfileResponse,
  ProfileSummary,
  ProfileWallet,
  PublicProfile,
} from "@/features/profile/profile-types";
import type { ProfileSocial } from "@/features/profile/profile-social-types";
import type { Game } from "@/integrations/igdb/igdb";

/**
 * What each block reads, said once.
 *
 * A block's data is described as the GET requests it needs and a step that
 * turns their answers into what its view draws. Nothing here fetches: the
 * public profile runs the requests through `serverApi` (deduplicated per
 * render with React's `cache`), and the Studio runs the same ones through the
 * browser's `api.get` (deduplicated while in flight). Both call the same
 * `shape`, so the canvas and the published page cannot disagree about what a
 * block shows.
 *
 * `shape` answers null when there is nothing to draw: no games, no showcase,
 * an empty text. The public page then draws nothing in that place and the
 * editor draws its own placeholder; that null is the one "empty" signal.
 *
 * Every read is one the page already used, made as the viewer, so a block
 * shows a visitor exactly what the profile's own pages would.
 */

/** A GET the block needs: on the API (`/api/v1` + path) or on the site. */
export type BlockRequest = {
  path: string;
  /** `site` is a route outside `/api/v1`, read with the session cookie. */
  base: "v1" | "site";
  /** A failure leaves this answer null instead of failing the block. */
  optional?: boolean;
};

/** Everything about the profile that is read once and shared by its blocks. */
export type ProfileBundle = {
  profile: PublicProfile;
  summary: ProfileSummary;
  social: ProfileSocial["data"];
  standing: ProfileLevel | null;
  /** Minerals held, for the wallet shortcut. */
  mineralCount: number;
  viewerId: string | null;
  isOwner: boolean;
  viewerBlocked: boolean;
  blockedByTarget: boolean;
  /** Either side blocked the other: only the header is shown. */
  interactionBlocked: boolean;
  /**
   * Drawn inside Profile Studio. The owner's ways into their settings and
   * into the studio itself are left out of the header there: the editor is
   * where they already are, and the link would leave it.
   */
  inStudio?: boolean;
};

/** The reads behind a ProfileBundle, by name. */
export function profileBundleRequests(
  username: string,
): Record<"profile" | "summary" | "social" | "minerals", BlockRequest> {
  const base = `/profiles/${encodeURIComponent(username)}`;
  return {
    profile: { path: base, base: "v1" },
    summary: { path: `${base}/summary`, base: "v1" },
    social: { path: `${base}/social`, base: "v1" },
    minerals: { path: `${base}/minerals`, base: "v1" },
  };
}

export function shapeProfileBundle(
  answers: {
    profile: ProfileResponse;
    summary: { data: ProfileSummary };
    social: ProfileSocial;
    minerals: ProfileWallet;
  },
  viewerId: string | null,
): ProfileBundle {
  const profile = answers.profile.data;
  const blockState = answers.social.data.block_state;
  return {
    profile,
    summary: answers.summary.data,
    social: answers.social.data,
    standing: answers.minerals.standing,
    mineralCount: answers.minerals.data.reduce(
      (sum, held) => sum + held.amount,
      0,
    ),
    viewerId,
    isOwner: viewerId === profile.id,
    viewerBlocked: blockState.viewer_blocked,
    blockedByTarget: blockState.blocked_by_target,
    interactionBlocked:
      blockState.viewer_blocked || blockState.blocked_by_target,
  };
}

/** The fields a game card draws, and nothing else the catalogue carries. */
export type BlockGame = Pick<
  Game,
  | "id"
  | "slug"
  | "name"
  | "coverUrl"
  | "releaseYear"
  | "genres"
  | "publishers"
  | "developers"
>;

export type BlockGameState = Pick<
  ProfileLibraryRecord,
  | "status"
  | "playing"
  | "backlog"
  | "wishlist"
  | "liked"
  | "quick_rating"
  | "custom_cover_url"
>;

export type GamesBlockData = {
  games: { game: BlockGame; state: BlockGameState | null }[];
  /** The owner's own shelf: the cards' quick actions work. */
  editable: boolean;
};

/** What each type's view receives once its data has been shaped. */
export type BlockDataMap = {
  identity: true;
  shortcuts: true;
  social: true;
  stats: true;
  showcase: string;
  games: GamesBlockData;
  reviews: SocialEntry[];
  activity: SocialEntry[];
  lists: ListPreview[];
  screenshots: ScreenshotPreview[];
  image: ScreenshotRecord;
  comments: true;
  text: string;
  heading: string;
  divider: true;
  spacer: true;
};

export type BlockData<T extends BlockType> = BlockDataMap[T];

type Answers = Record<string, unknown>;

type BlockLoader<T extends BlockType> = {
  requests: (
    block: BlockOf<T>,
    bundle: ProfileBundle,
  ) => Record<string, BlockRequest>;
  shape: (
    block: BlockOf<T>,
    answers: Answers,
    bundle: ProfileBundle,
  ) => BlockDataMap[T] | null;
};

const none = () => ({});
const always = () => true as const;

const profilePath = (bundle: ProfileBundle) =>
  `/profiles/${encodeURIComponent(bundle.profile.username)}`;

function socialLinksOf(profile: PublicProfile) {
  return Boolean(
    profile.youtube_username ||
    profile.instagram_username ||
    profile.twitter_username ||
    profile.twitch_username ||
    profile.steam_id,
  );
}

/** Which library rows a games block reads, as the library route's filters. */
const LIBRARY_FILTER: Record<
  Exclude<BlockOf<"games">["config"]["source"], "selected">,
  string
> = {
  recent: "",
  rated: "&sort=rating",
  playing: "&playing=1",
  completed: "&status=COMPLETED",
  backlog: "&backlog=1",
  wishlist: "&wishlist=1",
  liked: "&liked=1",
};

/**
 * Whether the viewer sees the owner's custom covers: always on their own
 * profile, and on somebody else's only when the viewer chose to see creators'
 * covers everywhere. The same rule the profile and the showcase follow.
 */
function viewerCoverRequest(
  bundle: ProfileBundle,
): Record<string, BlockRequest> {
  return bundle.viewerId && !bundle.isOwner
    ? { viewer: { path: "/profile", base: "v1", optional: true } }
    : {};
}

function pickGame(game: Game | BlockGame): BlockGame {
  return {
    id: game.id,
    slug: game.slug,
    name: game.name,
    coverUrl: game.coverUrl,
    releaseYear: game.releaseYear,
    genres: game.genres ?? [],
    publishers: game.publishers,
    developers: game.developers,
  };
}

export const BLOCK_DATA: { [T in BlockType]: BlockLoader<T> } = {
  identity: { requests: none, shape: always },
  shortcuts: { requests: none, shape: always },
  stats: { requests: none, shape: always },
  social: {
    requests: none,
    shape: (_block, _answers, bundle) =>
      socialLinksOf(bundle.profile) ? true : null,
  },
  showcase: {
    requests: none,
    shape: (_block, _answers, bundle) => bundle.profile.drawer?.trim() || null,
  },
  comments: { requests: none, shape: always },
  text: {
    requests: none,
    shape: (block) => (block.config.body.trim() ? block.config.body : null),
  },
  heading: {
    requests: none,
    shape: (block) => block.config.text.trim() || null,
  },
  divider: { requests: none, shape: always },
  spacer: { requests: none, shape: always },
  games: {
    requests: (block, bundle): Record<string, BlockRequest> => {
      const { source, count, slugs } = block.config;
      if (source === "selected") {
        const picked = slugs.slice(0, count);
        if (!picked.length) return {};
        const query = new URLSearchParams({
          slugs: picked.join(","),
          coverOwner: bundle.profile.id,
        });
        return { games: { path: `/api/igdb/games?${query}`, base: "site" } };
      }
      return {
        library: {
          path: `${profilePath(bundle)}/library?limit=${count}${LIBRARY_FILTER[source]}&games=1`,
          base: "v1",
        },
        ...viewerCoverRequest(bundle),
      };
    },
    shape: (block, answers, bundle) => {
      const { source, count, slugs } = block.config;
      if (source === "selected") {
        const found = (answers.games as { results?: Game[] } | null)?.results;
        const bySlug = new Map((found ?? []).map((game) => [game.slug, game]));
        const games = slugs
          .slice(0, count)
          .map((slug) => bySlug.get(slug))
          .filter((game): game is Game => Boolean(game))
          .map((game) => ({ game: pickGame(game), state: null }));
        return games.length ? { games, editable: false } : null;
      }
      const library = answers.library as {
        data: ProfileLibraryRecord[];
        games?: Game[];
      } | null;
      const viewer = answers.viewer as {
        data?: { custom_cover_scope?: string };
      } | null;
      const showCreatorCovers =
        bundle.isOwner || viewer?.data?.custom_cover_scope === "EVERYONE";
      const byId = new Map(
        (library?.games ?? []).map((game) => [game.id, game]),
      );
      const games = (library?.data ?? [])
        // Rated sorts unrated games last; they are not "top rated" at all.
        .filter((record) => source !== "rated" || record.quick_rating !== null)
        .flatMap((record) => {
          const game = byId.get(record.igdb_id);
          return game
            ? [
                {
                  game: pickGame(game),
                  state: {
                    status: record.status,
                    playing: record.playing,
                    backlog: record.backlog,
                    wishlist: record.wishlist,
                    liked: record.liked,
                    quick_rating: record.quick_rating,
                    custom_cover_url: showCreatorCovers
                      ? record.custom_cover_url
                      : null,
                  },
                },
              ]
            : [];
        });
      return games.length ? { games, editable: bundle.isOwner } : null;
    },
  },
  reviews: {
    requests: (block, bundle) => {
      const kinds = {
        reviews: "review",
        journal: "diary",
        both: "review,diary",
      }[block.config.kinds];
      return {
        entries: {
          path: `/activity?profile=${bundle.profile.id}&limit=${block.config.count}&kinds=${kinds}`,
          base: "v1",
        },
      };
    },
    shape: (_block, answers) => {
      const entries = (answers.entries as { data: SocialEntry[] } | null)?.data;
      return entries?.length ? entries : null;
    },
  },
  activity: {
    // The same question the profile always asked: `getActivity` with a
    // profile and a limit, in that order, so the default layout's read is the
    // one the old page made.
    requests: (block, bundle) => ({
      entries: {
        path: `/activity?profile=${bundle.profile.id}&limit=${block.config.count}`,
        base: "v1",
      },
    }),
    shape: (_block, answers) => {
      const entries = (answers.entries as { data: SocialEntry[] } | null)?.data;
      return entries?.length ? entries : null;
    },
  },
  lists: {
    requests: (block, bundle) => {
      const { mode, sort, folder, count } = block.config;
      const query = new URLSearchParams({
        visibility: "PUBLIC",
        limit: String(count),
      });
      if (mode !== "ALL") query.set("mode", mode);
      if (sort !== "recent") query.set("sort", sort);
      if (folder) query.set("folder", folder);
      return {
        lists: { path: `${profilePath(bundle)}/lists?${query}`, base: "v1" },
      };
    },
    shape: (_block, answers) => {
      const lists = (answers.lists as { data: ListPreview[] } | null)?.data;
      return lists?.length ? lists : null;
    },
  },
  screenshots: {
    requests: (block, bundle) => ({
      shots: {
        path: `${profilePath(bundle)}/screenshots?spoilers=${block.config.spoilers}`,
        base: "v1",
      },
    }),
    shape: (block, answers) => {
      const shots = (answers.shots as { data: ScreenshotPreview[] } | null)
        ?.data;
      return shots?.length ? shots.slice(0, block.config.count) : null;
    },
  },
  image: {
    requests: (block): Record<string, BlockRequest> =>
      block.config.screenshot
        ? {
            shot: {
              path: `/screenshots/${encodeURIComponent(block.config.screenshot)}`,
              base: "v1",
              // A deleted or hidden capture is a block with nothing to show,
              // not a profile that fails to draw.
              optional: true,
            },
          }
        : {},
    shape: (_block, answers, bundle) => {
      const shot = (answers.shot as { data: ScreenshotRecord } | null)?.data;
      // Only the owner's own captures: a reference to anybody else's
      // resolves to nothing, whatever the document says.
      return shot?.image_url && shot.profile_id === bundle.profile.id
        ? shot
        : null;
    },
  },
};

export function blockRequests<T extends BlockType>(
  block: BlockOf<T>,
  bundle: ProfileBundle,
): Record<string, BlockRequest> {
  return (BLOCK_DATA[block.type as T] as BlockLoader<T>).requests(
    block,
    bundle,
  );
}

export function shapeBlockData<T extends BlockType>(
  block: BlockOf<T>,
  answers: Answers,
  bundle: ProfileBundle,
): BlockDataMap[T] | null {
  return (BLOCK_DATA[block.type as T] as BlockLoader<T>).shape(
    block,
    answers,
    bundle,
  );
}

/** A stable key for one request, for deduplication across blocks. */
export function requestKey(request: BlockRequest) {
  return `${request.base}:${request.path}`;
}

/**
 * Reads every request of a block through `read` and shapes the answers.
 * `read` is where the server and the browser differ; this is where they
 * agree. An optional request that fails becomes null; any other failure is
 * thrown for the caller to show.
 */
export async function loadBlockData<T extends BlockType>(
  block: BlockOf<T>,
  bundle: ProfileBundle,
  read: (request: BlockRequest) => Promise<unknown>,
): Promise<BlockDataMap[T] | null> {
  const requests = Object.entries(blockRequests(block, bundle));
  const answers = Object.fromEntries(
    await Promise.all(
      requests.map(async ([name, request]) => {
        try {
          return [name, await read(request)] as const;
        } catch (error) {
          if (request.optional) return [name, null] as const;
          throw error;
        }
      }),
    ),
  );
  return shapeBlockData(block, answers, bundle);
}

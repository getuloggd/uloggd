import type {
  BlockOf,
  BlockType,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  imageSourceKey,
  type ImageSource,
  type LayoutBackground,
} from "@/features/profile/layout/profile-layout";
import { getMediaUrl } from "@/features/media/media-url";
import { slugTitle } from "@/shared/utils/slug-title";
import type { SocialEntry } from "@/features/activity/types";
import type { ScreenshotRecord } from "@/features/activity/content-types";
import type { ListPreview } from "@/features/lists/lists-types";
import type {
  ScreenshotGallery,
  ScreenshotPreview,
} from "@/features/screenshots/screenshot-types";
import type {
  ProfileLibraryRecord,
  ProfileResponse,
  ProfileSummary,
  ProfileWallet,
  PublicProfile,
} from "@/features/profile/profile-types";
import type { ProfileSocial } from "@/features/profile/profile-social-types";
import type { Game } from "@/integrations/igdb/igdb";
import type { ProfileBadgesAnswer } from "@/features/badges/badge-types";
import { badgeEntries, type BadgeEntry } from "@/features/badges/badge-view";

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
  /**
   * The layout media the document may name, by public id, already resolved
   * to URLs: the public layout read answers them beside the document (only
   * the ids the published document names), and the editor fills them from
   * the owner's own media list. A `media` source not here resolves to
   * nothing, as a screenshot that is gone does.
   */
  layoutMedia?: LayoutMediaMap;
};

/** One of the owner's layout media, as the read answers it. */
export type LayoutMediaAsset = {
  url: string;
  width: number;
  height: number;
};

export type LayoutMediaMap = Readonly<Record<string, LayoutMediaAsset>>;

/**
 * An image source turned into something to draw. `href` is where the image
 * leads when it is a page of the site (a screenshot's page, a game's), as a
 * path without the locale; `veiled` is a screenshot that is a spoiler or
 * sensitive, drawn blurred as the profile's galleries draw it.
 */
export type ResolvedImage = {
  source: ImageSource;
  url: string;
  width: number | null;
  height: number | null;
  /** The owner's own words first, then what the source knows (a game's name). */
  alt: string;
  href: string | null;
  veiled: boolean;
  /** Marked sensitive by its owner (and not a spoiler), for the veil's words. */
  sensitive: boolean;
};

/** A resolved picture's own size, when its source knows it, for its proportions. */
export function naturalSize(image: {
  width: number | null;
  height: number | null;
}): { width: number; height: number } | null {
  return image.width && image.height && image.width > 0 && image.height > 0
    ? { width: image.width, height: image.height }
    : null;
}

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

/**
 * The fields a game card draws, and nothing else the catalogue carries. The
 * credited company's slug too (`primaryCompany`): without it the studio
 * under each cover was the one word of the card that led nowhere (the
 * owner, 2026-10-21: "no jogos recentes nem o nome da compania embaixo e
 * clicavel").
 */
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
  | "primaryCompany"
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

/**
 * An item of the gallery block with what its caption says, from the same
 * answer as the item: its game's name in the catalogue (null when the
 * catalogue has none, or the answer is from a replica on the build before
 * games were named: the block names it from its slug), its likes, whether
 * the reader is one of them, and its replies.
 */
export type GalleryBlockItem = ScreenshotPreview & {
  game_name: string | null;
  like_count: number;
  liked_by_viewer: boolean;
  comment_count: number;
};

/** `/profiles/{username}/stats/days`: only the days with something in them. */
export type ActivityDaysAnswer = {
  /** The window's first and last day (today), as YYYY-MM-DD. */
  from: string;
  to: string;
  days: { day: string; sessions: number; reviews: number; shots: number }[];
};

/** `/profiles/{username}/stats/genres`, most games first. */
export type TopGenresAnswer = {
  genres: { name: string; games: number; minutes: number }[];
  /** Games counted, what each genre's share is out of. */
  games: number;
};

/** One day of the activity map, the empty ones included. */
export type HeatmapDay = {
  /** YYYY-MM-DD. */
  day: string;
  count: number;
  sessions: number;
  reviews: number;
  shots: number;
};

export type HeatmapBlockData = {
  /** Every day of the window, oldest first. */
  days: HeatmapDay[];
  /** Everything counted, and on how many days. */
  total: number;
  active: number;
  /** The busiest day's count, what the shades are relative to. */
  max: number;
};

export type GenresBlockData = TopGenresAnswer;

/**
 * The badge block: the latest badges earned, as many as it shows, and how
 * many there are in all for its link. A badge moderation hid is not on the
 * profile, not even for its owner (the badges page tells them). The mission
 * streak is the header's (`IdentityAchievements`), not the block's.
 */
export type BadgesBlockData = {
  badges: BadgeEntry[];
  total: number;
};

/** How many badges the header's strip shows at most. */
export const HEADER_BADGES = 5;

/**
 * The header's achievements strip: the latest badges (none moderation hid)
 * and the mission streak, when its owner shows it and it has ever begun.
 * Every profile has the header, so this is where the streak always is.
 */
export type IdentityAchievements = {
  badges: BadgeEntry[];
  streak: { current: number; best: number } | null;
};

const DAY_MS = 86_400_000;

/** A YYYY-MM-DD date as a UTC midnight, for counting whole days. */
export function dayTime(day: string) {
  return Date.parse(`${day}T00:00:00Z`);
}

/**
 * The window the answer covers, one entry per day with zeros where nothing
 * happened, so the map can draw every day without knowing the calendar.
 */
export function heatmapDays(answer: ActivityDaysAnswer): HeatmapBlockData {
  const byDay = new Map(answer.days.map((row) => [row.day, row]));
  const days: HeatmapDay[] = [];
  const last = dayTime(answer.to);
  for (let time = dayTime(answer.from); time <= last; time += DAY_MS) {
    const day = new Date(time).toISOString().slice(0, 10);
    const row = byDay.get(day);
    const sessions = row?.sessions ?? 0;
    const reviews = row?.reviews ?? 0;
    const shots = row?.shots ?? 0;
    days.push({
      day,
      count: sessions + reviews + shots,
      sessions,
      reviews,
      shots,
    });
  }
  return {
    days,
    total: days.reduce((sum, one) => sum + one.count, 0),
    active: days.filter((one) => one.count > 0).length,
    max: Math.max(0, ...days.map((one) => one.count)),
  };
}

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
  screenshots: GalleryBlockItem[];
  image: ResolvedImage;
  comments: true;
  heatmap: HeatmapBlockData;
  genres: GenresBlockData;
  badges: BadgesBlockData;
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

/**
 * The read behind an image source, or null when none is needed: a layout
 * media is answered with the layout itself (`bundle.layoutMedia`), a
 * screenshot is its own record, a cover is the catalogue's game. Both reads
 * are optional: a deleted shot or an unknown slug is an image with nothing
 * to show, not a profile that fails to draw.
 */
export function imageSourceRequest(
  source: ImageSource | null,
  bundle: ProfileBundle,
): BlockRequest | null {
  if (!source || source.kind === "media") return null;
  if (source.kind === "screenshot")
    return {
      path: `/screenshots/${encodeURIComponent(source.id)}`,
      base: "v1",
      optional: true,
    };
  const query = new URLSearchParams({
    slugs: source.slug,
    coverOwner: bundle.profile.id,
  });
  return { path: `/api/igdb/games?${query}`, base: "site", optional: true };
}

/**
 * The source's answer as an image, or null. Only the owner's own shots
 * and the owner's own media: a reference to anybody else's resolves to
 * nothing, whatever the document says. The Studio offers shots alone, but a
 * document written through the API can name a clip: its picture is the
 * poster, and it leads to the clip's page.
 */
export function shapeImageSource(
  source: ImageSource | null,
  answer: unknown,
  bundle: ProfileBundle,
  alt = "",
): ResolvedImage | null {
  if (!source) return null;
  if (source.kind === "media") {
    const asset = bundle.layoutMedia?.[source.id];
    return asset
      ? {
          source,
          url: asset.url,
          width: asset.width,
          height: asset.height,
          alt,
          href: null,
          veiled: false,
          sensitive: false,
        }
      : null;
  }
  if (source.kind === "screenshot") {
    const shot = (answer as { data?: ScreenshotRecord } | null)?.data;
    if (!shot?.image_url || shot.profile_id !== bundle.profile.id) return null;
    return {
      source,
      url: getMediaUrl(shot.image_url),
      width: shot.width || null,
      height: shot.height || null,
      // A spoiler's description is the spoiler: it stays on the shot's
      // page, behind its cover, and never becomes the picture's alt text.
      // Otherwise its words as the API read them on the server, since this
      // runs in the Studio's browser too, where Markdown is not read; an
      // answer without them (a replica on the build before) gives the game.
      alt:
        alt ||
        (!shot.contains_spoilers && shot.description_text) ||
        slugTitle(shot.game_slug),
      href: `/${shot.kind === "clip" ? "clip" : "shot"}/${shot.public_id}`,
      veiled: Boolean(shot.contains_spoilers || shot.sensitive),
      sensitive: Boolean(!shot.contains_spoilers && shot.sensitive),
    };
  }
  const games = (answer as { results?: Game[] } | null)?.results;
  const game = games?.find((candidate) => candidate.slug === source.slug);
  if (!game?.coverUrl) return null;
  return {
    source,
    url: game.coverUrl,
    width: null,
    height: null,
    alt: alt || game.name,
    href: `/game/${encodeURIComponent(game.slug)}`,
    veiled: false,
    sensitive: false,
  };
}

/**
 * `/profiles/{username}/badges`, read as the viewer. Optional: a replica
 * still on the build before badges answers 404, and what reads it then
 * draws without the badges rather than failing the profile. The badge
 * block and the header ask the same request, so a page asks it once.
 */
export function badgesRequest(bundle: ProfileBundle): BlockRequest {
  return { path: `${profilePath(bundle)}/badges`, base: "v1", optional: true };
}

/** The badges a profile shows, newest first: none moderation hid. */
function shownBadges(answer: unknown): BadgeEntry[] {
  const data = (answer as { data?: ProfileBadgesAnswer } | null)?.data;
  return data?.earned
    ? badgeEntries(data).earned.filter((entry) => !entry.hidden)
    : [];
}

/**
 * The read behind the header's strip, or none when either side blocked the
 * other: the header then tells nothing more about the account.
 */
export function achievementsRequest(
  bundle: ProfileBundle,
): BlockRequest | null {
  return bundle.interactionBlocked ? null : badgesRequest(bundle);
}

/**
 * The header's strip from the badges answer (null when that read failed)
 * and the streak the profile read carried, or null when it has nothing:
 * the header then draws no strip at all.
 */
export function shapeAchievements(
  answer: unknown,
  bundle: ProfileBundle,
): IdentityAchievements | null {
  if (bundle.interactionBlocked) return null;
  const badges = shownBadges(answer).slice(0, HEADER_BADGES);
  // Null from a profile that hides it or a reader who may not see it,
  // absent from a replica on the build before 0161, and a best of 0 has
  // never begun.
  const streak = bundle.profile.mission_streak ?? null;
  const shown = streak && streak.best > 0 ? streak : null;
  return badges.length || shown ? { badges, streak: shown } : null;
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
    // A catalogue answer from a replica on the build before it has none:
    // the card prints the company without its link then.
    primaryCompany: game.primaryCompany ?? null,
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
      const answer = answers.shots as
        | ({ data: ScreenshotPreview[] } & Partial<
            Pick<ScreenshotGallery, "games" | "likes" | "comments">
          >)
        | null;
      if (!answer?.data?.length) return null;
      const shots = answer.data;
      // The gallery answers the names, the likes and the replies beside the
      // rows, as the Galeria's tiles read them.
      const names = new Map(
        (answer.games ?? []).map((game) => [
          Number(game.igdb_id),
          game.name ?? null,
        ]),
      );
      const likes = new Map(
        (answer.likes ?? []).map((row) => [row.content_id, row]),
      );
      const comments = new Map(
        (answer.comments ?? []).map((row) => [
          row.content_id,
          Number(row.comment_count),
        ]),
      );
      return shots.slice(0, block.config.count).map((shot) => ({
        ...shot,
        game_name: names.get(Number(shot.igdb_id)) ?? null,
        like_count: Number(likes.get(shot.id)?.like_count ?? 0),
        liked_by_viewer: Boolean(likes.get(shot.id)?.liked_by_viewer),
        comment_count: comments.get(shot.id) ?? 0,
      }));
    },
  },
  // Both read their aggregates through the stats' own routes, as the
  // caller, so a block shows a visitor exactly what the stats page would.
  heatmap: {
    requests: (block, bundle) => ({
      days: {
        path: `${profilePath(bundle)}/stats/days?days=${block.config.days}`,
        base: "v1",
      },
    }),
    shape: (_block, answers) => {
      const answer = (answers.days as { data?: ActivityDaysAnswer } | null)
        ?.data;
      if (!answer?.from || !answer.to) return null;
      const data = heatmapDays(answer);
      return data.total > 0 ? data : null;
    },
  },
  genres: {
    requests: (block, bundle) => ({
      genres: {
        path: `${profilePath(bundle)}/stats/genres?limit=${block.config.count}`,
        base: "v1",
      },
    }),
    shape: (block, answers) => {
      const answer = (answers.genres as { data?: TopGenresAnswer } | null)
        ?.data;
      if (!answer?.genres?.length) return null;
      return {
        genres: answer.genres.slice(0, block.config.count),
        games: answer.games,
      };
    },
  },
  // A replica still on the build before badges answers 404, and the block
  // then draws nothing rather than failing the profile.
  badges: {
    requests: (_block, bundle) => ({ badges: badgesRequest(bundle) }),
    shape: (block, answers) => {
      const shown = shownBadges(answers.badges);
      return shown.length
        ? { badges: shown.slice(0, block.config.count), total: shown.length }
        : null;
    },
  },
  image: {
    requests: (block, bundle): Record<string, BlockRequest> => {
      const request = imageSourceRequest(block.config.source, bundle);
      return request ? { source: request } : {};
    },
    shape: (block, answers, bundle) =>
      shapeImageSource(
        block.config.source,
        answers.source,
        bundle,
        block.config.alt,
      ),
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
  const answers = await readAll(blockRequests(block, bundle), read);
  return shapeBlockData(block, answers, bundle);
}

async function readAll(
  requests: Record<string, BlockRequest>,
  read: (request: BlockRequest) => Promise<unknown>,
): Promise<Answers> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(requests).map(async ([name, request]) => {
        try {
          return [name, await read(request)] as const;
        } catch (error) {
          if (request.optional) return [name, null] as const;
          throw error;
        }
      }),
    ),
  );
}

/**
 * Every background of a document (each section's and each block's), with
 * the key its image is resolved under.
 */
export function layoutBackgrounds(
  layout: ProfileLayout,
): { key: string; background: LayoutBackground }[] {
  const found: { key: string; background: LayoutBackground }[] = [];
  const add = (background: LayoutBackground | null) => {
    if (background?.media)
      found.push({ key: imageSourceKey(background.media), background });
  };
  for (const section of layout.sections) {
    add(section.background);
    for (const column of section.columns)
      for (const block of column.blocks) add(block.style.background);
  }
  return found;
}

/**
 * The images behind the document's backgrounds, resolved once for the whole
 * page and keyed by `imageSourceKey`, so the frames (which cannot wait on a
 * read of their own without holding back what they frame) draw them from
 * the map. A background the read cannot resolve is left out and the frame
 * draws nothing behind its content.
 */
export async function resolveLayoutBackgrounds(
  layout: ProfileLayout,
  bundle: ProfileBundle,
  read: (request: BlockRequest) => Promise<unknown>,
): Promise<Map<string, ResolvedImage>> {
  const sources = new Map<string, ImageSource>();
  for (const { key, background } of layoutBackgrounds(layout))
    if (background.media) sources.set(key, background.media);
  const resolved = new Map<string, ResolvedImage>();
  await Promise.all(
    [...sources].map(async ([key, source]) => {
      const request = imageSourceRequest(source, bundle);
      let answer: unknown = null;
      if (request)
        try {
          answer = await read(request);
        } catch {
          answer = null;
        }
      const image = shapeImageSource(source, answer, bundle);
      // A spoiler is veiled where it is a picture; as a background it would
      // be a blur behind the owner's words, so it is simply not drawn.
      if (image && !image.veiled) resolved.set(key, image);
    }),
  );
  return resolved;
}

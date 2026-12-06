import type { ProfileLevel } from "@/features/profile/profile-level";
import type { ProfileJoin } from "@/features/profile/profile-join";
import type { SocialEntry } from "@/features/activity/types";
import type { JournalImage } from "@/features/journal/journal-images";
import type { TierlistData } from "@/features/tierlists/tierlists";
import type { ListKind, TierShape } from "@/features/lists/lists-types";
import type {
  ListRole,
  ListViewerInvitation,
} from "@/features/lists/list-invitations";

import type { Visibility } from "@/features/privacy/visibility";
export type { Visibility };
import type { CommentScope } from "@/features/privacy/comment-scope";
import type {
  ClipVideo,
  ScreenshotKind,
} from "@/features/screenshots/screenshot-types";
export type { CommentScope };
export type ContentAuthor = ProfileJoin & {
  content_comment_scope: CommentScope;
};
export type ContentRecord = {
  id: string;
  public_id: string;
  profile_id: string;
  igdb_id: number;
  game_slug: string;
  created_at: string;
  updated_at: string;
  profiles: ContentAuthor;
  visibility: Visibility;
  comments_scope: CommentScope;
  contains_spoilers: boolean;
};
export type ReviewRecord = ContentRecord & {
  rating: number | null;
  rating_mode: NonNullable<SocialEntry["ratingMode"]> | null;
  recommended: boolean | null;
  title: string | null;
  aspect_ratings: SocialEntry["aspects"];
  mastered: boolean;
  replay: boolean;
  platform: string | null;
  started_on: string | null;
  finished_on: string | null;
  content: string | null;
  journey_id: string | null;
  journeys: { title: string; public_id: string } | null;
};
export type DiaryRecord = ContentRecord & {
  played_on: string;
  ended_on: string | null;
  started_at: string | null;
  minutes: number | null;
  note: string | null;
  marks_start: boolean;
  marks_finish: boolean;
  sensitive: boolean;
  journey_id: string | null;
  journeys: { title: string; public_id: string } | null;
};
export type ScreenshotRecord = ContentRecord & {
  image_url: string | null;
  /** The WebP for grids and cards, or null when there is none: use image_url. */
  thumbnail_url: string | null;
  thumbnail_width: number | null;
  thumbnail_height: number | null;
  description: string | null;
  /**
   * The description's words as plain text, or null when it has none. Only
   * in `GET /api/v1/screenshots/{id}`, and absent from a replica on the
   * build before it: read a missing one as null.
   */
  description_text?: string | null;
  sensitive: boolean;
  width: number;
  height: number;
  deleted_at: string | null;
  /**
   * Shot or clip; for a clip `image_url` is the poster and the video fields
   * are set. Absent from a replica on the build before clips: a shot then.
   */
  kind?: ScreenshotKind;
} & Partial<ClipVideo>;
export type JourneyRecord = Pick<
  ContentRecord,
  | "id"
  | "public_id"
  | "profile_id"
  | "igdb_id"
  | "game_slug"
  | "created_at"
  | "updated_at"
  | "profiles"
> & {
  title: string;
  /** Read by the owner's run list (`GET /journal/journeys`). */
  status?: string | null;
  started_on?: string | null;
  finished_on?: string | null;
};
export type ListItem = {
  id: string;
  igdb_id: number;
  game_slug: string;
  position: number;
  /**
   * Where the game sits on a bingo card, 0 to 24 row by row, never the FREE
   * centre (12); null on every other kind of list.
   */
  cell?: number | null;
  note: string | null;
  /** Who put it on a shared list; null on lists nobody shares. */
  /** Whether the reader may change this game (owner, or who added it). */
  mine?: boolean;
  added_by?: {
    username: string;
    display_name: string | null;
    avatar_url?: string | null;
  } | null;
  /**
   * How the item looks in its list, and nothing about what it means: the
   * author says that in the list's description. Replaced `marked`, which
   * said "done" about lists that were never about finishing anything.
   */
  mark_mode: "COLOR" | "DIM" | null;
  mark_color:
    | "RED"
    | "ORANGE"
    | "YELLOW"
    | "GREEN"
    | "CYAN"
    | "BLUE"
    | "PURPLE"
    | "PINK"
    | "NEUTRAL"
    | null;
};
export type ListRecord = Pick<
  ContentRecord,
  | "id"
  | "public_id"
  | "profile_id"
  | "profiles"
  | "created_at"
  | "updated_at"
  | "visibility"
  | "comments_scope"
> & {
  name: string;
  description: string | null;
  ranked: boolean;
  kind: ListKind;
  /** ROWS, or PYRAMID on a tier list of five rows holding 1 to 5 games. */
  tier_shape?: TierShape;
  /** Being made: private until its owner publishes it. */
  draft?: boolean;
  /**
   * The folders its owner filed it under, in their own order.
   *
   * Several, because "Zelda" and "2026" are both true of one list, and filing
   * it under one of them leaves the other shelf missing something.
   */
  folders?: { id: string; public_id: string; name: string }[];
  items: ListItem[];
  owned: boolean;
  /** People the owner invited to edit the list's games with them. */
  collaborators?: ListCollaborator[];
  /** Whether the viewer may change the games: the owner or a collaborator. */
  can_edit?: boolean;
  /**
   * Whether the viewer sets the order, moves a card's cells and looks after
   * every game: the owner or an EDITOR (0159). Optional because a replica
   * running the build before roles answers without it.
   */
  can_arrange?: boolean;
  /**
   * The viewer's own invitation to edit this list, waiting on their answer;
   * null without one. Optional because a replica running the build before
   * invitations (0155) answers without it.
   */
  invitation?: ListViewerInvitation | null;
  /**
   * The list this one is a copy of, read as the viewer: null when it was
   * made any other way, when the original is gone or the viewer may not see
   * it, and when the copy's owner owns the original too. Optional because a
   * replica running the build before it answers without it.
   */
  duplicated_from?: ListOrigin | null;
};
/** The original a duplicated list credits (`GET /api/v1/lists/{id}`). */
export type ListOrigin = {
  public_id: string;
  name: string;
  owner: { username: string; display_name: string | null };
};
export type ListCollaborator = {
  profile_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  /** Optional because a replica running the build before roles (0159) answers without it. */
  role?: ListRole;
};
export type ContentContext = {
  /**
   * The author's level, still in the answer for API clients and deprecated
   * there (the API reference says so). The site shows no level and does not
   * read it.
   */
  standing: ProfileLevel | null;
  like: { like_count: number; liked_by_viewer: boolean };
  viewer_follows: boolean;
  custom_cover_scope: string | null;
  covers: {
    profile_id: string;
    igdb_id?: number;
    custom_cover_url: string | null;
  }[];
};
export type ContentResponse<T> = {
  data: T;
  context: ContentContext;
  images?: JournalImage[];
  events?: SessionEvent[];
};

/** One thing that happened while a session was running. */
export type SessionEvent = {
  id: string;
  kind: "NOTE" | "SHOT" | "PROGRESS" | "STOP";
  body: string | null;
  marker: string | null;
  at: string;
  screenshot_public_id: string | null;
  image_url: string | null;
  /**
   * The moment's kind, null without one; a clip's `image_url` is its poster,
   * beside its video and length (null on a shot). Absent from a replica on
   * the build before clips: a shot then.
   */
  screenshot_kind?: ScreenshotKind | null;
  video_url?: string | null;
  duration_ms?: number | null;
  /**
   * The moment's own marks, as the screenshot carries them, apart from the
   * session's: a picture marked inside an unmarked session is still shown
   * behind its warning. Null without a moment the reader may see; absent
   * from a replica on the build before them.
   */
  contains_spoilers?: boolean | null;
  sensitive?: boolean | null;
};
export type JourneyResponse = {
  data: JourneyRecord;
  suspended: boolean;
  public_sessions: number;
  overview: JourneyOverview | null;
  /**
   * The pictures this run claims, through a SHOT event on one of its
   * sessions: shots and clips, a clip with its poster in `image_url` and its
   * video. `kind` is absent from a replica on the build before clips: a shot.
   */
  shots: ({
    public_id: string;
    image_url: string;
    contains_spoilers: boolean;
    sensitive: boolean;
    at: string;
    kind?: ScreenshotKind;
  } & Partial<ClipVideo>)[];
  /**
   * How many pictures the run claims that the reader may see, each counted
   * once however often it was claimed; `shots` is the first 24 of them.
   * Absent from a replica on the build before it.
   */
  moment_count?: number;
};

/**
 * A run as a playthrough: what it was, and what came of it.
 *
 * Every total here is computed rather than stored, and computed with the
 * reader's own visibility: a stranger's minutes are the minutes of the
 * sessions the stranger can see.
 */
export type JourneyOverview = {
  id: string;
  public_id: string;
  title: string | null;
  status: "PLANNED" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD" | null;
  started_on: string | null;
  finished_on: string | null;
  replay: boolean | null;
  mastered: boolean | null;
  difficulty: string | null;
  progress: string | null;
  minutes: string;
  sessions: string;
  last_played: string | null;
  review_public_id: string | null;
  review_rating: number | null;
  copy_id: string | null;
  copy_platform_id: number | null;
  copy_platform_name: string | null;
  copy_storefront: string | null;
  copy_ownership: string | null;
  copy_medium: string | null;
  copy_edition: string | null;
};

/** One copy of a game: what you own, or have access to. */
export type LibraryCopy = {
  id: string;
  igdb_id: number;
  game_slug: string;
  platform_id: number | null;
  platform_name: string | null;
  storefront: string | null;
  ownership: string | null;
  medium: string | null;
  edition: string | null;
  region: string | null;
  note: string | null;
  acquired_on: string | null;
};
export type JourneySessions = {
  data: DiaryRecord[];
  summary: Pick<
    DiaryRecord,
    "played_on" | "ended_on" | "minutes" | "visibility" | "updated_at"
  >[];
  reviews: Pick<
    ReviewRecord,
    | "public_id"
    | "title"
    | "rating"
    | "rating_mode"
    | "recommended"
    | "created_at"
  >[];
  images: Record<string, JournalImage[]>;
};
export type ListResponse = ContentResponse<ListRecord> & {
  live_ids: number[];
  viewer_states: import("@/features/profile/profile-types").ProfileLibraryRecord[];
  /**
   * On a bingo card, the ids of the items the signed-in reader marked on
   * their own card, in cell order; empty for a visitor and on other kinds.
   * The FREE centre is always marked and never listed.
   */
  viewer_marks?: string[];
};
export type TierlistResponse = { data: TierlistData };

// Query models introspected from the verified PostgreSQL schema.
// SQL migrations own constraints, indexes, triggers and RLS; queries never synchronize schema.
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  varchar,
  char,
  date,
  time,
  smallint,
  numeric,
  pgEnum,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const accountRole = pgEnum("AccountRole", [
  "USER",
  "MODERATOR",
  "ADMIN",
]);
export const gameStatus = pgEnum("GameStatus", [
  "WISHLIST",
  "BACKLOG",
  "PLAYING",
  "COMPLETED",
  "DROPPED",
  "ON_HOLD",
]);
export const mineralKind = pgEnum("MineralKind", [
  "COPPER",
  "IRON",
  "GOLD",
  "EMERALD",
  "DIAMOND",
  "RUBY",
]);
export const profileImageKind = pgEnum("ProfileImageKind", [
  "AVATAR",
  "BANNER",
]);
export const reportReason = pgEnum("ReportReason", [
  "HARASSMENT",
  "HATE_SPEECH",
  "SPAM",
  "IMPERSONATION",
  "SEXUAL_CONTENT",
  "CHILD_SAFETY",
  "SELF_HARM",
  "VIOLENCE",
  "PRIVACY",
  "OTHER",
  "SPOILER",
]);
export const reportStatus = pgEnum("ReportStatus", [
  "OPEN",
  "REVIEWING",
  "RESOLVED",
  "DISMISSED",
]);
export const visibility = pgEnum("Visibility", [
  "PUBLIC",
  "FOLLOWERS",
  "PRIVATE",
]);

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  name: varchar({ length: 60 }).notNull(),
  prefix: char({ length: 8 }).notNull(),
  tokenHash: text("token_hash").notNull(),
  scopes: text("scopes")
    .array()
    .default(sql`'{}'::text[]`)
    .notNull(),
  lastUsedAt: timestamp("last_used_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  expiresAt: timestamp("expires_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  revokedAt: timestamp("revoked_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const backloggdImports = pgTable("backloggd_imports", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  sourceUsername: varchar("source_username", { length: 32 }).notNull(),
  status: text("status")
    .default(sql`'FETCHING'::text`)
    .notNull(),
  sourceCount: integer("source_count")
    .default(sql`0`)
    .notNull(),
  validatedCount: integer("validated_count")
    .default(sql`0`)
    .notNull(),
  importedCount: integer("imported_count")
    .default(sql`0`)
    .notNull(),
  items: jsonb("items")
    .default(sql`'[]'::jsonb`)
    .notNull(),
  errorCode: varchar("error_code", { length: 40 }),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  expiresAt: timestamp("expires_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .default(sql`(now() + '00:30:00'::interval)`)
    .notNull(),
  committedAt: timestamp("committed_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
});

export const contentComments = pgTable("content_comments", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  contentType: text("content_type").notNull(),
  contentId: uuid("content_id").notNull(),
  authorId: uuid("author_id").notNull(),
  parentId: uuid("parent_id"),
  body: varchar({ length: 500 }).notNull(),
  deletedAt: timestamp("deleted_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  containsSpoilers: boolean("contains_spoilers")
    .default(sql`false`)
    .notNull(),
  removedByStaff: boolean("removed_by_staff")
    .default(sql`false`)
    .notNull(),
  // 0134: containsSpoilers is kept as authorSpoilers OR staffSpoilers by a
  // trigger; the author's mark is written by the comment functions only.
  authorSpoilers: boolean("author_spoilers")
    .default(sql`false`)
    .notNull(),
  staffSpoilers: boolean("staff_spoilers")
    .default(sql`false`)
    .notNull(),
  // 0140: one KLIPY GIF or none, checked and cleared on removal by the
  // database (private.comment_gif_valid, forget_removed_gif).
  gif: jsonb("gif"),
});

export const contentViews = pgTable("content_views", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  viewerId: uuid("viewer_id").notNull(),
  contentType: text("content_type").notNull(),
  gameIgdbId: integer("game_igdb_id"),
  gameSlug: text("game_slug"),
  targetProfileId: uuid("target_profile_id"),
  listId: uuid("list_id"),
  viewedAt: timestamp("viewed_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const diaryEntries = pgTable("diary_entries", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: varchar("game_slug", { length: 255 }).notNull(),
  playedOn: date("played_on")
    .default(sql`CURRENT_DATE`)
    .notNull(),
  minutes: integer("minutes"),
  note: varchar({ length: 1000 }),
  containsSpoilers: boolean("contains_spoilers")
    .default(sql`false`)
    .notNull(),
  visibility: visibility("visibility")
    .default(sql`'PUBLIC'::"Visibility"`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  endedOn: date("ended_on"),
  marksStart: boolean("marks_start")
    .default(sql`false`)
    .notNull(),
  marksFinish: boolean("marks_finish")
    .default(sql`false`)
    .notNull(),
  journeyId: uuid("journey_id"),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  commentsScope: text("comments_scope")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
  startedAt: time("started_at"),
  sensitive: boolean("sensitive")
    .default(sql`false`)
    .notNull(),
  sensitiveDetected: boolean("sensitive_detected")
    .default(sql`false`)
    .notNull(),
  openSince: timestamp("open_since", { withTimezone: true, mode: "string" }),
});

export const diaryEntryEvents = pgTable("diary_entry_events", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  entryId: uuid("entry_id").notNull(),
  profileId: uuid("profile_id").notNull(),
  kind: text("kind").notNull(),
  body: varchar({ length: 500 }),
  marker: varchar({ length: 80 }),
  screenshotId: uuid("screenshot_id"),
  at: timestamp({ withTimezone: true, mode: "string" }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const diaryEntryImages = pgTable("diary_entry_images", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  entryId: uuid("entry_id").notNull(),
  profileId: uuid("profile_id").notNull(),
  caption: varchar({ length: 200 }),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  position: smallint("position")
    .default(sql`0`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  imageUrl: text("image_url").notNull(),
  remoteId: text("remote_id"),
});

export const drafts = pgTable("drafts", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  profileId: uuid("profile_id").notNull(),
  kind: text("kind").notNull(),
  title: text("title")
    .default(sql`''::text`)
    .notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: text("game_slug").notNull(),
  payload: jsonb("payload")
    .default(sql`'{}'::jsonb`)
    .notNull(),
  imageUrl: text("image_url"),
  imageWidth: integer("image_width"),
  imageHeight: integer("image_height"),
  imageSensitiveDetected: boolean("image_sensitive_detected")
    .default(sql`false`)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const gameAwards = pgTable("game_awards", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  profileId: uuid("profile_id").notNull(),
  name: text("name").notNull(),
  year: integer("year").notNull(),
  mode: text("mode").notNull(),
  rules: text("rules")
    .default(sql`''::text`)
    .notNull(),
  source: text("source")
    .default(sql`'CATALOG'::text`)
    .notNull(),
  sourceListId: uuid("source_list_id"),
  visibility: visibility("visibility")
    .default(sql`'PRIVATE'::"Visibility"`)
    .notNull(),
  status: text("status")
    .default(sql`'DRAFT'::text`)
    .notNull(),
  categories: jsonb("categories").notNull(),
  version: integer("version")
    .default(sql`1`)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const gameListItems = pgTable("game_list_items", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  listId: uuid("list_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: varchar("game_slug", { length: 255 }).notNull(),
  position: integer("position")
    .default(sql`0`)
    .notNull(),
  note: varchar({ length: 300 }),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  markMode: text("mark_mode"),
  markColor: text("mark_color"),
  // 0142: a bingo card's cell, 0 to 24 row by row without the free centre
  // (12); always set on a card's games and never on any other list's.
  cell: smallint("cell"),
});

export const gameLists = pgTable("game_lists", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  name: varchar({ length: 100 }).notNull(),
  description: varchar({ length: 500 }),
  visibility: visibility("visibility")
    .default(sql`'PUBLIC'::"Visibility"`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  commentsScope: text("comments_scope")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
  ranked: boolean("ranked")
    .default(sql`false`)
    .notNull(),
  // COLLECTION, TIERLIST or BINGO (0142); fixed once the list exists.
  kind: text("kind")
    .default(sql`'COLLECTION'::text`)
    .notNull(),
  draft: boolean("draft")
    .default(sql`false`)
    .notNull(),
  // 0142: ROWS, or PYRAMID for a tier list of five rows holding 1 to 5
  // games; fixed once the list exists.
  tierShape: text("tier_shape")
    .default(sql`'ROWS'::text`)
    .notNull(),
  // 0143: the list this one was duplicated from, null for any other list
  // and once the original is deleted. Credit it only through a read of the
  // original as the reader, which hides one they may not see.
  duplicatedFrom: uuid("duplicated_from"),
});

export const journeys = pgTable("journeys", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: varchar("game_slug", { length: 255 }).notNull(),
  title: varchar({ length: 80 }).notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  status: text("status"),
  startedOn: date("started_on"),
  finishedOn: date("finished_on"),
  libraryEntryId: uuid("library_entry_id"),
  replay: boolean("replay"),
  mastered: boolean("mastered"),
  difficulty: varchar({ length: 60 }),
  progress: varchar({ length: 160 }),
});

export const libraryEntries = pgTable("library_entries", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: varchar("game_slug", { length: 255 }).notNull(),
  platformId: integer("platform_id"),
  platformName: varchar("platform_name", { length: 120 }),
  storefront: text("storefront"),
  ownership: text("ownership"),
  medium: text("medium"),
  edition: varchar({ length: 120 }),
  region: varchar({ length: 60 }),
  note: varchar({ length: 300 }),
  acquiredOn: date("acquired_on"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const listFolders = pgTable("list_folders", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  name: text("name").notNull(),
  position: integer("position")
    .default(sql`0`)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
});

export const mediaDeleteQueue = pgTable("media_delete_queue", {
  storageKey: text("storage_key").primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const mineralGrants = pgTable("mineral_grants", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  level: integer("level").notNull(),
  mineral: mineralKind("mineral").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .default(sql`clock_timestamp()`)
    .notNull(),
});

export const mineralTransfers = pgTable("mineral_transfers", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  senderId: uuid("sender_id").notNull(),
  recipientId: uuid("recipient_id").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .default(sql`clock_timestamp()`)
    .notNull(),
});

export const moderationActions = pgTable("moderation_actions", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  // Null once the moderator's account is gone: the audit line outlives it.
  moderatorId: uuid("moderator_id"),
  targetProfileId: uuid("target_profile_id"),
  reportId: uuid("report_id"),
  action: varchar({ length: 40 }).notNull(),
  reason: varchar({ length: 1000 }),
  metadata: jsonb("metadata")
    .default(sql`'{}'::jsonb`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const notificationPreferences = pgTable("notification_preferences", {
  profileId: uuid("profile_id").primaryKey().notNull(),
  followsEnabled: boolean("follows_enabled")
    .default(sql`true`)
    .notNull(),
  reviewLikesEnabled: boolean("review_likes_enabled")
    .default(sql`true`)
    .notNull(),
  listLikesEnabled: boolean("list_likes_enabled")
    .default(sql`true`)
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  commentsEnabled: boolean("comments_enabled")
    .default(sql`true`)
    .notNull(),
  screenshotsEnabled: boolean("screenshots_enabled")
    .default(sql`true`)
    .notNull(),
  releasesEnabled: boolean("releases_enabled")
    .default(sql`true`)
    .notNull(),
  missionsEnabled: boolean("missions_enabled")
    .default(sql`true`)
    .notNull(),
  badgesEnabled: boolean("badges_enabled")
    .default(sql`true`)
    .notNull(),
  journalLikesEnabled: boolean("journal_likes_enabled")
    .default(sql`true`)
    .notNull(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  recipientId: uuid("recipient_id").notNull(),
  // Null for a system notice (0128): moderation kinds are from nobody.
  actorId: uuid("actor_id"),
  kind: text("kind").notNull(),
  targetId: uuid("target_id"),
  targetTitle: text("target_title"),
  // The game a release notice is about (0152).
  targetIgdbId: integer("target_igdb_id"),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  readAt: timestamp("read_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
});

export const profileComments = pgTable("profile_comments", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  authorId: uuid("author_id").notNull(),
  body: varchar({ length: 500 }).notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  parentId: uuid("parent_id"),
  deletedAt: timestamp("deleted_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  containsSpoilers: boolean("contains_spoilers")
    .default(sql`false`)
    .notNull(),
  removedByStaff: boolean("removed_by_staff")
    .default(sql`false`)
    .notNull(),
  // 0134: as on contentComments.
  authorSpoilers: boolean("author_spoilers")
    .default(sql`false`)
    .notNull(),
  staffSpoilers: boolean("staff_spoilers")
    .default(sql`false`)
    .notNull(),
  // 0140: as on contentComments.
  gif: jsonb("gif"),
});

export const profileImageChanges = pgTable("profile_image_changes", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  kind: profileImageKind("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .default(sql`clock_timestamp()`)
    .notNull(),
});

export const profileImageHistory = pgTable("profile_image_history", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  kind: profileImageKind("kind").notNull(),
  imageUrl: text("image_url").notNull(),
  remoteId: text("remote_id"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .default(sql`clock_timestamp()`)
    .notNull(),
});

export const profileInfractions = pgTable("profile_infractions", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  reason: varchar({ length: 160 }).notNull(),
  details: varchar({ length: 1000 }),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const profileLayoutMedia = pgTable("profile_layout_media", {
  id: text("id")
    .default(sql`new_public_id()`)
    .primaryKey()
    .notNull(),
  profileId: uuid("profile_id").notNull(),
  storageKey: text("storage_key").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  bytes: integer("bytes").notNull(),
  animated: boolean("animated")
    .default(sql`false`)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const profileModerationState = pgTable("profile_moderation_state", {
  profileId: uuid("profile_id").primaryKey().notNull(),
  bannedAt: timestamp("banned_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  bannedUntil: timestamp("banned_until", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  reason: varchar({ length: 500 }).notNull(),
  moderatedBy: uuid("moderated_by"),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey().notNull(),
  username: varchar({ length: 32 }),
  displayName: varchar("display_name", { length: 80 }),
  bio: varchar({ length: 2000 }),
  avatarUrl: text("avatar_url"),
  locale: varchar({ length: 10 })
    .default(sql`'pt-BR'::character varying`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  bannerUrl: text("banner_url"),
  thought: varchar({ length: 160 }),
  role: accountRole("role")
    .default(sql`'USER'::"AccountRole"`)
    .notNull(),
  verified: boolean("verified")
    .default(sql`false`)
    .notNull(),
  verifiedAt: timestamp("verified_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  verifiedBy: uuid("verified_by"),
  pronouns: varchar({ length: 30 }),
  birthDate: date("birth_date"),
  ageAssuranceMethod: text("age_assurance_method"),
  ageAssuredAt: timestamp("age_assured_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  libraryVisibility: visibility("library_visibility")
    .default(sql`'PUBLIC'::"Visibility"`)
    .notNull(),
  youtubeUsername: varchar("youtube_username", { length: 100 }),
  instagramUsername: varchar("instagram_username", { length: 30 }),
  twitterUsername: varchar("twitter_username", { length: 15 }),
  customCoverScope: text("custom_cover_scope")
    .default(sql`'OWN'::text`)
    .notNull(),
  profileCommentScope: text("profile_comment_scope")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
  usernameChangedAt: timestamp("username_changed_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  drawer: varchar({ length: 10000 }),
  isPrivate: boolean("is_private")
    .default(sql`false`)
    .notNull(),
  contentCommentScope: text("content_comment_scope")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
  profileVisibility: text("profile_visibility")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
  twitchUsername: varchar("twitch_username", { length: 25 }),
  twitchUserId: text("twitch_user_id"),
  twitchLiveVisible: boolean("twitch_live_visible")
    .default(sql`true`)
    .notNull(),
  steamId: text("steam_id"),
  steamUsername: varchar("steam_username", { length: 64 }),
  steamPlayingVisible: boolean("steam_playing_visible")
    .default(sql`true`)
    .notNull(),
  xboxGamertag: text("xbox_gamertag"),
  xboxPlayingVisible: boolean("xbox_playing_visible")
    .default(sql`true`)
    .notNull(),
  missionStreakVisible: boolean("mission_streak_visible")
    .default(sql`true`)
    .notNull(),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  endpoint: text("endpoint").notNull(),
  p256Dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  deviceLabel: text("device_label"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
});

export const reports = pgTable("reports", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  reporterId: uuid("reporter_id").notNull(),
  targetProfileId: uuid("target_profile_id"),
  contentType: varchar("content_type", { length: 40 }),
  contentId: uuid("content_id"),
  reason: reportReason("reason").notNull(),
  details: varchar({ length: 1000 }),
  status: reportStatus("status")
    .default(sql`'OPEN'::"ReportStatus"`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  reviewedBy: uuid("reviewed_by"),
  decidedBy: uuid("decided_by"),
  moderatorNote: varchar("moderator_note", { length: 1000 }),
  reviewedAt: timestamp("reviewed_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
});

export const reviews = pgTable("reviews", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: varchar("game_slug", { length: 255 }).notNull(),
  rating: integer("rating"),
  content: text("content"),
  containsSpoilers: boolean("contains_spoilers")
    .default(sql`false`)
    .notNull(),
  visibility: visibility("visibility")
    .default(sql`'PUBLIC'::"Visibility"`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  title: varchar({ length: 80 }),
  ratingMode: varchar("rating_mode", { length: 24 })
    .default(sql`'stars_5'::character varying`)
    .notNull(),
  recommended: boolean("recommended"),
  mastered: boolean("mastered")
    .default(sql`false`)
    .notNull(),
  replay: boolean("replay")
    .default(sql`false`)
    .notNull(),
  startedOn: date("started_on"),
  finishedOn: date("finished_on"),
  platform: varchar({ length: 80 }),
  aspectRatings: jsonb("aspect_ratings")
    .default(sql`'[]'::jsonb`)
    .notNull(),
  journeyId: uuid("journey_id"),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  commentsScope: text("comments_scope")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
});

export const screenshots = pgTable("screenshots", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  publicId: text("public_id")
    .default(sql`new_public_id()`)
    .notNull(),
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: text("game_slug").notNull(),
  description: varchar({ length: 2200 }),
  containsSpoilers: boolean("contains_spoilers")
    .default(sql`false`)
    .notNull(),
  visibility: visibility("visibility")
    .default(sql`'PUBLIC'::"Visibility"`)
    .notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  commentsScope: text("comments_scope")
    .default(sql`'EVERYONE'::text`)
    .notNull(),
  deletedAt: timestamp("deleted_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  }),
  imageUrl: text("image_url").notNull(),
  remoteId: text("remote_id"),
  sensitive: boolean("sensitive")
    .default(sql`false`)
    .notNull(),
  sensitiveDetected: boolean("sensitive_detected")
    .default(sql`false`)
    .notNull(),
  // 0133: an owned key under the owner's screenshots/ prefix and its size,
  // all three or none; written by the media pipeline only.
  thumbnailUrl: text("thumbnail_url"),
  thumbnailWidth: integer("thumbnail_width"),
  thumbnailHeight: integer("thumbnail_height"),
  // 0136: 'image' (a shot) or 'video' (a clip), fixed once the row exists.
  // A clip has every video column but the audio codec, its poster in
  // imageUrl and the poster's thumbnail, all under the owner's clips/
  // prefix; a shot has none of them. Written by the media pipeline only.
  mediaKind: text("media_kind")
    .default(sql`'image'::text`)
    .notNull(),
  videoUrl: text("video_url"),
  videoContainer: text("video_container"),
  videoCodec: text("video_codec"),
  audioCodec: text("audio_codec"),
  durationMs: integer("duration_ms"),
  videoBytes: integer("video_bytes"),
  frameRate: numeric("frame_rate", { precision: 5, scale: 2, mode: "number" }),
  // 0144: the author's gallery folder, or null for the root. The key is
  // (folder_id, profile_id), so only a folder of the author's own.
  folderId: uuid("folder_id"),
});

export const tierlistItems = pgTable("tierlist_items", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  listId: uuid("list_id").notNull(),
  tierId: uuid("tier_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: text("game_slug").notNull(),
  position: integer("position")
    .default(sql`0`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  // 0142: placed from outside the editors' libraries, so it stays on the
  // board whatever they hold. Set by public.save_tierlist only.
  fromCatalog: boolean("from_catalog")
    .default(sql`false`)
    .notNull(),
});

export const tierlistTiers = pgTable("tierlist_tiers", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  listId: uuid("list_id").notNull(),
  label: text("label").notNull(),
  color: text("color").notNull(),
  position: integer("position")
    .default(sql`0`)
    .notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const userGames = pgTable("user_games", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: varchar("game_slug", { length: 255 }).notNull(),
  status: gameStatus("status")
    .default(sql`'BACKLOG'::"GameStatus"`)
    .notNull(),
  progress: integer("progress"),
  playtimeMinutes: integer("playtime_minutes")
    .default(sql`0`)
    .notNull(),
  liked: boolean("liked")
    .default(sql`false`)
    .notNull(),
  favorite: boolean("favorite")
    .default(sql`false`)
    .notNull(),
  startedAt: date("started_at"),
  completedAt: date("completed_at"),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
  quickRating: integer("quick_rating"),
  customCoverUrl: text("custom_cover_url"),
  playing: boolean("playing")
    .default(sql`false`)
    .notNull(),
  backlog: boolean("backlog")
    .default(sql`false`)
    .notNull(),
  wishlist: boolean("wishlist")
    .default(sql`false`)
    .notNull(),
  previousStatus: gameStatus("previous_status"),
});

export const usernameChangeHistory = pgTable("username_change_history", {
  id: uuid("id").defaultRandom().primaryKey().notNull(),
  profileId: uuid("profile_id").notNull(),
  oldUsername: varchar("old_username", { length: 32 }).notNull(),
  newUsername: varchar("new_username", { length: 32 }).notNull(),
  changedAt: timestamp("changed_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const blocks = pgTable("blocks", {
  blockerId: uuid("blocker_id").notNull(),
  blockedId: uuid("blocked_id").notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const followRequests = pgTable("follow_requests", {
  requesterId: uuid("requester_id").notNull(),
  targetId: uuid("target_id").notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const follows = pgTable("follows", {
  followerId: uuid("follower_id").notNull(),
  followingId: uuid("following_id").notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const listFolderItems = pgTable("list_folder_items", {
  folderId: uuid("folder_id").notNull(),
  listId: uuid("list_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

// 0142: a signed-in reader's own marks on a bingo card, one row per marked
// game, read and written by that reader alone (public.set_bingo_marks).
export const listBingoMarks = pgTable("list_bingo_marks", {
  profileId: uuid("profile_id").notNull(),
  itemId: uuid("item_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const mineralTransferItems = pgTable("mineral_transfer_items", {
  transferId: uuid("transfer_id").notNull(),
  mineral: mineralKind("mineral").notNull(),
  amount: integer("amount").notNull(),
});

export const contentLikes = pgTable("content_likes", {
  profileId: uuid("profile_id").notNull(),
  contentType: text("content_type").notNull(),
  contentId: uuid("content_id").notNull(),
  createdAt: timestamp("created_at", {
    precision: 6,
    withTimezone: true,
    mode: "string",
  })
    .defaultNow()
    .notNull(),
});

export const ignoredGames = pgTable("ignored_games", {
  profileId: uuid("profile_id").notNull(),
  igdbId: integer("igdb_id").notNull(),
  gameSlug: text("game_slug").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

export const mediaMigrations = pgTable("media_migrations", {
  profileId: uuid("profile_id").notNull(),
  kind: text("kind").notNull(),
  legacyUrl: text("legacy_url").notNull(),
  storageKey: text("storage_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});

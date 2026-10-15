-- A game's websites, one row per address, with when uloggd first saw each one
-- and since when it has carried its type. The Arcade asks "has this host been
-- this game's official site for long", and a game's payload only knows what
-- IGDB says today. PostgresCatalogRepository.upsert writes these rows in the
-- transaction that writes the game; nothing else does.
-- See docs/architecture/catalog-and-community.md, "Website types and
-- first-seen dates".
--
-- Additive and safe to run twice: the lookup kinds check is made again with
-- website_types (field policy 4), and a new table, index and grant. Nothing in
-- catalog.games changes, so the previous build keeps working against this
-- schema during the deploy and after a rollback; it only leaves the new table
-- alone. Forward only.

-- ── website_types joins the lookup tables. ──────────────────────────────
-- The check came without a name in 0000, so PostgreSQL named it
-- entities_kind_check. Lookup tables are small; the new check reads every
-- row once, under a lock held for that long.
ALTER TABLE catalog.entities DROP CONSTRAINT IF EXISTS entities_kind_check;
ALTER TABLE catalog.entities ADD CONSTRAINT entities_kind_check CHECK (kind IN (
  'genres','platforms','themes','game_modes','player_perspectives','companies',
  'franchises','collections','game_engines','game_types','website_types'));

-- ── Websites, as catalog-websites.ts normalises them. ───────────────────
CREATE TABLE IF NOT EXISTS catalog.game_websites (
  game_id bigint NOT NULL CHECK (game_id > 0),
  url text NOT NULL CHECK (url ~ '^https?://' AND octet_length(url) <= 2048),
  host text NOT NULL CHECK (host ~ '^[a-z0-9_.-]{1,253}$'),
  igdb_website_id bigint CHECK (igdb_website_id > 0),
  -- A website_types id; 1 is "Official Website".
  type integer CHECK (type >= 0),
  trusted boolean,
  first_seen_at timestamptz NOT NULL,
  first_seen_basis text NOT NULL
    CHECK (first_seen_basis IN ('stored_document','observed')),
  present_since timestamptz NOT NULL,
  type_since timestamptz,
  type_since_basis text CHECK (type_since_basis IN ('first_typed','observed')),
  type_observed_at timestamptz,
  removed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, url),
  CONSTRAINT game_websites_present_after_seen CHECK (present_since >= first_seen_at),
  CONSTRAINT game_websites_type_dated CHECK (
    (type IS NULL) = (type_since IS NULL)
    AND (type IS NULL) = (type_since_basis IS NULL)
    AND (type IS NULL) = (type_observed_at IS NULL))
);

COMMENT ON TABLE catalog.game_websites IS
  'A game''s websites with first-seen dates. Written only by PostgresCatalogRepository.upsert, in the games transaction. Rows are never deleted: a link IGDB drops gets removed_at.';
COMMENT ON COLUMN catalog.game_websites.first_seen_basis IS
  'stored_document: the address was in a game document stored before website tracking, and first_seen_at is when that document was written (a lower bound on its age). observed: uloggd saw it appear at first_seen_at.';
COMMENT ON COLUMN catalog.game_websites.present_since IS
  'Start of the current unbroken listing. Equal to first_seen_at until the link is removed and comes back.';
COMMENT ON COLUMN catalog.game_websites.type_since_basis IS
  'first_typed: the type arrived after the address was already known (documents before field policy 4 carried none) and type_since is assumed to be present_since. Display only; its trustworthy age is type_observed_at. observed: the type was seen to start at type_since.';
COMMENT ON COLUMN catalog.game_websites.type_observed_at IS
  'When uloggd first wrote the current type value. Never backdated: the only trustworthy age of the type, and what any rule about how long a link has been official must read when type_since_basis is first_typed.';

-- Which games list a host as their official site, today.
CREATE INDEX IF NOT EXISTS game_websites_official_host ON catalog.game_websites (host)
  WHERE type = 1 AND removed_at IS NULL;

-- ── Runtime role. ────────────────────────────────────────────────────────
-- No DELETE: the history is the point. 0002's grant on every table in the
-- schema ran before this table existed and does not reach it.
REVOKE ALL ON catalog.game_websites FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON catalog.game_websites TO uloggd_catalog;

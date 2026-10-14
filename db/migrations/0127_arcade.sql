-- Arcade, phase 1: games hosted by their developers, framed by uloggd.
--
-- The design is docs/architecture/arcade.md; the signatures, return shapes
-- and refusal reasons the routes build on are docs/architecture/arcade-
-- contract.md, sections 1 and 2. A developer app (0114) can become an Arcade
-- app with a slug; its store page is a listing revised and reviewed one draft
-- at a time; what a moderator reviews is a release, the URL of a game the
-- developer hosts on their own origin. Players launch an approved release in
-- a frame, accept a notice, consent to a pairwise identity per game, and the
-- game's server receives a five-minute identity token. When a player
-- revokes, forgets, renames or deletes their account, the game's server is
-- told through a data event.
--
-- What this adds, in order:
--
--  1. Private settings and access tables: the settings singleton, the
--     preview allowlist of publishers, the named reviewers, the host
--     denylist (seeded), the accepted developer terms, the flags (the kill
--     switch), origin claims, retired slugs and the data events outbox.
--  2. Pure helpers: the URL grammar of 3.1 (repeated by the CHECKs), the
--     reserved words, nickname and text rules.
--  3. The tables: apps, listings and their media, releases, URL checks,
--     reviews (created here because a review launch reads the open claim and
--     its persona; the staff functions that write it come with 0128),
--     notices, grants, plays and the app's timeline. Every one has RLS; every
--     write goes through the functions below.
--  4. Triggers: a developer app cannot be deleted while its Arcade app is
--     not removed, except by the account's own deletion, which removes it;
--     grants write data events on revoke, rename and delete; a submitted
--     release or listing never changes; media keys are cleaned up.
--  5. The owner's functions, the player's, the public readers and the
--     backend's, the last granted to uloggd_backend only.
--  6. media_is_referenced knows arcade_app_media, and export_account_data
--     covers developer_apps (which it missed) and every Arcade table.
--
-- Refusals raise MESSAGE = one reason code of arcade-contract.md section 1,
-- with ERRCODE 42501, P0002, 22023, 55006 or 53400 for its class; DETAIL,
-- when present, names the field for a person reading logs.
--
-- The build running before this one keeps working, object by object:
--
--  - Every table, function and trigger here is new except two functions
--    replaced with the same signature and result type: media_is_referenced
--    (one more table asked; the cleanup worker of the previous build calls it
--    and gets the same answer for every key it knows) and export_account_data
--    (the same keys plus new ones; the previous build forwards the document
--    as it is).
--  - The trigger on developer_apps refuses a delete only while the app has an
--    Arcade app that is not removed. The previous build cannot create one, so
--    its "delete app" and its account deletion behave as before; an account
--    deletion of a developer with an Arcade app removes the Arcade app and
--    succeeds.
--  - The previous build never calls the new functions and never reads the new
--    tables; their routes answer 404 there until the new build rolls.
--
-- Safe to run twice: tables, indexes and seeds are IF NOT EXISTS or ON
-- CONFLICT DO NOTHING, policies are dropped and created, functions and
-- triggers are replaced, constraints added after their tables are guarded.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Private settings and access.
-- ---------------------------------------------------------------------------

-- One row of settings, read by the functions below and changed by an admin
-- through 0128's set_arcade_settings. The terms and consent versions are the
-- ones the interface shows; a client sending another version is refused.
CREATE TABLE IF NOT EXISTS private.arcade_settings (
  id boolean PRIMARY KEY DEFAULT true
    CONSTRAINT arcade_settings_singleton CHECK (id),
  require_staff_passkey boolean NOT NULL DEFAULT true,
  -- The Arcade age floor (arcade.md 5.7): 16 during the preview, never below
  -- the site's own minimum of 12.
  min_player_age smallint NOT NULL DEFAULT 16
    CONSTRAINT arcade_settings_min_player_age CHECK (min_player_age BETWEEN 12 AND 18),
  terms_version text NOT NULL DEFAULT '2026-10-13'
    CONSTRAINT arcade_settings_terms_version CHECK (terms_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  consent_version text NOT NULL DEFAULT '2026-10-13'
    CONSTRAINT arcade_settings_consent_version CHECK (consent_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
INSERT INTO private.arcade_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- The preview allowlist: who may enable Arcade on a developer app.
CREATE TABLE IF NOT EXISTS private.arcade_publishers (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text CONSTRAINT arcade_publishers_note CHECK (note IS NULL OR char_length(note) <= 1000),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);

-- The named reviewers. Being here is not enough on its own: a reviewer must
-- also be a MODERATOR or an ADMIN when they act (private.is_moderator()).
CREATE TABLE IF NOT EXISTS private.arcade_reviewers (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text CONSTRAINT arcade_reviewers_note CHECK (note IS NULL OR char_length(note) <= 1000),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);

-- Hosts no release may use: an exact host, or `*.suffix` for the suffix and
-- every name under it.
CREATE TABLE IF NOT EXISTS private.arcade_host_denylist (
  pattern text PRIMARY KEY
    CONSTRAINT arcade_host_denylist_pattern CHECK (
      pattern ~ '^(\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'
      AND char_length(pattern) <= 255
    ),
  reason text NOT NULL CONSTRAINT arcade_host_denylist_reason CHECK (char_length(reason) BETWEEN 1 AND 1000),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);

-- Seeded with URL shorteners (whose target changes behind the reviewed URL),
-- hosts where unrelated games share one origin (and so one storage
-- partition, 3.2), and tunnels whose names pass from one person to another.
-- An admin edits the list through 0128.
INSERT INTO private.arcade_host_denylist (pattern, reason) VALUES
  ('html-classic.itch.zone', 'shared origin'),
  ('*.hwcdn.net', 'shared origin'),
  ('raw.githubusercontent.com', 'shared origin'),
  ('cdn.jsdelivr.net', 'shared origin'),
  ('unpkg.com', 'shared origin'),
  ('codepen.io', 'shared origin'),
  ('cdpn.io', 'shared origin'),
  ('jsfiddle.net', 'shared origin'),
  ('fiddle.jshell.net', 'shared origin'),
  ('storage.googleapis.com', 'shared origin'),
  ('firebasestorage.googleapis.com', 'shared origin'),
  ('s3.amazonaws.com', 'shared origin'),
  ('sites.google.com', 'shared origin'),
  ('drive.google.com', 'shared origin'),
  ('docs.google.com', 'shared origin'),
  ('dl.dropboxusercontent.com', 'shared origin'),
  ('bit.ly', 'URL shortener'),
  ('bitly.com', 'URL shortener'),
  ('tinyurl.com', 'URL shortener'),
  ('t.co', 'URL shortener'),
  ('goo.gl', 'URL shortener'),
  ('ow.ly', 'URL shortener'),
  ('is.gd', 'URL shortener'),
  ('v.gd', 'URL shortener'),
  ('buff.ly', 'URL shortener'),
  ('rebrand.ly', 'URL shortener'),
  ('cutt.ly', 'URL shortener'),
  ('shorturl.at', 'URL shortener'),
  ('t.ly', 'URL shortener'),
  ('rb.gy', 'URL shortener'),
  ('tiny.cc', 'URL shortener'),
  ('bl.ink', 'URL shortener'),
  ('s.id', 'URL shortener'),
  ('lnkd.in', 'URL shortener'),
  ('qrco.de', 'URL shortener'),
  ('shorte.st', 'URL shortener'),
  ('adf.ly', 'URL shortener'),
  ('*.trycloudflare.com', 'ephemeral tunnel'),
  ('*.ngrok.io', 'ephemeral tunnel'),
  ('*.ngrok.app', 'ephemeral tunnel'),
  ('*.ngrok-free.app', 'ephemeral tunnel'),
  ('*.loca.lt', 'ephemeral tunnel'),
  ('*.serveo.net', 'ephemeral tunnel')
ON CONFLICT (pattern) DO NOTHING;

-- Each acceptance of the Arcade developer terms: the version and the sha256
-- of the text the person was shown. Insert-only: accepting a text already
-- accepted keeps the first record, and a text changed under the same version
-- is a record of its own, so what was accepted for an earlier app is never
-- overwritten.
CREATE TABLE IF NOT EXISTS private.arcade_developer_terms (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  version text NOT NULL CONSTRAINT arcade_developer_terms_version CHECK (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  sha256 text NOT NULL CONSTRAINT arcade_developer_terms_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, version, sha256)
);

-- Slugs that will never be given again: an app that was removed keeps its
-- slug here after its own row is pruned, so nobody can take its place. The
-- app id is never given again either (enable_arcade_app reads it).
CREATE TABLE IF NOT EXISTS private.arcade_retired_slugs (
  slug text PRIMARY KEY,
  app_id uuid NOT NULL,
  retired_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arcade_retired_slugs_app_idx ON private.arcade_retired_slugs (app_id);

-- One app per origin (3.2). An app claims an origin the first time a check
-- of one of its releases passes the proof of control. The row outlives the
-- app: a removed app's origin stays its owner's, and nobody's once the
-- owner's account is gone (profile_id null).
CREATE TABLE IF NOT EXISTS private.arcade_origins (
  origin text PRIMARY KEY,
  app_id uuid NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  claimed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arcade_origins_app_idx ON private.arcade_origins (app_id);

-- The outbox of data events (5.5): what a game's server must be told about a
-- player's grant. Written only by the trigger on arcade_grants; delivered by
-- the Arcade worker under a lease.
CREATE TABLE IF NOT EXISTS private.arcade_data_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL,
  subject uuid NOT NULL,
  event text NOT NULL CONSTRAINT arcade_data_events_event CHECK (
    event IN ('grant_revoked', 'grant_forgotten', 'nickname_changed', 'account_deleted')
  ),
  nickname text,
  -- The clock, not the transaction's start: a revoke and a rename in one
  -- transaction are delivered in the order they happened. The claim holds a
  -- subject's later events back until its earlier ones are settled, so one
  -- player's events reach the game one at a time and in this order, across
  -- replicas and retries.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  last_error text,
  CONSTRAINT arcade_data_events_nickname CHECK ((event = 'nickname_changed') = (nickname IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS arcade_data_events_due_idx
  ON private.arcade_data_events (next_attempt_at)
  WHERE delivered_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS arcade_data_events_app_idx
  ON private.arcade_data_events (app_id, created_at);

ALTER TABLE private.arcade_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_publishers ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_reviewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_host_denylist ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_developer_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_retired_slugs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_origins ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_data_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arcade_settings, private.arcade_publishers,
  private.arcade_reviewers, private.arcade_host_denylist,
  private.arcade_developer_terms, private.arcade_retired_slugs,
  private.arcade_origins, private.arcade_data_events
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 2. Pure helpers.
-- ---------------------------------------------------------------------------

-- Text folded for comparison: compatibility-decomposed, diacritics dropped,
-- the Cyrillic, Greek and Armenian letters that pass for Latin ones mapped to
-- them, then lowercased. Every step is independent of the database's
-- collation, so the answer is the same on every server.
CREATE OR REPLACE FUNCTION private.arcade_fold(value text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select pg_catalog.lower(pg_catalog.translate(
    pg_catalog.regexp_replace(normalize(coalesce(value, ''), NFKD), '[̀-ͯ]', '', 'g'),
    'АаВвЕеІіЈјКкМмНнОоРрСсТтУуХхЅѕԁԛԚӀӏɡıɩǀłŁøØđĐΑαΒΕεΙιΚκΝνΟοΡρΤτΥυΧχօսՍց',
    'aabbeeiijjkkmmhhooppccttyyxxssdqqllgiillloodd'
      || 'aabeeiikknvooppttyuxxouug'
  ))
$$;

-- What a name, a slug or a host reads as when looking for "uloggd" in
-- disguise: folded, 0 read as o, 1, i and | as l, 9 and q as g, and every
-- character that is not a letter or a digit dropped (hyphens, dots, spaces).
CREATE OR REPLACE FUNCTION private.arcade_skeleton(value text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select pg_catalog.regexp_replace(
    pg_catalog.translate(private.arcade_fold(value), '01i|9q', 'olllgg'),
    '[^a-z0-9]', '', 'g'
  )
$$;

CREATE OR REPLACE FUNCTION private.arcade_names_uloggd(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select pg_catalog.strpos(private.arcade_skeleton(value), 'uloggd') > 0
$$;

-- The reserved words of arcade.md 9.2, as whole words after folding (with
-- digits read as the letters they imitate, and CamelCase split), plus
-- "uloggd" in any form. Whole words, so "Badminton" is not "admin".
CREATE OR REPLACE FUNCTION private.arcade_reserved_words(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select private.arcade_names_uloggd(value) or exists (
    select 1
      from pg_catalog.regexp_split_to_table(
        pg_catalog.translate(
          private.arcade_fold(pg_catalog.regexp_replace(coalesce(value, ''), '([a-z])([A-Z])', '\1 \2', 'g')),
          '013457', 'oieast'
        ),
        '[^a-z0-9]+'
      ) as word
     where word in (
       'oficial', 'official', 'verificado', 'verificada', 'verified',
       'suporte', 'support', 'login', 'admin',
       'moderacao', 'moderador', 'moderator', 'moderation'
     )
  )
$$;

-- A slug nobody may take: a reserved word, or a word the routes or the
-- product use ("arcade" itself among them).
CREATE OR REPLACE FUNCTION private.arcade_slug_reserved(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select private.arcade_reserved_words(value) or value in (
    'arcade', 'play', 'test', 'review', 'new', 'search', 'settings', 'developers',
    'developer', 'docs', 'api', 'app', 'apps', 'game', 'games', 'moderation',
    'account', 'auth', 'signin', 'signup', 'help', 'about', 'terms', 'privacy',
    'legal', 'jwks', 'uloggd'
  )
$$;

-- The ClassInd minimum age of a rating, as src/features/games/age-ratings.ts
-- defines it (L is 0).
CREATE OR REPLACE FUNCTION private.arcade_rating_age(rating text)
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case rating
    when 'L' then 0 when '10' then 10 when '12' then 12
    when '14' then 14 when '16' then 16 when '18' then 18
  end
$$;

-- Text a person reads in uloggd's own interface: no control characters (tab
-- and line breaks only where several lines are allowed), no bidi controls
-- that could make one text read as another, no zero-width characters.
CREATE OR REPLACE FUNCTION private.arcade_plain_text(value text, multiline boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select value is not null and value !~ (
    case when multiline
      then '[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]'
      else '[\u0001-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]'
    end
  )
$$;

-- A nickname: 2 to 32 characters, plain, without leading or trailing
-- whitespace, and none of the characters that draw nothing or a blank (the
-- soft hyphen, the combining grapheme joiner, the Hangul fillers, the Khmer
-- and Mongolian invisible marks, the interlinear annotation marks, the tag
-- characters): a nickname reaches the game and Settings, where those read
-- as no name. nicknameAllowed() in src/features/arcade/contracts.ts answers
-- the form early; this is the rule that holds.
CREATE OR REPLACE FUNCTION private.arcade_nickname_valid(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    char_length(value) BETWEEN 2 AND 32
    and private.arcade_plain_text(value, false)
    and value !~ '[\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u3164\uffa0\ufff9-\ufffb\U000e0000-\U000e007f]'
    and value !~ '^[[:space:]\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]'
    and value !~ '[[:space:]\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$',
    false
  )
$$;

-- A host a release may name (3.1): lowercase LDH labels, at least two, at
-- most 253 characters, not an IP literal, no IDN in phase 1, none of the
-- special-use names, nothing of uloggd's or its hosting's.
CREATE OR REPLACE FUNCTION private.arcade_host_valid(host text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    host ~ '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'
    and char_length(host) <= 253
    and host !~ '\.[0-9]+$'
    and host !~ '(^|\.)xn--'
    and host !~ '(^|\.)(localhost|local|internal|lan|home\.arpa|test|example|invalid|onion)$'
    and host <> 'blob.squarecloud.dev'
    and host !~ '(^|\.)squareweb\.app$'
    and not private.arcade_names_uloggd(host),
    false
  )
$$;

-- An origin a release may use. https with a valid host and no port (443 is
-- the only port 3.1 allows, and the canonical origin omits it); or http on a
-- loopback name with a port, which only the end-to-end tests use
-- (arcade-contract.md section 2): the TypeScript rules refuse loopback
-- outside ULOGGD_E2E=1.
CREATE OR REPLACE FUNCTION private.arcade_origin_valid(origin text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    case
      when origin ~ '^https://[^/:?#]+$'
        then private.arcade_host_valid(substr(origin, 9))
      when origin ~ '^http://(?:localhost|127\.0\.0\.1|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+localhost):[1-9][0-9]{0,4}$'
        then not private.arcade_names_uloggd(origin)
          and substring(origin from ':([0-9]+)$')::integer <= 65535
      else false
    end,
    false
  )
$$;

-- The path of a release's URL (3.1): normalised, at most 256 characters, no
-- dot segments, no doubled or encoded slashes, no query or fragment.
CREATE OR REPLACE FUNCTION private.arcade_path_valid(path text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    path ~ '^/'
    and char_length(path) <= 256
    and path !~ '[[:space:]\\?#\u0001-\u001f\u007f-\u009f]'
    and pg_catalog.strpos(path, '..') = 0
    and pg_catalog.strpos(path, '//') = 0
    and path !~* '%(2e|2f|5c|00)',
    false
  )
$$;

-- The origin part of a URL, or null.
CREATE OR REPLACE FUNCTION private.arcade_url_origin(url text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select substring(url from '^(https?://[^/?#]+)')
$$;

-- A whole entry or data events URL: a valid origin followed by a valid path.
CREATE OR REPLACE FUNCTION private.arcade_url_valid(url text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    char_length(url) <= 512
    and private.arcade_origin_valid(private.arcade_url_origin(url))
    and private.arcade_path_valid(substr(url, char_length(private.arcade_url_origin(url)) + 1)),
    false
  )
$$;

-- The host of an origin.
CREATE OR REPLACE FUNCTION private.arcade_origin_host(origin text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select substring(origin from '^https?://([^:/?#]+)')
$$;

-- A link shown on the store page: https, an ASCII host, plain text.
CREATE OR REPLACE FUNCTION private.arcade_https_url(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    value ~* '^https://[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?(?:[/?#][^[:space:]]*)?$'
    and char_length(value) <= 512
    and private.arcade_plain_text(value, false),
    false
  )
$$;

-- The controller's privacy contact: an email address or an https page.
CREATE OR REPLACE FUNCTION private.arcade_privacy_contact_valid(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    (value ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      and char_length(value) <= 254
      and private.arcade_plain_text(value, false))
    or private.arcade_https_url(value),
    false
  )
$$;

-- A listing's description: `default_locale` and text per locale, at most
-- 2000 characters each, plain text with line breaks, the default one
-- present.
CREATE OR REPLACE FUNCTION private.arcade_description_valid(value jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    jsonb_typeof(value) = 'object'
    and value ->> 'default_locale' in ('pt-BR', 'en', 'es')
    and jsonb_typeof(value -> 'default_locale') = 'string'
    and not exists (
      select 1 from jsonb_object_keys(value) as k(key)
       where k.key not in ('default_locale', 'pt-BR', 'en', 'es')
    )
    and not exists (
      select 1 from jsonb_each(value) as e(key, text_value)
       where e.key <> 'default_locale'
         and (
           jsonb_typeof(e.text_value) <> 'string'
           or char_length(e.text_value #>> '{}') > 2000
           or not private.arcade_plain_text(e.text_value #>> '{}', true)
         )
    )
    and char_length(btrim(coalesce(value ->> (value ->> 'default_locale'), ''))) > 0,
    false
  )
$$;

-- The fixed list of store tags. The interface labels each in three locales.
CREATE OR REPLACE FUNCTION private.arcade_tags()
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select array[
    'action', 'adventure', 'arcade', 'board', 'card', 'casual', 'educational',
    'fighting', 'horror', 'idle', 'music', 'platformer', 'puzzle', 'racing',
    'retro', 'rhythm', 'roguelike', 'rpg', 'sandbox', 'shooter', 'simulation',
    'sports', 'strategy', 'tower-defense', 'trivia', 'visual-novel', 'word'
  ]::text[]
$$;

-- A release's declared third parties: at most 20 of {origin, purpose}, each
-- origin an https origin a release could use, each purpose 1 to 200
-- characters.
CREATE OR REPLACE FUNCTION private.arcade_third_parties_valid(value jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    jsonb_typeof(value) = 'array'
    and jsonb_array_length(value) <= 20
    and not exists (
      select 1 from jsonb_array_elements(value) as e(item)
       where jsonb_typeof(e.item) <> 'object'
          or (select count(*) from jsonb_object_keys(e.item)) <> 2
          or jsonb_typeof(e.item -> 'origin') is distinct from 'string'
          or jsonb_typeof(e.item -> 'purpose') is distinct from 'string'
          or e.item ->> 'origin' !~ '^https://'
          or not private.arcade_origin_valid(e.item ->> 'origin')
          or char_length(btrim(e.item ->> 'purpose')) NOT BETWEEN 1 AND 200
          or not private.arcade_plain_text(e.item ->> 'purpose', false)
    ),
    false
  )
$$;

-- Where a refused list of third parties goes wrong, named as the release
-- form names its inputs (zod's path), so the refusal's DETAIL marks the
-- row: `third_parties.<n>.origin` or `.purpose` of the first element that
-- fails, `third_parties.<n>` for an element of the wrong shape, and
-- `third_parties` for the list itself.
CREATE OR REPLACE FUNCTION private.arcade_third_party_field(value jsonb)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce((
    select 'third_parties.' || (f.at - 1)::text || f.fault
      from (
        select e.at, case
            when jsonb_typeof(e.item) <> 'object' then ''
            when (select count(*) from jsonb_object_keys(e.item)) <> 2
              or jsonb_typeof(e.item -> 'origin') is distinct from 'string'
              or jsonb_typeof(e.item -> 'purpose') is distinct from 'string' then ''
            when e.item ->> 'origin' !~ '^https://'
              or not private.arcade_origin_valid(e.item ->> 'origin') then '.origin'
            when char_length(btrim(e.item ->> 'purpose')) NOT BETWEEN 1 AND 200
              or not private.arcade_plain_text(e.item ->> 'purpose', false) then '.purpose'
          end as fault
          from jsonb_array_elements(case
              when jsonb_typeof(value) is distinct from 'array' then '[]'::jsonb
              when jsonb_array_length(value) > 20 then '[]'::jsonb
              else value
            end) with ordinality as e(item, at)
      ) as f
     where f.fault is not null
     order by f.at
     limit 1
  ), 'third_parties')
$$;

-- A JSON array of strings as a text array without repeats, in first-seen
-- order; null for anything else.
CREATE OR REPLACE FUNCTION private.arcade_json_strings(value jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case
    when jsonb_typeof(value) <> 'array' then null
    when exists (select 1 from jsonb_array_elements(value) e(item) where jsonb_typeof(e.item) <> 'string') then null
    else coalesce((
      select array_agg(first.item order by first.at)
        from (
          select t.item, min(t.at) as at
            from jsonb_array_elements_text(value) with ordinality as t(item, at)
           group by t.item
        ) as first
    ), '{}'::text[])
  end
$$;

-- The checker's answer, read defensively: whatever is not what it should be
-- reads as nothing.
CREATE OR REPLACE FUNCTION private.arcade_json_bool(value jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case when jsonb_typeof(value) = 'boolean' then value::boolean end
$$;

CREATE OR REPLACE FUNCTION private.arcade_json_int(value jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case
    when jsonb_typeof(value) = 'number' and (value #>> '{}') ~ '^[0-9]{1,9}$'
      then (value #>> '{}')::integer
  end
$$;

CREATE OR REPLACE FUNCTION private.arcade_json_text(value jsonb, cap integer)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case when jsonb_typeof(value) = 'string' then left(value #>> '{}', cap) end
$$;

CREATE OR REPLACE FUNCTION private.arcade_json_texts(value jsonb, items integer, cap integer)
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce((
    select array_agg(left(t.item #>> '{}', cap) order by t.at)
      from jsonb_array_elements(case when jsonb_typeof(value) = 'array' then value else '[]'::jsonb end)
           with ordinality as t(item, at)
     where jsonb_typeof(t.item) = 'string' and t.at <= items
  ), '{}'::text[])
$$;

-- The origins a release declares as third parties, in its order.
CREATE OR REPLACE FUNCTION private.arcade_third_party_origins(third_parties jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(array_agg(t.item ->> 'origin' order by t.at), '{}'::text[])
    from jsonb_array_elements(case when jsonb_typeof(third_parties) = 'array' then third_parties else '[]'::jsonb end)
         with ordinality as t(item, at)
   where jsonb_typeof(t.item -> 'origin') = 'string'
$$;

-- Addresses the checker resolved; anything that does not parse is dropped.
CREATE OR REPLACE FUNCTION private.arcade_json_inets(value jsonb)
RETURNS inet[] LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
declare
  item text;
  found_addresses inet[] := '{}';
begin
  foreach item in array private.arcade_json_texts(value, 50, 64) loop
    begin
      found_addresses := found_addresses || item::inet;
    exception when others then
      null;
    end;
  end loop;
  return found_addresses;
end;
$$;

-- An empty Signals object (arcade-contract.md section 4), under whatever a
-- check stored.
CREATE OR REPLACE FUNCTION private.arcade_empty_signals()
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select jsonb_build_object(
    'script_origins', '[]'::jsonb, 'frame_origins', '[]'::jsonb,
    'form_actions', '[]'::jsonb, 'connect_hints', '[]'::jsonb,
    'meta_refresh', '[]'::jsonb, 'password_fields', 0, 'payment_fields', 0,
    'clickfix', '[]'::jsonb, 'tracker_origins', '[]'::jsonb,
    'undeclared_origins', '[]'::jsonb, 'uloggd_lookalike', false,
    'sdk_version', null, 'scripts_scanned', 0
  )
$$;

-- 22 base64url characters from 122 random bits: the frame id of a launch.
CREATE OR REPLACE FUNCTION private.arcade_frame_id()
RETURNS text LANGUAGE sql VOLATILE SET search_path = ''
AS $$
  select pg_catalog.translate(
    pg_catalog.rtrim(pg_catalog.encode(pg_catalog.decode(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='),
    '+/', '-_'
  )
$$;

-- A nickname to start from (4.6): an adjective, a noun and two digits, in
-- the launch's locale, in the order the language puts them. The adjectives
-- of pt-BR and es are the same for every gender, so any pair agrees.
CREATE OR REPLACE FUNCTION private.arcade_suggested_nickname(launch_locale text)
RETURNS text LANGUAGE sql VOLATILE SET search_path = ''
AS $$
  with words as (
    select
      case launch_locale
        when 'en' then array['Swift', 'Happy', 'Bold', 'Gentle', 'Loyal', 'Clever', 'Nimble', 'Brave',
                             'Strong', 'Bright', 'Calm', 'Lucky', 'Noble', 'Free', 'Quiet', 'Witty']
        when 'es' then array['Veloz', 'Feliz', 'Audaz', 'Gentil', 'Leal', 'Sutil', 'Ágil', 'Fiel',
                             'Fuerte', 'Valiente', 'Alegre', 'Libre', 'Noble', 'Hábil', 'Jovial', 'Cortés']
        else array['Veloz', 'Feliz', 'Audaz', 'Gentil', 'Leal', 'Sutil', 'Ágil', 'Fiel',
                   'Forte', 'Valente', 'Alegre', 'Livre', 'Nobre', 'Hábil', 'Jovial', 'Cortês']
      end as adjectives,
      case launch_locale
        when 'en' then array['Otter', 'Fox', 'Owl', 'Wolf', 'Tiger', 'Falcon', 'Panda', 'Comet',
                             'Pixel', 'Dragon', 'Dolphin', 'Toucan', 'Jaguar', 'Capybara', 'Squirrel', 'Rocket']
        when 'es' then array['Nutria', 'Zorro', 'Búho', 'Lobo', 'Tigre', 'Halcón', 'Panda', 'Cometa',
                             'Píxel', 'Dragón', 'Delfín', 'Tucán', 'Jaguar', 'Capibara', 'Ardilla', 'Cohete']
        else array['Lontra', 'Raposa', 'Coruja', 'Lobo', 'Tigre', 'Falcão', 'Panda', 'Cometa',
                   'Pixel', 'Dragão', 'Golfinho', 'Tucano', 'Jaguar', 'Capivara', 'Esquilo', 'Foguete']
      end as nouns
  ), picked as (
    select
      w.adjectives[1 + floor(random() * 16)::integer] as adjective,
      w.nouns[1 + floor(random() * 16)::integer] as noun,
      lpad(floor(random() * 100)::integer::text, 2, '0') as digits
    from words w
  )
  select case when launch_locale = 'en'
    then p.adjective || p.noun || p.digits
    else p.noun || p.adjective || p.digits
  end
  from picked p
$$;

REVOKE ALL ON FUNCTION
  private.arcade_fold(text), private.arcade_skeleton(text),
  private.arcade_names_uloggd(text), private.arcade_reserved_words(text),
  private.arcade_slug_reserved(text), private.arcade_rating_age(text),
  private.arcade_plain_text(text, boolean), private.arcade_nickname_valid(text),
  private.arcade_host_valid(text), private.arcade_origin_valid(text),
  private.arcade_path_valid(text), private.arcade_url_origin(text),
  private.arcade_url_valid(text), private.arcade_origin_host(text),
  private.arcade_https_url(text), private.arcade_privacy_contact_valid(text),
  private.arcade_description_valid(jsonb), private.arcade_tags(),
  private.arcade_third_parties_valid(jsonb), private.arcade_third_party_field(jsonb),
  private.arcade_json_strings(jsonb),
  private.arcade_json_bool(jsonb), private.arcade_json_int(jsonb),
  private.arcade_json_text(jsonb, integer), private.arcade_json_texts(jsonb, integer, integer),
  private.arcade_json_inets(jsonb), private.arcade_third_party_origins(jsonb),
  private.arcade_empty_signals(),
  private.arcade_frame_id(), private.arcade_suggested_nickname(text)
FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. Tables.
-- ---------------------------------------------------------------------------

-- An Arcade app. Its id is the developer app's id at enable time, not a
-- foreign key: the row outlives the developer app (removed apps keep their
-- evidence for 180 days), and the id is never given again.
CREATE TABLE IF NOT EXISTS public.arcade_apps (
  id uuid PRIMARY KEY,
  developer_app_id uuid
    CONSTRAINT arcade_apps_developer_app_key UNIQUE
    REFERENCES public.developer_apps(id) ON DELETE SET NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  slug text NOT NULL
    CONSTRAINT arcade_apps_slug_key UNIQUE
    CONSTRAINT arcade_apps_slug_format CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  status text NOT NULL DEFAULT 'draft'
    CONSTRAINT arcade_apps_status_known CHECK (status IN ('draft', 'listed', 'hidden', 'suspended', 'removed')),
  hidden_reason text,
  -- A rating increase takes effect when the listing is submitted, before it
  -- is approved (arcade.md 2.2): launches use the larger of this and the
  -- approved listing's rating.
  age_rating_floor text
    CONSTRAINT arcade_apps_age_rating_floor CHECK (age_rating_floor IS NULL OR age_rating_floor IN ('L', '10', '12', '14', '16')),
  live_release_id uuid,
  previous_live_release_id uuid,
  approved_listing_id uuid,
  rereview_requested_at timestamptz,
  next_check_at timestamptz,
  first_failure_at timestamptz,
  report_check_at timestamptz,
  -- When the owner was last emailed that data events are failing: at most
  -- one such email a day while failures go on (5.5).
  data_events_mailed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  listed_at timestamptz,
  removed_at timestamptz,
  removed_reason text,
  CONSTRAINT arcade_apps_hidden_reason CHECK (
    (status = 'hidden') = (hidden_reason IS NOT NULL)
    AND (hidden_reason IS NULL OR hidden_reason IN ('invariant', 'provider_change'))
  ),
  CONSTRAINT arcade_apps_removed CHECK (
    (status = 'removed') = (removed_at IS NOT NULL)
    AND (status = 'removed') = (removed_reason IS NOT NULL)
    AND (removed_reason IS NULL OR removed_reason IN ('owner', 'account_deleted'))
  )
);
CREATE INDEX IF NOT EXISTS arcade_apps_profile_idx ON public.arcade_apps (profile_id);
CREATE INDEX IF NOT EXISTS arcade_apps_recheck_idx
  ON public.arcade_apps (next_check_at)
  WHERE status IN ('listed', 'hidden') AND live_release_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS arcade_apps_listed_idx
  ON public.arcade_apps (listed_at DESC)
  WHERE status = 'listed';
CREATE INDEX IF NOT EXISTS arcade_apps_removed_idx
  ON public.arcade_apps (removed_at)
  WHERE status = 'removed';

-- A revision of the store page. One draft at a time; from submission on it
-- never changes (the trigger below), and players see only the approved one.
CREATE TABLE IF NOT EXISTS public.arcade_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  number integer NOT NULL CONSTRAINT arcade_listings_number_positive CHECK (number > 0),
  status text NOT NULL DEFAULT 'draft'
    CONSTRAINT arcade_listings_status_known CHECK (
      status IN ('draft', 'submitted', 'in_review', 'approved', 'rejected', 'superseded')
    ),
  name text NOT NULL CONSTRAINT arcade_listings_name CHECK (
    char_length(name) BETWEEN 2 AND 40 AND name = btrim(name) AND private.arcade_plain_text(name, false)
  ),
  tagline text NOT NULL DEFAULT '' CONSTRAINT arcade_listings_tagline CHECK (
    char_length(tagline) <= 80 AND tagline = btrim(tagline) AND private.arcade_plain_text(tagline, false)
  ),
  description jsonb NOT NULL CONSTRAINT arcade_listings_description CHECK (private.arcade_description_valid(description)),
  tags text[] NOT NULL DEFAULT '{}'
    CONSTRAINT arcade_listings_tags CHECK (cardinality(tags) <= 5 AND tags <@ private.arcade_tags()),
  age_rating text NOT NULL CONSTRAINT arcade_listings_age_rating CHECK (age_rating IN ('L', '10', '12', '14', '16')),
  orientation text NOT NULL DEFAULT 'any'
    CONSTRAINT arcade_listings_orientation CHECK (orientation IN ('any', 'landscape', 'portrait')),
  platforms text[] NOT NULL CONSTRAINT arcade_listings_platforms CHECK (
    cardinality(platforms) BETWEEN 1 AND 2 AND platforms <@ ARRAY['desktop', 'mobile']::text[]
  ),
  privacy_url text NOT NULL CONSTRAINT arcade_listings_privacy_url CHECK (private.arcade_https_url(privacy_url)),
  terms_url text CONSTRAINT arcade_listings_terms_url CHECK (terms_url IS NULL OR private.arcade_https_url(terms_url)),
  support_url text NOT NULL CONSTRAINT arcade_listings_support_url CHECK (private.arcade_https_url(support_url)),
  controller_name text NOT NULL CONSTRAINT arcade_listings_controller_name CHECK (
    char_length(controller_name) BETWEEN 2 AND 120
    AND controller_name = btrim(controller_name)
    AND private.arcade_plain_text(controller_name, false)
  ),
  controller_country text NOT NULL CONSTRAINT arcade_listings_controller_country CHECK (controller_country ~ '^[A-Z]{2}$'),
  privacy_contact text NOT NULL CONSTRAINT arcade_listings_privacy_contact CHECK (private.arcade_privacy_contact_valid(privacy_contact)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  CONSTRAINT arcade_listings_number_key UNIQUE (app_id, number)
);
CREATE UNIQUE INDEX IF NOT EXISTS arcade_listings_one_draft_idx
  ON public.arcade_listings (app_id) WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS arcade_listings_pending_idx
  ON public.arcade_listings (status, submitted_at) WHERE status IN ('submitted', 'in_review');

-- The images of a listing revision. Icon and tile are processed as avatars
-- (`avatars/` keys), cover and screenshots with the layout preset (`layout/`
-- keys), so no new media prefix exists. A new draft copies the rows of the
-- revision it starts from; a key two rows share is deleted from storage only
-- when neither holds it (media_is_referenced).
CREATE TABLE IF NOT EXISTS public.arcade_app_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.arcade_listings(id) ON DELETE CASCADE,
  -- The account whose prefix holds the key. Its deletion deletes the rows,
  -- which queues the objects for cleanup like every other image it had.
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT arcade_app_media_kind CHECK (kind IN ('icon', 'tile', 'cover', 'screenshot')),
  position smallint NOT NULL CONSTRAINT arcade_app_media_position CHECK (
    (kind = 'screenshot' AND position BETWEEN 0 AND 5) OR (kind <> 'screenshot' AND position = 0)
  ),
  image_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arcade_app_media_valid CHECK (
    image_url !~ '^https://'
    AND public.valid_media_reference(
      image_url, profile_id, CASE WHEN kind IN ('icon', 'tile') THEN 'avatars' ELSE 'layout' END
    )
  ),
  CONSTRAINT arcade_app_media_slot_key UNIQUE (listing_id, kind, position)
);
CREATE INDEX IF NOT EXISTS arcade_app_media_key_idx ON public.arcade_app_media (image_url);
CREATE INDEX IF NOT EXISTS arcade_app_media_app_idx ON public.arcade_app_media (app_id);
CREATE INDEX IF NOT EXISTS arcade_app_media_profile_idx ON public.arcade_app_media (profile_id);

-- What a moderator reviews: the URL of the game on the developer's origin,
-- what it may ask for, and what it declares. Editable as a draft; from
-- submission on only the status, decision, approval and claim columns
-- change (the trigger below).
CREATE TABLE IF NOT EXISTS public.arcade_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  number integer NOT NULL CONSTRAINT arcade_releases_number_positive CHECK (number > 0),
  status text NOT NULL DEFAULT 'draft'
    CONSTRAINT arcade_releases_status_known CHECK (
      status IN ('draft', 'submitted', 'in_review', 'approved', 'rejected', 'withdrawn', 'revoked')
    ),
  entry_url text NOT NULL,
  -- The grammar of 3.1 again, so no path can store an origin the frame
  -- policy would have to refuse: an https LDH host without "uloggd", or a
  -- loopback http origin for the end-to-end tests.
  entry_origin text NOT NULL CONSTRAINT arcade_releases_entry_origin CHECK (private.arcade_origin_valid(entry_origin)),
  entry_path text NOT NULL CONSTRAINT arcade_releases_entry_path CHECK (private.arcade_path_valid(entry_path)),
  capabilities text[] NOT NULL DEFAULT '{}'
    CONSTRAINT arcade_releases_capabilities CHECK (capabilities <@ ARRAY['pointer-lock', 'background-audio']::text[]),
  scopes text[] NOT NULL DEFAULT '{}'
    CONSTRAINT arcade_releases_scopes CHECK (scopes <@ ARRAY['identify']::text[]),
  orientation text NOT NULL DEFAULT 'any'
    CONSTRAINT arcade_releases_orientation CHECK (orientation IN ('any', 'landscape', 'portrait')),
  platforms text[] NOT NULL CONSTRAINT arcade_releases_platforms CHECK (
    cardinality(platforms) BETWEEN 1 AND 2 AND platforms <@ ARRAY['desktop', 'mobile']::text[]
  ),
  third_parties jsonb NOT NULL DEFAULT '[]'::jsonb
    CONSTRAINT arcade_releases_third_parties CHECK (private.arcade_third_parties_valid(third_parties)),
  data_events_url text CONSTRAINT arcade_releases_data_events_url CHECK (
    data_events_url IS NULL OR private.arcade_url_valid(data_events_url)
  ),
  notes text NOT NULL DEFAULT ''
    CONSTRAINT arcade_releases_notes CHECK (char_length(notes) <= 2000 AND private.arcade_plain_text(notes, true)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  approved_at timestamptz,
  approved_check_id uuid,
  approved_entry_sha256 text CONSTRAINT arcade_releases_approved_sha CHECK (
    approved_entry_sha256 IS NULL OR approved_entry_sha256 ~ '^[0-9a-f]{64}$'
  ),
  approved_fingerprint jsonb CONSTRAINT arcade_releases_approved_fingerprint CHECK (
    approved_fingerprint IS NULL OR jsonb_typeof(approved_fingerprint) = 'object'
  ),
  -- When this release last became live, so a rollback can tell the
  -- immediately previous live release from an older one (3.4).
  went_live_at timestamptz,
  review_claimed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_claimed_until timestamptz,
  CONSTRAINT arcade_releases_number_key UNIQUE (app_id, number),
  CONSTRAINT arcade_releases_entry_url CHECK (
    char_length(entry_url) <= 512 AND entry_url = entry_origin || entry_path
  ),
  CONSTRAINT arcade_releases_data_events_required CHECK (
    NOT ('identify' = ANY (scopes)) OR data_events_url IS NOT NULL
  )
);
CREATE INDEX IF NOT EXISTS arcade_releases_app_idx ON public.arcade_releases (app_id, status);
CREATE INDEX IF NOT EXISTS arcade_releases_origin_idx ON public.arcade_releases (entry_origin);
CREATE INDEX IF NOT EXISTS arcade_releases_pending_idx
  ON public.arcade_releases (status, submitted_at) WHERE status IN ('submitted', 'in_review');

-- One row per server-side check of a release's URL (3.3), kept 180 days.
-- The URL is copied from the release when the check begins: the check
-- fetches what the database says, never what a request says.
CREATE TABLE IF NOT EXISTS public.arcade_url_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  release_id uuid NOT NULL REFERENCES public.arcade_releases(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  kind text NOT NULL CONSTRAINT arcade_url_checks_kind CHECK (
    kind IN ('manual', 'submit', 'approval', 'make_live', 'staff', 'scheduled', 'report')
  ),
  url text NOT NULL,
  origin text NOT NULL,
  data_events_url text,
  check_token uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  pending_until timestamptz NOT NULL,
  completed_at timestamptz,
  proof_ok boolean,
  redirect_ok boolean,
  framing_ok boolean,
  passed boolean GENERATED ALWAYS AS (
    completed_at IS NOT NULL
    AND coalesce(proof_ok, false) AND coalesce(redirect_ok, false) AND coalesce(framing_ok, false)
  ) STORED,
  status_code integer,
  location text,
  content_type text,
  x_frame_options text,
  frame_ancestors text,
  hsts text,
  entry_sha256 text CONSTRAINT arcade_url_checks_entry_sha CHECK (entry_sha256 IS NULL OR entry_sha256 ~ '^[0-9a-f]{64}$'),
  addresses inet[] NOT NULL DEFAULT '{}',
  cname_chain text[] NOT NULL DEFAULT '{}',
  tls_issuer text,
  tls_spki_sha256 text,
  provider text,
  signals jsonb NOT NULL DEFAULT '{}'::jsonb,
  data_events_check jsonb,
  error text
);
CREATE INDEX IF NOT EXISTS arcade_url_checks_release_idx
  ON public.arcade_url_checks (release_id, completed_at DESC);
CREATE INDEX IF NOT EXISTS arcade_url_checks_app_idx
  ON public.arcade_url_checks (app_id, created_at DESC);
CREATE INDEX IF NOT EXISTS arcade_url_checks_created_idx
  ON public.arcade_url_checks (created_at);

-- Reviews of releases, listing revisions and re-reviews. A claim is a row
-- without a decision; its persona (a pairwise subject and a nickname of its
-- own, never the staff account) is what the reviewer's plays carry. The
-- staff functions that claim and decide are 0128's; this file reads the open
-- claim for review launches.
CREATE TABLE IF NOT EXISTS public.arcade_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CONSTRAINT arcade_reviews_kind CHECK (kind IN ('release', 'listing', 'rereview')),
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  release_id uuid REFERENCES public.arcade_releases(id) ON DELETE CASCADE,
  listing_id uuid REFERENCES public.arcade_listings(id) ON DELETE CASCADE,
  reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision text CONSTRAINT arcade_reviews_decision CHECK (
    decision IS NULL OR decision IN ('approved', 'rejected', 'passed', 'suspended')
  ),
  reasons text[] NOT NULL DEFAULT '{}',
  note_to_developer text CONSTRAINT arcade_reviews_note CHECK (note_to_developer IS NULL OR char_length(note_to_developer) <= 2000),
  staff_note text CONSTRAINT arcade_reviews_staff_note CHECK (staff_note IS NULL OR char_length(staff_note) <= 2000),
  checklist jsonb,
  check_id uuid REFERENCES public.arcade_url_checks(id) ON DELETE SET NULL,
  persona_subject uuid,
  persona_nickname text CONSTRAINT arcade_reviews_persona_nickname CHECK (
    persona_nickname IS NULL OR private.arcade_nickname_valid(persona_nickname)
  ),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  claimed_until timestamptz,
  decided_at timestamptz,
  CONSTRAINT arcade_reviews_target CHECK (
    (kind <> 'release' OR release_id IS NOT NULL) AND (kind <> 'listing' OR listing_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS arcade_reviews_release_idx
  ON public.arcade_reviews (release_id, claimed_at DESC) WHERE release_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS arcade_reviews_listing_idx
  ON public.arcade_reviews (listing_id, claimed_at DESC) WHERE listing_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS arcade_reviews_app_idx ON public.arcade_reviews (app_id, claimed_at DESC);
CREATE INDEX IF NOT EXISTS arcade_reviews_reviewer_idx
  ON public.arcade_reviews (reviewer_id) WHERE decided_at IS NULL;

-- The first-play notice, accepted per app and origin (4.6): a new origin
-- asks again. Recorded before any pairwise subject exists.
CREATE TABLE IF NOT EXISTS public.arcade_notices (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  origin text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, app_id, origin)
);
CREATE INDEX IF NOT EXISTS arcade_notices_app_idx ON public.arcade_notices (app_id);

-- A player's consent to an app: the pairwise subject the game knows them by,
-- the nickname, the scopes, and the proof of what they agreed to (the
-- consent text's version and the sha256 of the text shown, art. 8 §2).
-- Revoking keeps the subject; forgetting deletes the row, so the next grant
-- has a new one.
CREATE TABLE IF NOT EXISTS public.arcade_grants (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  subject uuid NOT NULL DEFAULT gen_random_uuid(),
  nickname text NOT NULL CONSTRAINT arcade_grants_nickname CHECK (private.arcade_nickname_valid(nickname)),
  scopes text[] NOT NULL CONSTRAINT arcade_grants_scopes CHECK (
    cardinality(scopes) >= 1 AND scopes <@ ARRAY['identify']::text[]
  ),
  consent_version text NOT NULL CONSTRAINT arcade_grants_consent_version CHECK (consent_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  consent_sha256 text NOT NULL CONSTRAINT arcade_grants_consent_sha CHECK (consent_sha256 ~ '^[0-9a-f]{64}$'),
  granted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (profile_id, app_id),
  CONSTRAINT arcade_grants_subject_key UNIQUE (app_id, subject)
);

-- One row per launch (the instance id), kept 90 days. A deleted account's
-- plays stay, without the account (anonymised).
CREATE TABLE IF NOT EXISTS public.arcade_plays (
  id uuid PRIMARY KEY,
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  release_id uuid NOT NULL REFERENCES public.arcade_releases(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  role text NOT NULL CONSTRAINT arcade_plays_role CHECK (role IN ('player', 'owner', 'reviewer')),
  mode text NOT NULL CONSTRAINT arcade_plays_mode CHECK (mode IN ('live', 'test')),
  origin text NOT NULL,
  frame_id text NOT NULL CONSTRAINT arcade_plays_frame_id CHECK (frame_id ~ '^[A-Za-z0-9_-]{22}$'),
  platform text CONSTRAINT arcade_plays_platform CHECK (platform IS NULL OR platform IN ('desktop', 'mobile')),
  locale text CONSTRAINT arcade_plays_locale CHECK (locale IS NULL OR locale IN ('pt-BR', 'en', 'es')),
  -- The store page revision the launch showed, which the consent names
  -- even if a newer one is approved while the game runs.
  listing_id uuid REFERENCES public.arcade_listings(id),
  review_id uuid REFERENCES public.arcade_reviews(id) ON DELETE SET NULL,
  persona_subject uuid,
  persona_nickname text,
  persona_scopes text[],
  sdk_version text CONSTRAINT arcade_plays_sdk_version CHECK (sdk_version IS NULL OR char_length(sdk_version) <= 32),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  active_seconds integer NOT NULL DEFAULT 0 CONSTRAINT arcade_plays_active_seconds CHECK (active_seconds >= 0),
  tokens_issued integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS arcade_plays_profile_idx ON public.arcade_plays (profile_id, started_at DESC);
CREATE INDEX IF NOT EXISTS arcade_plays_app_idx ON public.arcade_plays (app_id, started_at DESC);
CREATE INDEX IF NOT EXISTS arcade_plays_review_idx ON public.arcade_plays (review_id) WHERE review_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS arcade_plays_seen_idx ON public.arcade_plays (last_seen_at);
-- For the foreign key's check when a removed game's listings are pruned.
CREATE INDEX IF NOT EXISTS arcade_plays_listing_idx ON public.arcade_plays (listing_id);

-- The app's timeline. System events (auto-hide, a provider change) have no
-- actor, which is why they live here and not in moderation_actions, whose
-- moderator is required. The owner reads it through arcade_owner_view,
-- without actors or metadata.
CREATE TABLE IF NOT EXISTS public.arcade_app_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  app_id uuid NOT NULL REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT arcade_app_events_kind CHECK (kind IN (
    'enabled', 'submitted', 'listing_submitted', 'withdrawn', 'live', 'rolled_back',
    'auto_hidden', 'relisted', 'provider_changed', 'origin_claimed',
    'approved', 'rejected', 'listing_approved', 'listing_rejected',
    'rereview_scheduled', 'rereview_passed', 'suspended', 'restored',
    'flagged', 'unflagged', 'banned', 'removed'
  )),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  release_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arcade_app_events_app_idx ON public.arcade_app_events (app_id, at DESC);

-- The kill switch (10.5): a global flag stops every game, an app flag one.
-- A flag is cleared, never deleted, so the audit keeps both moments.
CREATE TABLE IF NOT EXISTS private.arcade_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level text NOT NULL CONSTRAINT arcade_flags_level CHECK (level IN ('global', 'app')),
  app_id uuid REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  reason text NOT NULL CONSTRAINT arcade_flags_reason CHECK (char_length(reason) BETWEEN 1 AND 1000),
  set_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  set_at timestamptz NOT NULL DEFAULT now(),
  cleared_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cleared_at timestamptz,
  CONSTRAINT arcade_flags_target CHECK ((level = 'global') = (app_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS arcade_flags_one_active_idx
  ON private.arcade_flags (level, coalesce(app_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE cleared_at IS NULL;
ALTER TABLE private.arcade_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arcade_flags FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- The references that close the circle between apps, releases, listings and
-- checks, added once the tables exist.
DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arcade_apps_live_release_fkey') THEN
    ALTER TABLE public.arcade_apps ADD CONSTRAINT arcade_apps_live_release_fkey
      FOREIGN KEY (live_release_id) REFERENCES public.arcade_releases(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arcade_apps_previous_live_release_fkey') THEN
    ALTER TABLE public.arcade_apps ADD CONSTRAINT arcade_apps_previous_live_release_fkey
      FOREIGN KEY (previous_live_release_id) REFERENCES public.arcade_releases(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arcade_apps_approved_listing_fkey') THEN
    ALTER TABLE public.arcade_apps ADD CONSTRAINT arcade_apps_approved_listing_fkey
      FOREIGN KEY (approved_listing_id) REFERENCES public.arcade_listings(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arcade_releases_approved_check_fkey') THEN
    ALTER TABLE public.arcade_releases ADD CONSTRAINT arcade_releases_approved_check_fkey
      FOREIGN KEY (approved_check_id) REFERENCES public.arcade_url_checks(id) ON DELETE SET NULL;
  END IF;
END
$constraints$;

-- Row level security. Nobody writes these tables directly; the functions
-- below are the only writers. Reads: the owner their own app's rows, the
-- player their own, staff the review side. Columns that would tell a
-- developer who reviewed them (who claimed a release, who asked for a staff
-- check) and the check token are not granted at all.
ALTER TABLE public.arcade_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_app_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_url_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_plays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_app_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.arcade_apps, public.arcade_listings, public.arcade_app_media,
  public.arcade_releases, public.arcade_url_checks, public.arcade_reviews,
  public.arcade_notices, public.arcade_grants, public.arcade_plays,
  public.arcade_app_events
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- When a player reported the game or staff asked for a re-review, and when
-- the next re-check is due (which a report brings forward), are not the
-- developer's to know: a cloaking site would serve the checker and the
-- reviewer its clean page, and a reporter could be found in the game's own
-- logs by the minute. Those columns are not granted; staff read them
-- through the definers.
DROP POLICY IF EXISTS arcade_apps_read ON public.arcade_apps;
CREATE POLICY arcade_apps_read ON public.arcade_apps
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()) OR (SELECT private.is_moderator()));
GRANT SELECT (
  id, developer_app_id, profile_id, slug, status, hidden_reason, age_rating_floor,
  live_release_id, previous_live_release_id, approved_listing_id, first_failure_at,
  data_events_mailed_at, created_at, updated_at, listed_at, removed_at, removed_reason
) ON public.arcade_apps TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_listings_read ON public.arcade_listings;
CREATE POLICY arcade_listings_read ON public.arcade_listings
  FOR SELECT TO uloggd_authenticated
  USING (
    EXISTS (SELECT 1 FROM public.arcade_apps a WHERE a.id = app_id AND a.profile_id = (SELECT private.current_profile_id()))
    OR (SELECT private.is_moderator())
  );
GRANT SELECT ON public.arcade_listings TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_app_media_read ON public.arcade_app_media;
CREATE POLICY arcade_app_media_read ON public.arcade_app_media
  FOR SELECT TO uloggd_authenticated
  USING (
    EXISTS (SELECT 1 FROM public.arcade_apps a WHERE a.id = app_id AND a.profile_id = (SELECT private.current_profile_id()))
    OR (SELECT private.is_moderator())
  );
GRANT SELECT ON public.arcade_app_media TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_releases_read ON public.arcade_releases;
CREATE POLICY arcade_releases_read ON public.arcade_releases
  FOR SELECT TO uloggd_authenticated
  USING (
    EXISTS (SELECT 1 FROM public.arcade_apps a WHERE a.id = app_id AND a.profile_id = (SELECT private.current_profile_id()))
    OR (SELECT private.is_moderator())
  );
GRANT SELECT (
  id, app_id, number, status, entry_url, entry_origin, entry_path, capabilities,
  scopes, orientation, platforms, third_parties, data_events_url, notes,
  created_at, updated_at, submitted_at, decided_at, approved_at,
  approved_check_id, approved_entry_sha256, approved_fingerprint, went_live_at
) ON public.arcade_releases TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_url_checks_read ON public.arcade_url_checks;
CREATE POLICY arcade_url_checks_read ON public.arcade_url_checks
  FOR SELECT TO uloggd_authenticated
  USING (
    EXISTS (SELECT 1 FROM public.arcade_apps a WHERE a.id = app_id AND a.profile_id = (SELECT private.current_profile_id()))
    OR (SELECT private.is_moderator())
  );
-- Nor is a check's kind: a `report` check says a player reported the game
-- shortly before, a `staff` one that a reviewer is looking. The owner view
-- and the export show those as `scheduled` (arcade_owner_check_kind).
GRANT SELECT (
  id, app_id, release_id, url, origin, data_events_url, created_at,
  pending_until, completed_at, proof_ok, redirect_ok, framing_ok, passed,
  status_code, location, content_type, x_frame_options, frame_ancestors, hsts,
  entry_sha256, addresses, cname_chain, tls_issuer, tls_spki_sha256, provider,
  signals, data_events_check, error
) ON public.arcade_url_checks TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_reviews_staff_read ON public.arcade_reviews;
CREATE POLICY arcade_reviews_staff_read ON public.arcade_reviews
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));
GRANT SELECT ON public.arcade_reviews TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_notices_own ON public.arcade_notices;
CREATE POLICY arcade_notices_own ON public.arcade_notices
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
GRANT SELECT ON public.arcade_notices TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_grants_own ON public.arcade_grants;
CREATE POLICY arcade_grants_own ON public.arcade_grants
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
GRANT SELECT ON public.arcade_grants TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_plays_own ON public.arcade_plays;
CREATE POLICY arcade_plays_own ON public.arcade_plays
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
GRANT SELECT ON public.arcade_plays TO uloggd_authenticated;

DROP POLICY IF EXISTS arcade_app_events_staff_read ON public.arcade_app_events;
CREATE POLICY arcade_app_events_staff_read ON public.arcade_app_events
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));
GRANT SELECT ON public.arcade_app_events TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 4. Shared rules and triggers.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.arcade_current_settings()
RETURNS private.arcade_settings LANGUAGE sql STABLE SET search_path = ''
AS $$
  select s.* from private.arcade_settings s where s.id
$$;

-- An active site ban (profile_moderation_state), as profile_suspension reads it.
CREATE OR REPLACE FUNCTION private.arcade_profile_banned(target uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select exists (
    select 1 from public.profile_moderation_state s
     where s.profile_id = target
       and (s.banned_until is null or s.banned_until > now())
  )
$$;

CREATE OR REPLACE FUNCTION private.arcade_host_denied(host text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select exists (
    select 1 from private.arcade_host_denylist d
     where d.pattern = host
        or (left(d.pattern, 2) = '*.' and (host = substr(d.pattern, 3) or host like '%.' || substr(d.pattern, 3)))
  )
$$;

-- What a live launch needs of the game itself: listed, with a live release
-- and an approved store page, no kill switch of its own, and the live
-- release's origin still the app's and not on the denylist. The launch has
-- always refused the last two; here they hold for the directory, the store
-- page, the heartbeat and identity too, so nothing offers or keeps running
-- a game the launch would refuse. A global flag and the developer's ban are
-- arcade_playable's.
CREATE OR REPLACE FUNCTION private.arcade_live_ready(app public.arcade_apps)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    app.status = 'listed'
    and app.live_release_id is not null
    and app.approved_listing_id is not null
    and not exists (select 1 from private.arcade_flags f where f.cleared_at is null and f.app_id = app.id)
    and exists (
      select 1
        from public.arcade_releases r
        join private.arcade_origins o on o.origin = r.entry_origin and o.app_id = r.app_id
       where r.id = app.live_release_id
         and r.app_id = app.id
         and not private.arcade_host_denied(private.arcade_origin_host(r.entry_origin))
    ),
    false
  )
$$;

-- Whether a game may be played in a kind of launch, derived when asked from
-- the app's status, the flags and the developer's site ban, so a kill or a
-- ban is in force from the transaction that sets it. A global flag stops
-- every launch; an app flag stops live and test plays, but a reviewer may
-- still open the app to decide on it.
CREATE OR REPLACE FUNCTION private.arcade_playable(app public.arcade_apps, play_kind text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    app.status <> 'removed'
    and not exists (select 1 from private.arcade_flags f where f.cleared_at is null and f.level = 'global')
    and not (app.profile_id is not null and private.arcade_profile_banned(app.profile_id))
    and case play_kind
      when 'live' then private.arcade_live_ready(app)
      when 'test' then
        app.status in ('draft', 'listed', 'hidden')
        and not exists (select 1 from private.arcade_flags f where f.cleared_at is null and f.app_id = app.id)
      when 'review' then
        app.status in ('draft', 'listed', 'hidden', 'suspended')
      else false
    end,
    false
  )
$$;

-- The launch kind each play role belongs to.
CREATE OR REPLACE FUNCTION private.arcade_role_kind(play_role text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  select case play_role when 'player' then 'live' when 'owner' then 'test' when 'reviewer' then 'review' end
$$;

-- Where a game's data events go: the live release's data events URL, or the
-- newest approved release's.
CREATE OR REPLACE FUNCTION private.arcade_events_url(target_app uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    (select r.data_events_url
       from public.arcade_apps a join public.arcade_releases r on r.id = a.live_release_id
      where a.id = target_app),
    (select r.data_events_url
       from public.arcade_releases r
      where r.app_id = target_app and r.status = 'approved' and r.data_events_url is not null
      order by r.approved_at desc nulls last
      limit 1)
  )
$$;

-- Whether an app holds an origin: it does, or it may take it now because
-- the holder is another app of the same owner with nothing submitted,
-- approved or live on it (3.2). A holder whose owner's account is gone
-- (profile_id null) keeps it from everyone.
CREATE OR REPLACE FUNCTION private.arcade_origin_takeable(target_origin text, target_app uuid, target_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce((
    select o.app_id = target_app
        or (
          o.profile_id is not null
          and o.profile_id = target_owner
          and (
            exists (select 1 from public.arcade_apps h where h.id = o.app_id and h.status = 'removed')
            or not exists (select 1 from public.arcade_apps h where h.id = o.app_id)
            or not exists (
              select 1 from public.arcade_releases r
               where r.app_id = o.app_id and r.entry_origin = target_origin
                 and r.status in ('submitted', 'in_review', 'approved')
            )
          )
        )
      from private.arcade_origins o
     where o.origin = target_origin
  ), true)
$$;

-- The app holds the origin now.
CREATE OR REPLACE FUNCTION private.arcade_origin_held(target_origin text, target_app uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select exists (select 1 from private.arcade_origins o where o.origin = target_origin and o.app_id = target_app)
$$;

-- A release is ready for its owner to test when its last completed check of
-- the URL it has now passed within 24 hours and its origin is the app's (7).
-- A draft edited to another path after its check needs a check of that path.
CREATE OR REPLACE FUNCTION private.arcade_test_ready(target_release uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce((
    select c.passed and c.completed_at > now() - interval '24 hours'
      from public.arcade_url_checks c
      join public.arcade_releases r on r.id = c.release_id
     where c.release_id = target_release and c.completed_at is not null
       and c.url = r.entry_url
     order by c.completed_at desc
     limit 1
  ), false)
  and exists (
    select 1 from public.arcade_releases r
     where r.id = target_release and private.arcade_origin_held(r.entry_origin, r.app_id)
  )
$$;

-- A submitted release never changes; only its status, decision, approval
-- and claim move on. A listing likewise, except that only its status and
-- decision time move. Nothing goes back to draft.
CREATE OR REPLACE FUNCTION private.arcade_release_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  movable constant text[] := array[
    'status', 'updated_at', 'decided_at', 'approved_at', 'approved_check_id',
    'approved_entry_sha256', 'approved_fingerprint', 'went_live_at',
    'review_claimed_by', 'review_claimed_until'
  ];
begin
  if old.status = 'draft' then
    return new;
  end if;
  if new.status = 'draft'
     or (pg_catalog.to_jsonb(new) - movable) is distinct from (pg_catalog.to_jsonb(old) - movable) then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  return new;
end;
$$;
CREATE OR REPLACE TRIGGER arcade_releases_immutable
  BEFORE UPDATE ON public.arcade_releases
  FOR EACH ROW EXECUTE FUNCTION private.arcade_release_immutable();

CREATE OR REPLACE FUNCTION private.arcade_listing_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  movable constant text[] := array['status', 'updated_at', 'decided_at'];
begin
  if old.status = 'draft' then
    return new;
  end if;
  if new.status = 'draft'
     or (pg_catalog.to_jsonb(new) - movable) is distinct from (pg_catalog.to_jsonb(old) - movable) then
    raise exception 'listing_locked' using errcode = '55006';
  end if;
  return new;
end;
$$;
CREATE OR REPLACE TRIGGER arcade_listings_immutable
  BEFORE UPDATE ON public.arcade_listings
  FOR EACH ROW EXECUTE FUNCTION private.arcade_listing_immutable();

-- Media keys: a replaced or deleted image is queued for cleanup, as every
-- other table holding keys does, and a key with a control character is
-- refused (0121).
CREATE OR REPLACE TRIGGER arcade_app_media_printable
  BEFORE INSERT OR UPDATE OF image_url ON public.arcade_app_media
  FOR EACH ROW EXECUTE FUNCTION private.refuse_control_characters('image_url');
CREATE OR REPLACE TRIGGER arcade_app_media_cleanup
  AFTER DELETE OR UPDATE OF image_url ON public.arcade_app_media
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('image_url');

-- Data events (5.5), from every path that changes a grant: revoking, a new
-- nickname, forgetting (forget_arcade_grant says so for its own delete) and
-- any other delete, the account's deletion included. A delete whose player
-- no longer exists is account_deleted; one whose app no longer exists (the
-- app's own evidence pruned) tells nobody, since there is no game left.
CREATE OR REPLACE FUNCTION private.arcade_grant_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
begin
  if tg_op = 'UPDATE' then
    if old.revoked_at is null and new.revoked_at is not null then
      insert into private.arcade_data_events (app_id, subject, event)
      values (old.app_id, old.subject, 'grant_revoked');
    elsif new.revoked_at is null and new.nickname is distinct from old.nickname then
      insert into private.arcade_data_events (app_id, subject, event, nickname)
      values (new.app_id, new.subject, 'nickname_changed', new.nickname);
    end if;
    return null;
  end if;

  if not exists (select 1 from public.arcade_apps a where a.id = old.app_id) then
    return null;
  end if;
  if not exists (select 1 from public.profiles p where p.id = old.profile_id) then
    insert into private.arcade_data_events (app_id, subject, event)
    values (old.app_id, old.subject, 'account_deleted');
  elsif current_setting('uloggd.arcade_forget', true) = old.profile_id::text || ':' || old.app_id::text then
    insert into private.arcade_data_events (app_id, subject, event)
    values (old.app_id, old.subject, 'grant_forgotten');
  elsif old.revoked_at is null then
    insert into private.arcade_data_events (app_id, subject, event)
    values (old.app_id, old.subject, 'grant_revoked');
  end if;
  return null;
end;
$$;
CREATE OR REPLACE TRIGGER arcade_grants_data_events
  AFTER UPDATE OF revoked_at, nickname OR DELETE ON public.arcade_grants
  FOR EACH ROW EXECUTE FUNCTION private.arcade_grant_events();

-- Retires an app: removed, its slug never given again, nothing left
-- waiting for review. Grants stay (the players still revoke or forget them
-- in Settings) except when the owner's account is gone.
CREATE OR REPLACE FUNCTION private.arcade_retire(target_app uuid, why text, actor uuid)
RETURNS public.arcade_apps LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  retired public.arcade_apps;
begin
  update public.arcade_apps a
     set status = 'removed', hidden_reason = null, removed_at = now(),
         removed_reason = why, updated_at = now()
   where a.id = target_app and a.status <> 'removed'
  returning a.* into retired;
  if not found then
    select a.* into retired from public.arcade_apps a where a.id = target_app;
    return retired;
  end if;
  insert into private.arcade_retired_slugs (slug, app_id)
  values (retired.slug, retired.id)
  on conflict (slug) do nothing;
  update public.arcade_releases r
     set status = 'withdrawn', review_claimed_by = null, review_claimed_until = null, updated_at = now()
   where r.app_id = target_app and r.status in ('submitted', 'in_review');
  update public.arcade_listings l
     set status = 'superseded', updated_at = now()
   where l.app_id = target_app and l.status in ('submitted', 'in_review');
  insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
  values (target_app, 'removed', actor, jsonb_build_object('reason', why));
  return retired;
end;
$$;

-- A developer app with an Arcade app that is not removed cannot be deleted
-- (arcade.md 9.2): "Remova do Arcade primeiro". The account's own deletion
-- cascades here after its profile row is gone, and is never refused: the
-- Arcade app is removed instead, its slug retired, and its grants deleted,
-- which tells the game's server through data events. ON DELETE RESTRICT
-- would have broken account deletion.
CREATE OR REPLACE FUNCTION private.arcade_developer_app_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  arcade public.arcade_apps;
begin
  select a.* into arcade from public.arcade_apps a where a.developer_app_id = old.id for update;
  if not found then
    return old;
  end if;
  if exists (select 1 from public.profiles p where p.id = old.profile_id) then
    if arcade.status <> 'removed' then
      raise exception 'remove_from_arcade_first' using errcode = '42501';
    end if;
    return old;
  end if;
  -- The owner's profile row is already gone: let go of it before anything
  -- else touches the app, so no reference to it is checked again.
  update public.arcade_apps a set profile_id = null where a.id = arcade.id;
  perform private.arcade_retire(arcade.id, 'account_deleted', null);
  delete from public.arcade_grants g where g.app_id = arcade.id;
  return old;
end;
$$;
CREATE OR REPLACE TRIGGER developer_apps_arcade_guard
  BEFORE DELETE ON public.developer_apps
  FOR EACH ROW EXECUTE FUNCTION private.arcade_developer_app_delete();

REVOKE ALL ON FUNCTION
  private.arcade_current_settings(), private.arcade_profile_banned(uuid),
  private.arcade_host_denied(text), private.arcade_live_ready(public.arcade_apps),
  private.arcade_playable(public.arcade_apps, text),
  private.arcade_role_kind(text), private.arcade_events_url(uuid),
  private.arcade_origin_takeable(text, uuid, uuid), private.arcade_origin_held(text, uuid),
  private.arcade_test_ready(uuid), private.arcade_release_immutable(),
  private.arcade_listing_immutable(), private.arcade_grant_events(),
  private.arcade_retire(uuid, text, uuid), private.arcade_developer_app_delete()
FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 5a. JSON shapes (arcade-contract.md section 4).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.arcade_media_json(target_listing uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(jsonb_agg(
    jsonb_build_object('kind', m.kind, 'position', m.position, 'image_url', m.image_url)
    order by array_position(array['icon', 'tile', 'cover', 'screenshot'], m.kind), m.position
  ), '[]'::jsonb)
  from public.arcade_app_media m
  where m.listing_id = target_listing
$$;

CREATE OR REPLACE FUNCTION private.arcade_media_key(target_listing uuid, media_kind text, media_position integer)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select m.image_url from public.arcade_app_media m
   where m.listing_id = target_listing and m.kind = media_kind and m.position = media_position
$$;

-- The latest decision on a release or a listing, without its reviewer or the
-- staff note.
CREATE OR REPLACE FUNCTION private.arcade_review_summary(review_kind text, target uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'decision', r.decision, 'reasons', to_jsonb(r.reasons), 'note_to_developer', r.note_to_developer
  )
  from public.arcade_reviews r
  where r.kind = review_kind
    and r.decided_at is not null
    and (case when review_kind = 'listing' then r.listing_id else r.release_id end) = target
  order by r.decided_at desc
  limit 1
$$;

CREATE OR REPLACE FUNCTION private.arcade_listing_json(l public.arcade_listings)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when l.id is null then null else jsonb_build_object(
    'id', l.id, 'number', l.number, 'status', l.status,
    'name', l.name, 'tagline', l.tagline, 'description', l.description,
    'tags', to_jsonb(l.tags), 'age_rating', l.age_rating, 'orientation', l.orientation,
    'platforms', to_jsonb(l.platforms), 'privacy_url', l.privacy_url,
    'terms_url', l.terms_url, 'support_url', l.support_url,
    'controller_name', l.controller_name, 'controller_country', l.controller_country,
    'privacy_contact', l.privacy_contact, 'media', private.arcade_media_json(l.id),
    'submitted_at', l.submitted_at, 'decided_at', l.decided_at,
    'review', private.arcade_review_summary('listing', l.id)
  ) end
$$;

-- A check as UrlCheck. "Changed since approval" compares the entry's hash
-- with the one the approving check saw: a signal, since a site can serve the
-- checker the reviewed bytes (10.3).
CREATE OR REPLACE FUNCTION private.arcade_check_json(c public.arcade_url_checks, approved_sha text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when c.id is null then null else jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'checked_at', coalesce(c.completed_at, c.created_at),
    'passed', coalesce(c.passed, false), 'proof_ok', coalesce(c.proof_ok, false),
    'redirect_ok', coalesce(c.redirect_ok, false), 'framing_ok', coalesce(c.framing_ok, false),
    'status_code', c.status_code, 'location', c.location, 'content_type', c.content_type,
    'entry_sha256', c.entry_sha256,
    'changed_since_approval', coalesce(approved_sha is not null and c.entry_sha256 is not null and c.entry_sha256 <> approved_sha, false),
    'provider', c.provider,
    'network', jsonb_build_object(
      'addresses', coalesce((select jsonb_agg(host(a.address)) from unnest(c.addresses) as a(address)), '[]'::jsonb),
      'cname_chain', to_jsonb(coalesce(c.cname_chain, '{}'::text[])),
      'tls_issuer', c.tls_issuer, 'tls_spki_sha256', c.tls_spki_sha256, 'hsts', c.hsts
    ),
    'signals', private.arcade_empty_signals() || coalesce(c.signals, '{}'::jsonb),
    'error', c.error
  ) end
$$;

CREATE OR REPLACE FUNCTION private.arcade_can_make_live(r public.arcade_releases, app public.arcade_apps)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    r.status = 'approved'
    and app.status in ('draft', 'listed', 'hidden')
    and r.id is distinct from app.live_release_id
    and r.approved_at > now() - interval '90 days'
    and (r.went_live_at is null or r.id is not distinct from app.previous_live_release_id),
    false
  )
$$;

CREATE OR REPLACE FUNCTION private.arcade_release_json(r public.arcade_releases, app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'id', r.id, 'number', r.number, 'status', r.status,
    'entry_url', r.entry_url, 'entry_origin', r.entry_origin,
    'capabilities', to_jsonb(r.capabilities), 'scopes', to_jsonb(r.scopes),
    'orientation', r.orientation, 'platforms', to_jsonb(r.platforms),
    'third_parties', r.third_parties, 'data_events_url', r.data_events_url, 'notes', r.notes,
    'created_at', r.created_at, 'submitted_at', r.submitted_at,
    'decided_at', r.decided_at, 'approved_at', r.approved_at,
    'review', private.arcade_review_summary('release', r.id),
    'last_check', private.arcade_check_json((
      select c from public.arcade_url_checks c
       where c.release_id = r.id and c.completed_at is not null
       order by c.completed_at desc limit 1
    ), r.approved_entry_sha256),
    'live', r.id is not distinct from app.live_release_id,
    'previous_live', r.id is not distinct from app.previous_live_release_id,
    'can_make_live', private.arcade_can_make_live(r, app),
    'can_test', r.status in ('draft', 'submitted', 'in_review', 'approved')
      and private.arcade_playable(app, 'test') and private.arcade_test_ready(r.id)
  )
$$;

-- The timeline kinds staff keep to themselves: a re-review scheduled by hand
-- and its quiet pass are never announced (10.3), or a cloaking site would
-- serve the reviewer its clean page. A pass that relists also writes
-- `relisted`, which the developer sees.
CREATE OR REPLACE FUNCTION private.arcade_staff_only_event(event_kind text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select event_kind in ('rereview_scheduled', 'rereview_passed')
$$;

-- A check's kind as the developer is shown it. One a report or staff asked
-- for reads as `scheduled`, and so does an approval check begun after its
-- release was approved, which only a re-review runs: when a player reported
-- the game, or a reviewer looked at it, is not the developer's to know.
CREATE OR REPLACE FUNCTION private.arcade_owner_check_kind(c public.arcade_url_checks)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when c.kind in ('report', 'staff') then 'scheduled'
    when c.kind = 'approval' and exists (
      select 1 from public.arcade_releases r
       where r.id = c.release_id and r.approved_at < c.created_at
    ) then 'scheduled'
    else c.kind
  end
$$;

-- What the developer is told now, for a game that is down (ArcadeOwnerView
-- `notice`): suspended, with the reason staff gave for the developer to
-- read; held by its own kill switch, likewise; or hidden by its re-checks,
-- with why (`invariant` or `provider_change`). Null while nothing holds it.
CREATE OR REPLACE FUNCTION private.arcade_owner_notice(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when app.status = 'suspended' then coalesce((
      select jsonb_build_object('kind', 'suspended', 'reason', e.metadata ->> 'reason', 'at', e.at)
        from public.arcade_app_events e
       where e.app_id = app.id and e.kind = 'suspended'
       order by e.at desc, e.id desc
       limit 1
    ), jsonb_build_object('kind', 'suspended', 'reason', null, 'at', app.updated_at))
    when app.status <> 'removed' and exists (
      select 1 from private.arcade_flags f where f.cleared_at is null and f.app_id = app.id
    ) then (
      select jsonb_build_object('kind', 'flagged', 'reason', (
          select e.metadata ->> 'reason' from public.arcade_app_events e
           where e.app_id = app.id and e.kind = 'flagged'
           order by e.at desc, e.id desc
           limit 1
        ), 'at', f.set_at)
        from private.arcade_flags f
       where f.cleared_at is null and f.app_id = app.id
       limit 1
    )
    when app.status = 'hidden' then jsonb_build_object(
      'kind', 'hidden', 'reason', app.hidden_reason,
      'at', coalesce((
        select max(e.at) from public.arcade_app_events e
         where e.app_id = app.id and e.kind = 'auto_hidden'
      ), app.updated_at)
    )
  end
$$;

-- The store page revision staff rejected last, while nothing newer has been
-- approved: the newest `rejected` revision numbered above the approved one.
-- The owner view shows it with the reviewer's reasons and note, and the next
-- draft starts from it when it is the newest, so a rejected page does not
-- vanish from its developer.
CREATE OR REPLACE FUNCTION private.arcade_rejected_listing(app public.arcade_apps)
RETURNS public.arcade_listings LANGUAGE sql STABLE SET search_path = ''
AS $$
  select l.*
    from public.arcade_listings l
   where l.app_id = app.id
     and l.status = 'rejected'
     and l.number > coalesce((
       select approved.number from public.arcade_listings approved
        where approved.id = app.approved_listing_id
     ), 0)
   order by l.number desc
   limit 1
$$;

CREATE OR REPLACE FUNCTION private.arcade_owner_json(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'id', app.id, 'slug', app.slug, 'status', app.status, 'hidden_reason', app.hidden_reason,
    'notice', private.arcade_owner_notice(app),
    'created_at', app.created_at, 'listed_at', app.listed_at, 'removed_at', app.removed_at,
    'live_release_id', app.live_release_id, 'previous_live_release_id', app.previous_live_release_id,
    'listing', jsonb_build_object(
      'approved', private.arcade_listing_json((
        select l from public.arcade_listings l where l.id = app.approved_listing_id
      )),
      'pending', private.arcade_listing_json((
        select l from public.arcade_listings l
         where l.app_id = app.id and l.status in ('submitted', 'in_review')
         order by l.number desc limit 1
      )),
      'draft', private.arcade_listing_json((
        select l from public.arcade_listings l where l.app_id = app.id and l.status = 'draft' limit 1
      )),
      'rejected', private.arcade_listing_json(private.arcade_rejected_listing(app))
    ),
    -- Each release's newest check with its kind as the developer is shown
    -- it: a re-check a report or staff asked for reads as a scheduled one.
    'releases', coalesce((
      select jsonb_agg(
          case when c.id is null then x.release
            else jsonb_set(x.release, '{last_check,kind}', to_jsonb(private.arcade_owner_check_kind(c))) end
          order by x.number desc)
        from (
          select r.number, private.arcade_release_json(r, app) as release
            from public.arcade_releases r where r.app_id = app.id
        ) as x
        left join public.arcade_url_checks c on c.id = (x.release #>> '{last_check,id}')::uuid
    ), '[]'::jsonb),
    'data_events', (
      select jsonb_build_object(
        'pending', count(*) filter (where e.delivered_at is null and e.failed_at is null),
        'failed', count(*) filter (where e.failed_at is not null),
        'oldest_pending_at', min(e.created_at) filter (where e.delivered_at is null and e.failed_at is null)
      )
      from private.arcade_data_events e where e.app_id = app.id
    ),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('kind', ev.kind, 'at', ev.at, 'release_id', ev.release_id) order by ev.at desc, ev.id desc)
        from (
          select x.kind, x.at, x.release_id, x.id from public.arcade_app_events x
           where x.app_id = app.id and not private.arcade_staff_only_event(x.kind)
           order by x.at desc, x.id desc limit 50
        ) as ev
    ), '[]'::jsonb)
  )
$$;

CREATE OR REPLACE FUNCTION private.arcade_grant_json(g public.arcade_grants)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'app_id', g.app_id, 'slug', a.slug,
    'name', coalesce(l.name, a.slug),
    'icon_url', private.arcade_media_key(l.id, 'icon', 0),
    'scopes', to_jsonb(g.scopes), 'nickname', g.nickname,
    'granted_at', g.granted_at, 'revoked_at', g.revoked_at
  )
  from public.arcade_apps a
  left join public.arcade_listings l on l.id = a.approved_listing_id
  where a.id = g.app_id
$$;

REVOKE ALL ON FUNCTION
  private.arcade_media_json(uuid), private.arcade_media_key(uuid, text, integer),
  private.arcade_review_summary(text, uuid), private.arcade_listing_json(public.arcade_listings),
  private.arcade_check_json(public.arcade_url_checks, text),
  private.arcade_can_make_live(public.arcade_releases, public.arcade_apps),
  private.arcade_release_json(public.arcade_releases, public.arcade_apps),
  private.arcade_staff_only_event(text), private.arcade_owner_check_kind(public.arcade_url_checks),
  private.arcade_owner_notice(public.arcade_apps), private.arcade_rejected_listing(public.arcade_apps),
  private.arcade_owner_json(public.arcade_apps), private.arcade_grant_json(public.arcade_grants)
FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 5b. The owner (uloggd_authenticated).
-- ---------------------------------------------------------------------------

-- What arcade_eligibility answers, for any account.
CREATE OR REPLACE FUNCTION private.arcade_eligibility_of(caller uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with facts as (
    select
      exists (select 1 from private.arcade_publishers p where p.profile_id = caller) as allowlisted,
      coalesce(u.two_factor_enabled, false) or coalesce(u.legacy_mfa_reenrollment, false) as two_factor,
      private.current_mfa_verified() as mfa_session,
      coalesce(u.email_verified, false) as email_verified,
      greatest(0, floor(extract(epoch from (now() - pr.created_at)) / 86400))::integer as account_age_days,
      coalesce(pr.birth_date <= (current_date - interval '18 years')::date, false) as adult,
      (select s.terms_version from private.arcade_settings s where s.id) as current_terms,
      (select t.version from private.arcade_developer_terms t
        where t.profile_id = caller order by t.accepted_at desc limit 1) as accepted_terms,
      private.arcade_profile_banned(caller) as banned
    from public.profiles pr
    join uloggd_auth."user" u on u.id = pr.id
    where pr.id = caller
  )
  select jsonb_build_object(
    'eligible', f.allowlisted and f.two_factor and f.mfa_session and f.email_verified
      and f.account_age_days >= 30 and f.adult and not f.banned,
    'allowlisted', f.allowlisted, 'two_factor', f.two_factor, 'mfa_session', f.mfa_session,
    'email_verified', f.email_verified, 'account_age_days', f.account_age_days,
    'adult', f.adult,
    'terms', jsonb_build_object('current', f.current_terms, 'accepted', f.accepted_terms),
    'banned', f.banned
  )
  from facts f
$$;

-- The caller's app, for reading or (locked) for changing. Changing also
-- needs an MFA-verified session, no site ban and an app not removed. The
-- caller's profile row is taken first, the order an account deletion takes
-- the two in.
CREATE OR REPLACE FUNCTION private.arcade_owner_app(target_app uuid, for_write boolean)
RETURNS public.arcade_apps LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
begin
  if caller is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if for_write then
    perform 1 from public.profiles p where p.id = caller for update;
    select a.* into the_app from public.arcade_apps a where a.id = target_app for update;
  else
    select a.* into the_app from public.arcade_apps a where a.id = target_app;
  end if;
  if not found then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  if the_app.profile_id is distinct from caller then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if for_write then
    if the_app.status = 'removed' then
      raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
    end if;
    if private.arcade_profile_banned(caller) then
      raise exception 'banned' using errcode = '42501';
    end if;
    if not private.current_mfa_verified() then
      raise exception 'mfa_required' using errcode = '42501';
    end if;
  end if;
  return the_app;
end;
$$;

CREATE OR REPLACE FUNCTION public.arcade_eligibility()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  return private.arcade_eligibility_of(caller);
end;
$$;

/**
 * Makes a developer app an Arcade app with a slug, for an eligible account
 * (arcade.md 2.2), recording its acceptance of the current developer terms.
 */
CREATE OR REPLACE FUNCTION public.enable_arcade_app(
  target_app uuid,
  wanted_slug text,
  terms_version text,
  terms_sha256 text
)
RETURNS public.arcade_apps LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  current_settings private.arcade_settings := private.arcade_current_settings();
  owner_of uuid;
  facts jsonb;
  clean_slug text := pg_catalog.lower(pg_catalog.btrim(coalesce(wanted_slug, '')));
  created public.arcade_apps;
begin
  if caller is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  perform 1 from public.profiles p where p.id = caller for update;
  select d.profile_id into owner_of from public.developer_apps d where d.id = target_app for update;
  if not found then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  if owner_of <> caller then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  -- An Arcade app's id is never given again (9.2): not while its row
  -- exists, and not after a removed app's row was pruned, which its retired
  -- slug remembers. A new id would otherwise inherit the old app's origin
  -- claims and the `aud` its players' tokens carried.
  if exists (select 1 from public.arcade_apps a where a.id = target_app or a.developer_app_id = target_app)
     or exists (select 1 from private.arcade_retired_slugs r where r.app_id = target_app) then
    raise exception 'already_enabled' using errcode = '55006';
  end if;

  facts := private.arcade_eligibility_of(caller);
  -- No facts at all refuses, rather than letting every test below read null
  -- as false and pass.
  if facts is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if (facts ->> 'banned')::boolean then
    raise exception 'banned' using errcode = '42501';
  elsif not (facts ->> 'allowlisted')::boolean then
    raise exception 'not_allowlisted' using errcode = '42501';
  elsif not (facts ->> 'two_factor')::boolean then
    raise exception 'two_factor_required' using errcode = '42501';
  elsif not (facts ->> 'mfa_session')::boolean then
    raise exception 'mfa_required' using errcode = '42501';
  elsif not (facts ->> 'email_verified')::boolean then
    raise exception 'email_unverified' using errcode = '42501';
  elsif (facts ->> 'account_age_days')::integer < 30 then
    raise exception 'account_too_new' using errcode = '42501';
  elsif not (facts ->> 'adult')::boolean then
    raise exception 'adult_required' using errcode = '42501';
  end if;
  if enable_arcade_app.terms_version is distinct from current_settings.terms_version
     or coalesce(enable_arcade_app.terms_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'terms_required' using errcode = '42501';
  end if;

  if clean_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    raise exception 'slug_invalid' using errcode = '22023', detail = 'slug';
  end if;
  if private.arcade_slug_reserved(clean_slug) then
    raise exception 'slug_reserved' using errcode = '22023', detail = 'slug';
  end if;
  if exists (select 1 from public.arcade_apps a where a.slug = clean_slug)
     or exists (select 1 from private.arcade_retired_slugs r where r.slug = clean_slug) then
    raise exception 'slug_taken' using errcode = '55006';
  end if;

  perform private.claim_rate_limit('arcade_enable', 5, interval '1 day');

  -- The first acceptance of a text stays as it was.
  insert into private.arcade_developer_terms (profile_id, version, sha256)
  values (caller, enable_arcade_app.terms_version, enable_arcade_app.terms_sha256)
  on conflict (profile_id, version, sha256) do nothing;

  begin
    insert into public.arcade_apps (id, developer_app_id, profile_id, slug)
    values (target_app, target_app, caller, clean_slug)
    returning * into created;
  exception when unique_violation then
    raise exception 'slug_taken' using errcode = '55006';
  end;
  insert into public.arcade_app_events (app_id, kind, actor_id)
  values (created.id, 'enabled', caller);
  return created;
end;
$$;

CREATE OR REPLACE FUNCTION public.arcade_owner_view(target_app uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
begin
  if caller is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = target_app;
  if not found then
    return null;
  end if;
  if the_app.profile_id is distinct from caller then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  return private.arcade_owner_json(the_app);
end;
$$;

-- A ListingDraftInput, checked field by field. DETAIL names the field.
CREATE OR REPLACE FUNCTION private.arcade_listing_input(fields jsonb)
RETURNS public.arcade_listings LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  draft public.arcade_listings;
  bad text;
begin
  if jsonb_typeof(fields) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'fields';
  end if;
  draft.name := btrim(private.arcade_json_text(fields -> 'name', 1000));
  draft.tagline := btrim(coalesce(private.arcade_json_text(fields -> 'tagline', 1000), ''));
  draft.description := fields -> 'description';
  draft.tags := private.arcade_json_strings(coalesce(fields -> 'tags', '[]'::jsonb));
  draft.age_rating := private.arcade_json_text(fields -> 'age_rating', 8);
  draft.orientation := coalesce(private.arcade_json_text(fields -> 'orientation', 16), 'any');
  draft.platforms := private.arcade_json_strings(fields -> 'platforms');
  draft.privacy_url := btrim(private.arcade_json_text(fields -> 'privacy_url', 1000));
  draft.terms_url := nullif(btrim(private.arcade_json_text(fields -> 'terms_url', 1000)), '');
  draft.support_url := btrim(private.arcade_json_text(fields -> 'support_url', 1000));
  draft.controller_name := btrim(private.arcade_json_text(fields -> 'controller_name', 1000));
  draft.controller_country := private.arcade_json_text(fields -> 'controller_country', 8);
  draft.privacy_contact := btrim(private.arcade_json_text(fields -> 'privacy_contact', 1000));

  bad := case
    when draft.name is null or char_length(draft.name) not between 2 and 40
      or not private.arcade_plain_text(draft.name, false) then 'name'
    when private.arcade_reserved_words(draft.name) then 'name_reserved'
    when char_length(draft.tagline) > 80 or not private.arcade_plain_text(draft.tagline, false) then 'tagline'
    when draft.tagline <> '' and private.arcade_reserved_words(draft.tagline) then 'tagline_reserved'
    when not private.arcade_description_valid(draft.description) then 'description'
    when draft.tags is null or cardinality(draft.tags) > 5 or not (draft.tags <@ private.arcade_tags()) then 'tags'
    when draft.age_rating is null or draft.age_rating not in ('L', '10', '12', '14', '16') then 'age_rating'
    when draft.orientation not in ('any', 'landscape', 'portrait') then 'orientation'
    when draft.platforms is null or cardinality(draft.platforms) not between 1 and 2
      or not (draft.platforms <@ array['desktop', 'mobile']) then 'platforms'
    when not private.arcade_https_url(draft.privacy_url) then 'privacy_url'
    when draft.terms_url is not null and not private.arcade_https_url(draft.terms_url) then 'terms_url'
    when (fields -> 'terms_url') is not null and jsonb_typeof(fields -> 'terms_url') not in ('string', 'null') then 'terms_url'
    when not private.arcade_https_url(draft.support_url) then 'support_url'
    when draft.controller_name is null or char_length(draft.controller_name) not between 2 and 120
      or not private.arcade_plain_text(draft.controller_name, false) then 'controller_name'
    when coalesce(draft.controller_country, '') !~ '^[A-Z]{2}$' then 'controller_country'
    when not private.arcade_privacy_contact_valid(draft.privacy_contact) then 'privacy_contact'
  end;
  if bad is not null then
    raise exception 'fields_invalid' using errcode = '22023', detail = bad;
  end if;
  return draft;
end;
$$;

-- The app's draft listing, made when there is none from the newest of the
-- revisions the developer stands on: the pending one, a rejected one newer
-- than the approved one (private.arcade_rejected_listing), else the approved
-- one, with its media, so an edit starts from the store page as the
-- developer last wrote it, a rejected page included, and not from an older
-- one.
CREATE OR REPLACE FUNCTION private.arcade_draft_listing(the_app public.arcade_apps)
RETURNS uuid LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  draft_id uuid;
  source public.arcade_listings;
begin
  select l.id into draft_id from public.arcade_listings l
   where l.app_id = the_app.id and l.status = 'draft' for update;
  if found then
    return draft_id;
  end if;
  select l.* into source from public.arcade_listings l
   where l.app_id = the_app.id
     and (l.status in ('submitted', 'in_review') or l.id = the_app.approved_listing_id
          or l.id = (private.arcade_rejected_listing(the_app)).id)
   order by (l.status in ('submitted', 'in_review')) desc, l.number desc
   limit 1;
  if not found then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;
  insert into public.arcade_listings (
    app_id, number, name, tagline, description, tags, age_rating, orientation,
    platforms, privacy_url, terms_url, support_url, controller_name,
    controller_country, privacy_contact
  )
  values (
    the_app.id,
    (select coalesce(max(l.number), 0) + 1 from public.arcade_listings l where l.app_id = the_app.id),
    source.name, source.tagline, source.description, source.tags, source.age_rating,
    source.orientation, source.platforms, source.privacy_url, source.terms_url,
    source.support_url, source.controller_name, source.controller_country,
    source.privacy_contact
  )
  returning id into draft_id;
  insert into public.arcade_app_media (app_id, listing_id, profile_id, kind, position, image_url)
  select m.app_id, draft_id, m.profile_id, m.kind, m.position, m.image_url
    from public.arcade_app_media m where m.listing_id = source.id;
  return draft_id;
end;
$$;

/**
 * Creates or updates the app's single draft listing (ListingDraftInput).
 */
CREATE OR REPLACE FUNCTION public.save_arcade_listing(target_app uuid, fields jsonb)
RETURNS public.arcade_listings LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  input public.arcade_listings := private.arcade_listing_input(fields);
  draft_id uuid;
  saved public.arcade_listings;
begin
  begin
    draft_id := private.arcade_draft_listing(the_app);
  exception when sqlstate 'P0002' then
    insert into public.arcade_listings (
      app_id, number, name, tagline, description, tags, age_rating, orientation,
      platforms, privacy_url, terms_url, support_url, controller_name,
      controller_country, privacy_contact
    )
    values (
      the_app.id,
      (select coalesce(max(l.number), 0) + 1 from public.arcade_listings l where l.app_id = the_app.id),
      input.name, input.tagline, input.description, input.tags, input.age_rating,
      input.orientation, input.platforms, input.privacy_url, input.terms_url,
      input.support_url, input.controller_name, input.controller_country,
      input.privacy_contact
    )
    returning * into saved;
    return saved;
  end;
  update public.arcade_listings l
     set name = input.name, tagline = input.tagline, description = input.description,
         tags = input.tags, age_rating = input.age_rating, orientation = input.orientation,
         platforms = input.platforms, privacy_url = input.privacy_url,
         terms_url = input.terms_url, support_url = input.support_url,
         controller_name = input.controller_name,
         controller_country = input.controller_country,
         privacy_contact = input.privacy_contact, updated_at = now()
   where l.id = draft_id
  returning l.* into saved;
  return saved;
end;
$$;

/**
 * Sets or removes (null image_url) one image of the draft listing. Icon and
 * tile take `avatars/` keys, cover and screenshots `layout/` keys, all the
 * caller's own; 30 images per app per day.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_listing_media(
  target_app uuid,
  media_kind text,
  media_position smallint,
  image_url text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
  key text := set_arcade_listing_media.image_url;
  draft_id uuid;
begin
  the_app := private.arcade_owner_app(target_app, true);
  if media_kind is null or media_kind not in ('icon', 'tile', 'cover', 'screenshot')
     or media_position is null
     or (media_kind = 'screenshot' and media_position not between 0 and 5)
     or (media_kind <> 'screenshot' and media_position <> 0) then
    raise exception 'media_invalid' using errcode = '22023';
  end if;
  if key is not null and (
    key ~ '^https://'
    or not coalesce(public.valid_media_reference(
      key, caller, case when media_kind in ('icon', 'tile') then 'avatars' else 'layout' end
    ), false)
  ) then
    raise exception 'media_invalid' using errcode = '22023';
  end if;
  draft_id := private.arcade_draft_listing(the_app);
  if key is null then
    delete from public.arcade_app_media m
     where m.listing_id = draft_id and m.kind = media_kind and m.position = media_position;
  else
    perform private.claim_rate_limit('arcade_media:' || the_app.id::text, 30, interval '1 day');
    insert into public.arcade_app_media (app_id, listing_id, profile_id, kind, position, image_url)
    values (the_app.id, draft_id, caller, media_kind, media_position, key)
    on conflict (listing_id, kind, position)
    do update set image_url = excluded.image_url, profile_id = excluded.profile_id, created_at = now();
  end if;
  update public.arcade_listings l set updated_at = now() where l.id = draft_id;
  return jsonb_build_object('kind', media_kind, 'position', media_position, 'image_url', key);
end;
$$;

/**
 * Sends the draft listing for review. A pending revision it replaces is
 * superseded. A higher rating applies from now on; a lower one waits for the
 * approval.
 */
CREATE OR REPLACE FUNCTION public.submit_arcade_listing(target_app uuid)
RETURNS public.arcade_listings LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  draft public.arcade_listings;
  approved_rating text;
begin
  select l.* into draft from public.arcade_listings l
   where l.app_id = the_app.id and l.status = 'draft' for update;
  if not found then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;
  perform private.claim_rate_limit('arcade_listing_submit:' || the_app.id::text, 5, interval '1 day');

  update public.arcade_listings l
     set status = 'superseded', updated_at = now()
   where l.app_id = the_app.id and l.status in ('submitted', 'in_review');
  update public.arcade_listings l
     set status = 'submitted', submitted_at = now(), updated_at = now()
   where l.id = draft.id
  returning l.* into draft;

  select l.age_rating into approved_rating from public.arcade_listings l where l.id = the_app.approved_listing_id;
  if private.arcade_rating_age(draft.age_rating) > coalesce(private.arcade_rating_age(approved_rating), -1)
     and private.arcade_rating_age(draft.age_rating) > coalesce(private.arcade_rating_age(the_app.age_rating_floor), -1) then
    update public.arcade_apps a
       set age_rating_floor = draft.age_rating, updated_at = now()
     where a.id = the_app.id;
  end if;
  insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
  values (the_app.id, 'listing_submitted', caller, jsonb_build_object('listing_id', draft.id));
  return draft;
end;
$$;

-- A ReleaseDraftInput, checked field by field.
CREATE OR REPLACE FUNCTION private.arcade_release_input(fields jsonb)
RETURNS public.arcade_releases LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  draft public.arcade_releases;
  bad text;
begin
  if jsonb_typeof(fields) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'fields';
  end if;
  draft.entry_url := private.arcade_json_text(fields -> 'entry_url', 1000);
  if not private.arcade_url_valid(draft.entry_url) then
    raise exception 'url_invalid' using errcode = '22023', detail = 'entry_url';
  end if;
  draft.entry_origin := private.arcade_url_origin(draft.entry_url);
  draft.entry_path := substr(draft.entry_url, char_length(draft.entry_origin) + 1);
  if private.arcade_host_denied(private.arcade_origin_host(draft.entry_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
  end if;

  if jsonb_typeof(fields -> 'data_events_url') = 'string' then
    draft.data_events_url := fields ->> 'data_events_url';
    if not private.arcade_url_valid(draft.data_events_url) then
      raise exception 'url_invalid' using errcode = '22023', detail = 'data_events_url';
    end if;
    if private.arcade_host_denied(private.arcade_origin_host(private.arcade_url_origin(draft.data_events_url))) then
      raise exception 'url_denied' using errcode = '22023', detail = 'data_events_url';
    end if;
  elsif (fields -> 'data_events_url') is not null and jsonb_typeof(fields -> 'data_events_url') <> 'null' then
    raise exception 'url_invalid' using errcode = '22023', detail = 'data_events_url';
  end if;

  draft.capabilities := private.arcade_json_strings(coalesce(fields -> 'capabilities', '[]'::jsonb));
  draft.scopes := private.arcade_json_strings(coalesce(fields -> 'scopes', '[]'::jsonb));
  draft.orientation := coalesce(private.arcade_json_text(fields -> 'orientation', 16), 'any');
  draft.platforms := private.arcade_json_strings(fields -> 'platforms');
  draft.third_parties := coalesce(fields -> 'third_parties', '[]'::jsonb);
  draft.notes := coalesce(private.arcade_json_text(fields -> 'notes', 4000), '');

  bad := case
    when draft.capabilities is null or not (draft.capabilities <@ array['pointer-lock', 'background-audio']) then 'capabilities'
    when draft.scopes is null or not (draft.scopes <@ array['identify']) then 'scopes'
    when draft.orientation not in ('any', 'landscape', 'portrait') then 'orientation'
    when draft.platforms is null or cardinality(draft.platforms) not between 1 and 2
      or not (draft.platforms <@ array['desktop', 'mobile']) then 'platforms'
    when not private.arcade_third_parties_valid(draft.third_parties)
      then private.arcade_third_party_field(draft.third_parties)
    when char_length(draft.notes) > 2000 or not private.arcade_plain_text(draft.notes, true) then 'notes'
  end;
  if bad is not null then
    raise exception 'fields_invalid' using errcode = '22023', detail = bad;
  end if;
  if 'identify' = any (draft.scopes) and draft.data_events_url is null then
    raise exception 'data_events_url_required' using errcode = '22023', detail = 'data_events_url';
  end if;
  return draft;
end;
$$;

/**
 * Creates a draft release (null target_release) or edits one still in draft.
 */
CREATE OR REPLACE FUNCTION public.save_arcade_release(target_app uuid, target_release uuid, fields jsonb)
RETURNS public.arcade_releases LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  input public.arcade_releases := private.arcade_release_input(fields);
  saved public.arcade_releases;
begin
  if not private.arcade_origin_takeable(input.entry_origin, the_app.id, the_app.profile_id) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  if target_release is null then
    insert into public.arcade_releases (
      app_id, number, entry_url, entry_origin, entry_path, capabilities, scopes,
      orientation, platforms, third_parties, data_events_url, notes
    )
    values (
      the_app.id,
      (select coalesce(max(r.number), 0) + 1 from public.arcade_releases r where r.app_id = the_app.id),
      input.entry_url, input.entry_origin, input.entry_path, input.capabilities,
      input.scopes, input.orientation, input.platforms, input.third_parties,
      input.data_events_url, input.notes
    )
    returning * into saved;
    return saved;
  end if;
  select r.* into saved from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id for update;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if saved.status <> 'draft' then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  update public.arcade_releases r
     set entry_url = input.entry_url, entry_origin = input.entry_origin,
         entry_path = input.entry_path, capabilities = input.capabilities,
         scopes = input.scopes, orientation = input.orientation,
         platforms = input.platforms, third_parties = input.third_parties,
         data_events_url = input.data_events_url, notes = input.notes,
         updated_at = now()
   where r.id = saved.id
  returning r.* into saved;
  return saved;
end;
$$;

/**
 * Starts a check of a release's URL: `manual` (Verificar URL), `submit`
 * (before submission, draft only) or `make_live` (approved only). Answers
 * the URL the server must fetch, copied from the release, and the origins
 * the release declares as third parties, which the check sets beside the
 * ones it detects; 20 checks per app per day.
 */
CREATE OR REPLACE FUNCTION public.begin_arcade_url_check(target_app uuid, target_release uuid, check_kind text)
RETURNS TABLE (
  check_id uuid, check_token uuid, url text, origin text, data_events_url text,
  third_party_origins text[]
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  started public.arcade_url_checks;
begin
  the_app := private.arcade_owner_app(target_app, true);
  if check_kind is null or check_kind not in ('manual', 'submit', 'make_live') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'check_kind';
  end if;
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if the_release.status not in ('draft', 'submitted', 'in_review', 'approved')
     or (check_kind = 'submit' and the_release.status <> 'draft') then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  if check_kind = 'make_live' then
    if the_release.status <> 'approved' then
      raise exception 'release_not_approved' using errcode = '55006';
    end if;
    if not private.arcade_playable(the_app, 'test') then
      raise exception 'not_playable' using errcode = '42501';
    end if;
  end if;
  if not private.arcade_origin_takeable(the_release.entry_origin, the_app.id, the_app.profile_id) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
  end if;
  if the_release.data_events_url is not null
     and private.arcade_host_denied(private.arcade_origin_host(private.arcade_url_origin(the_release.data_events_url))) then
    raise exception 'url_denied' using errcode = '22023', detail = 'data_events_url';
  end if;
  perform private.claim_rate_limit('arcade_check:' || the_app.id::text, 20, interval '1 day');

  insert into public.arcade_url_checks (
    app_id, release_id, requested_by, kind, url, origin, data_events_url, pending_until
  )
  values (
    the_app.id, the_release.id, caller, check_kind, the_release.entry_url,
    the_release.entry_origin, the_release.data_events_url, now() + interval '5 minutes'
  )
  returning * into started;
  return query select started.id, started.check_token, started.url, started.origin, started.data_events_url,
    private.arcade_third_party_origins(the_release.third_parties);
end;
$$;

-- A check named to justify a submission, an approval or a make-live: of this
-- release as it is now (the URLs it fetched are the release's, so a draft
-- edited after its check needs another), of this kind, passed, completed
-- within ten minutes.
CREATE OR REPLACE FUNCTION private.arcade_fresh_check(passing_check uuid, target_release uuid, wanted_kind text)
RETURNS public.arcade_url_checks LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  found_check public.arcade_url_checks;
begin
  select c.* into found_check
    from public.arcade_url_checks c
    join public.arcade_releases r on r.id = c.release_id
   where c.id = passing_check and c.release_id = target_release and c.kind = wanted_kind
     and c.url = r.entry_url
     and c.data_events_url is not distinct from r.data_events_url;
  if not found or found_check.completed_at is null then
    raise exception 'check_required' using errcode = '55006';
  end if;
  if not found_check.passed then
    raise exception 'check_failed' using errcode = '55006';
  end if;
  if found_check.completed_at < now() - interval '10 minutes' then
    raise exception 'check_stale' using errcode = '55006';
  end if;
  return found_check;
end;
$$;

/**
 * Sends a draft release for review, on a fresh passing `submit` check of it,
 * with its origin held by this app. Five per app per day.
 */
CREATE OR REPLACE FUNCTION public.submit_arcade_release(target_app uuid, target_release uuid, passing_check uuid)
RETURNS public.arcade_releases LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
begin
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id for update;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if the_release.status <> 'draft' then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  perform private.arcade_fresh_check(passing_check, the_release.id, 'submit');
  if not private.arcade_origin_held(the_release.entry_origin, the_app.id) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
  end if;
  perform private.claim_rate_limit('arcade_release_submit:' || the_app.id::text, 5, interval '1 day');
  update public.arcade_releases r
     set status = 'submitted', submitted_at = now(), updated_at = now()
   where r.id = the_release.id
  returning r.* into the_release;
  insert into public.arcade_app_events (app_id, kind, actor_id, release_id)
  values (the_app.id, 'submitted', caller, the_release.id);
  return the_release;
end;
$$;

/**
 * Takes a release back: a draft, one waiting for review, or an approved one
 * that is not live. The live release cannot be withdrawn; replace it.
 */
CREATE OR REPLACE FUNCTION public.withdraw_arcade_release(target_app uuid, target_release uuid)
RETURNS public.arcade_releases LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
begin
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id for update;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if the_release.status not in ('draft', 'submitted', 'in_review', 'approved')
     or the_release.id is not distinct from the_app.live_release_id then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  update public.arcade_releases r
     set status = 'withdrawn', review_claimed_by = null, review_claimed_until = null, updated_at = now()
   where r.id = the_release.id
  returning r.* into the_release;
  if the_app.previous_live_release_id is not distinct from the_release.id then
    update public.arcade_apps a set previous_live_release_id = null, updated_at = now() where a.id = the_app.id;
  end if;
  insert into public.arcade_app_events (app_id, kind, actor_id, release_id)
  values (the_app.id, 'withdrawn', caller, the_release.id);
  return the_release;
end;
$$;

/**
 * Makes an approved release the live one, the first time or as a rollback to
 * the immediately previous live release (3.4): a fresh passing `make_live`
 * check, an approval at most 90 days old, and the same provider as at
 * approval.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_live_release(target_app uuid, target_release uuid, passing_check uuid)
RETURNS public.arcade_apps LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
  the_check public.arcade_url_checks;
  is_rollback boolean;
begin
  if not private.arcade_playable(the_app, 'test') then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id for update;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if the_release.status <> 'approved' then
    raise exception 'release_not_approved' using errcode = '55006';
  end if;
  if the_release.id is not distinct from the_app.live_release_id then
    return the_app;
  end if;
  is_rollback := the_release.went_live_at is not null;
  if is_rollback and the_release.id is distinct from the_app.previous_live_release_id then
    raise exception 'rollback_too_far' using errcode = '55006';
  end if;
  the_check := private.arcade_fresh_check(passing_check, the_release.id, 'make_live');
  if the_release.approved_at is null or the_release.approved_at < now() - interval '90 days' then
    raise exception 'approval_too_old' using errcode = '55006';
  end if;
  if the_check.provider is distinct from (the_release.approved_fingerprint ->> 'provider') then
    raise exception 'provider_changed' using errcode = '55006';
  end if;
  if not private.arcade_origin_held(the_release.entry_origin, the_app.id) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
  end if;

  update public.arcade_releases r set went_live_at = now(), updated_at = now() where r.id = the_release.id;
  update public.arcade_apps a
     set previous_live_release_id = a.live_release_id,
         live_release_id = the_release.id,
         status = case
           when a.status = 'draft' and a.approved_listing_id is not null then 'listed'
           when a.status = 'hidden' and a.hidden_reason = 'invariant' then 'listed'
           else a.status
         end,
         hidden_reason = case
           when a.status = 'hidden' and a.hidden_reason = 'invariant' then null
           else a.hidden_reason
         end,
         listed_at = case
           when a.listed_at is null and a.status = 'draft' and a.approved_listing_id is not null then now()
           else a.listed_at
         end,
         first_failure_at = null,
         next_check_at = now() + interval '21 hours' + random() * interval '6 hours',
         updated_at = now()
   where a.id = the_app.id
  returning a.* into the_app;
  insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
  values (
    the_app.id, case when is_rollback then 'rolled_back' else 'live' end, caller, the_release.id,
    jsonb_build_object('check_id', the_check.id)
  );
  return the_app;
end;
$$;

/**
 * Removes the app from Arcade: removed, its evidence kept 180 days, its slug
 * and origins never given to anyone else.
 */
CREATE OR REPLACE FUNCTION public.remove_arcade_app(target_app uuid)
RETURNS public.arcade_apps LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
begin
  if caller is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  perform 1 from public.profiles p where p.id = caller for update;
  select a.* into the_app from public.arcade_apps a where a.id = target_app for update;
  if not found then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  if the_app.profile_id is distinct from caller then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  -- A banned developer may still take their game down; only the second
  -- factor is asked.
  if not private.current_mfa_verified() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  return private.arcade_retire(the_app.id, 'owner', caller);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5c. The player (uloggd_authenticated).
-- ---------------------------------------------------------------------------

-- What a launch of a kind and a target opens, with every refusal of the
-- target itself: the app's state, the caller's right to this kind, the
-- origin. The caller's own state (suspension, age) is launch_arcade_app's.
CREATE OR REPLACE FUNCTION private.arcade_launch_target(
  launch_kind text,
  target text,
  caller uuid,
  OUT the_app public.arcade_apps,
  OUT the_release public.arcade_releases,
  OUT the_review public.arcade_reviews
)
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
begin
  if caller is null then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  if launch_kind = 'live' then
    if coalesce(target, '') !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
      raise exception 'app_not_found' using errcode = 'P0002';
    end if;
    select a.* into the_app from public.arcade_apps a where a.slug = target;
    if not found then
      raise exception 'app_not_found' using errcode = 'P0002';
    end if;
    if not private.arcade_playable(the_app, 'live') then
      raise exception 'not_playable' using errcode = '42501';
    end if;
    select r.* into the_release from public.arcade_releases r where r.id = the_app.live_release_id;
  elsif launch_kind in ('review', 'test') then
    if coalesce(target, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'release_not_found' using errcode = 'P0002';
    end if;
    select r.* into the_release from public.arcade_releases r where r.id = target::uuid;
    if not found then
      raise exception 'release_not_found' using errcode = 'P0002';
    end if;
    select a.* into the_app from public.arcade_apps a where a.id = the_release.app_id;
    if launch_kind = 'test' then
      -- Anyone but the owner meets a page that does not exist.
      if the_app.profile_id is distinct from caller then
        raise exception 'release_not_found' using errcode = 'P0002';
      end if;
      if not private.current_mfa_verified() then
        raise exception 'mfa_required' using errcode = '42501';
      end if;
      if not private.arcade_playable(the_app, 'test')
         or the_release.status not in ('draft', 'submitted', 'in_review', 'approved') then
        raise exception 'not_playable' using errcode = '42501';
      end if;
      if not private.arcade_test_ready(the_release.id) then
        raise exception 'check_required' using errcode = '55006';
      end if;
    else
      if not (private.is_moderator(caller) and exists (
        select 1 from private.arcade_reviewers v where v.profile_id = caller
      )) then
        raise exception 'not_reviewer' using errcode = '42501';
      end if;
      if the_app.profile_id is not distinct from caller then
        raise exception 'own_app' using errcode = '42501';
      end if;
      if not private.current_mfa_verified() then
        raise exception 'mfa_required' using errcode = '42501';
      end if;
      select v.* into the_review from public.arcade_reviews v
       where v.release_id = the_release.id
         and v.reviewer_id = caller
         and v.decided_at is null
         and v.claimed_until > now()
         and (
           (v.kind = 'release' and the_release.status in ('submitted', 'in_review'))
           or (v.kind = 'rereview' and the_release.id is not distinct from the_app.live_release_id)
         )
       order by v.claimed_at desc
       limit 1;
      if not found then
        raise exception 'claim_required' using errcode = '42501';
      end if;
      if not private.arcade_playable(the_app, 'review') then
        raise exception 'not_playable' using errcode = '42501';
      end if;
    end if;
  else
    raise exception 'fields_invalid' using errcode = '22023', detail = 'kind';
  end if;
  -- One app per origin, and no host on the denylist, at every launch.
  if not private.arcade_origin_held(the_release.entry_origin, the_app.id)
     or private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
    raise exception 'not_playable' using errcode = '42501';
  end if;
end;
$$;

/**
 * The origin the proxy pins for one player document: `live` by slug,
 * `review` and `test` by release id. No rows when the caller may not open
 * it, for whatever reason: the proxy then frames nothing.
 */
CREATE OR REPLACE FUNCTION public.arcade_frame_policy(policy_kind text, target text)
RETURNS TABLE (origin text, app_id uuid, release_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  opened record;
begin
  begin
    select t.the_app, t.the_release into opened
      from private.arcade_launch_target(policy_kind, target, private.current_profile_id()) t;
  exception when others then
    return;
  end;
  return query select (opened.the_release).entry_origin, (opened.the_app).id, (opened.the_release).id;
end;
$$;

-- The store page a play shows: the approved listing to players, the newest
-- revision to the owner and to reviewers (what the developer says of the game
-- today). The launch keeps the one it showed on the play (`listing_id`), and
-- the consent reads that row, so it names what the launch showed even after
-- another revision is approved or saved.
CREATE OR REPLACE FUNCTION private.arcade_shown_listing(target_app uuid, play_role text)
RETURNS public.arcade_listings LANGUAGE sql STABLE SET search_path = ''
AS $$
  select l.*
    from public.arcade_listings l
   where l.app_id = target_app
     and (play_role <> 'player'
          or l.id = (select a.approved_listing_id from public.arcade_apps a where a.id = target_app))
   order by l.number desc
   limit 1
$$;

/**
 * Starts a play (4.5): the target's rules, then the caller's own state
 * (not suspended, a birth date on file), the age in every mode (the larger
 * of the rating's minimum and the Arcade floor), and 60 launches an hour.
 * Answers the LaunchRecord; the route adds the sandbox, `allow` and the
 * heartbeat interval.
 */
CREATE OR REPLACE FUNCTION public.launch_arcade_app(
  launch_kind text,
  target text,
  launch_platform text,
  launch_locale text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  current_settings private.arcade_settings := private.arcade_current_settings();
  born date;
  opened record;
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  the_review public.arcade_reviews;
  shown public.arcade_listings;
  play_role text;
  play_mode text;
  started public.arcade_plays;
  held public.arcade_grants;
  required_age integer;
begin
  if caller is null then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  if launch_platform is null or launch_platform not in ('desktop', 'mobile') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'platform';
  end if;
  if launch_locale is null or launch_locale not in ('pt-BR', 'en', 'es') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'locale';
  end if;
  if private.arcade_profile_banned(caller) then
    raise exception 'account_suspended' using errcode = '42501';
  end if;

  select t.the_app, t.the_release, t.the_review into opened
    from private.arcade_launch_target(launch_kind, target, caller) t;
  the_app := opened.the_app;
  the_release := opened.the_release;
  the_review := opened.the_review;

  play_role := case launch_kind when 'live' then 'player' when 'test' then 'owner' else 'reviewer' end;
  play_mode := case launch_kind when 'test' then 'test' else 'live' end;
  shown := private.arcade_shown_listing(the_app.id, play_role);
  if shown.id is null then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;

  select p.birth_date into born from public.profiles p where p.id = caller;
  if born is null then
    raise exception 'birth_date_required' using errcode = '42501';
  end if;
  -- The approved store page's rating binds every role: the owner and a
  -- reviewer are shown the newest revision, which may be a draft the
  -- developer rated lower, and a lower rating waits for its approval.
  required_age := greatest(
    private.arcade_rating_age(shown.age_rating),
    coalesce(private.arcade_rating_age((
      select l.age_rating from public.arcade_listings l where l.id = the_app.approved_listing_id
    )), 0),
    coalesce(private.arcade_rating_age(the_app.age_rating_floor), 0),
    current_settings.min_player_age
  );
  if extract(year from age(current_date, born))::integer < required_age then
    raise exception 'age_restricted' using errcode = '42501';
  end if;

  perform private.claim_rate_limit('arcade_launch', 60, interval '1 hour');

  insert into public.arcade_plays (
    id, app_id, release_id, profile_id, role, mode, origin, frame_id, platform,
    locale, listing_id, review_id, persona_subject, persona_nickname
  )
  values (
    gen_random_uuid(), the_app.id, the_release.id, caller, play_role, play_mode,
    the_release.entry_origin, private.arcade_frame_id(), launch_platform,
    launch_locale, shown.id, the_review.id, the_review.persona_subject, the_review.persona_nickname
  )
  returning * into started;

  if play_role <> 'reviewer' then
    select g.* into held from public.arcade_grants g
     where g.profile_id = caller and g.app_id = the_app.id and g.revoked_at is null;
  end if;

  return jsonb_build_object(
    'instance_id', started.id,
    'frame_id', started.frame_id,
    'app_id', the_app.id,
    'release_id', the_release.id,
    'kind', launch_kind,
    'mode', play_mode,
    'role', play_role,
    'entry_url', the_release.entry_url,
    'origin', the_release.entry_origin,
    'capabilities', to_jsonb(the_release.capabilities),
    'scopes', to_jsonb(the_release.scopes),
    'orientation', the_release.orientation,
    'platforms', to_jsonb(the_release.platforms),
    'game', jsonb_build_object(
      'slug', the_app.slug,
      'name', shown.name,
      'icon_url', private.arcade_media_key(shown.id, 'icon', 0),
      'host', private.arcade_origin_host(the_release.entry_origin)
    ),
    'controller', jsonb_build_object(
      'name', shown.controller_name,
      'country', shown.controller_country,
      'privacy_url', shown.privacy_url,
      'privacy_contact', shown.privacy_contact
    ),
    'notice_required', not exists (
      select 1 from public.arcade_notices n
       where n.profile_id = caller and n.app_id = the_app.id and n.origin = the_release.entry_origin
    ),
    'grant', case when held.profile_id is null then null
      else jsonb_build_object('scopes', to_jsonb(held.scopes), 'nickname', held.nickname) end,
    'suggested_nickname', coalesce(
      case when play_role = 'reviewer' then the_review.persona_nickname end,
      private.arcade_suggested_nickname(launch_locale)
    )
  );
end;
$$;

-- The caller's own play, by instance (and frame, when given).
CREATE OR REPLACE FUNCTION private.arcade_own_play(instance uuid, frame text, lock_row boolean)
RETURNS public.arcade_plays LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  play public.arcade_plays;
begin
  if lock_row then
    select p.* into play from public.arcade_plays p
     where p.id = instance and p.profile_id = caller and (frame is null or p.frame_id = frame)
     for update;
  else
    select p.* into play from public.arcade_plays p
     where p.id = instance and p.profile_id = caller and (frame is null or p.frame_id = frame);
  end if;
  if caller is null or not found then
    raise exception 'play_not_found' using errcode = 'P0002';
  end if;
  return play;
end;
$$;

-- Whether a reviewer's play still has the review right (5.2): its claim is
-- open (not decided, not lapsed), and the reviewer is still staff and still
-- a named reviewer. Taking either away ends the play at its next heartbeat
-- and its identity at once.
CREATE OR REPLACE FUNCTION private.arcade_review_open(play public.arcade_plays)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    play.profile_id is not null
    and private.is_moderator(play.profile_id)
    and exists (select 1 from private.arcade_reviewers x where x.profile_id = play.profile_id)
    and exists (
      select 1 from public.arcade_reviews v
       where v.id = play.review_id and v.decided_at is null and v.claimed_until > now()
    ),
    false
  )
$$;

-- What a running play may still do: whether it is closed (killed, suspended,
-- removed, the reviewer's right gone, its host denied, the play ended) and
-- its scopes now. 4003 is never answered here: a revoked grant shows as
-- fewer scopes, which the host dispatches as GRANT_UPDATE.
CREATE OR REPLACE FUNCTION private.arcade_play_state_json(play public.arcade_plays)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with facts as (
    select
      a.slug,
      play.ended_at is not null
        or a.id is null
        or private.arcade_profile_banned(play.profile_id)
        or not private.arcade_playable(a, private.arcade_role_kind(play.role))
        or (play.role = 'reviewer' and not private.arcade_review_open(play))
        -- The play's own origin: a review or test play, or a live play of a
        -- release no longer live, is not covered by the live release's.
        or private.arcade_host_denied(private.arcade_origin_host(play.origin)) as closed,
      case when play.role = 'reviewer' then coalesce(play.persona_scopes, '{}'::text[])
        else coalesce((
          select g.scopes from public.arcade_grants g
           where g.profile_id = play.profile_id and g.app_id = play.app_id and g.revoked_at is null
        ), '{}'::text[])
      end as scopes
    from (select 1) as one
    left join public.arcade_apps a on a.id = play.app_id
  )
  select jsonb_build_object(
    'state', case when f.closed then 'closed' else 'ok' end,
    'close_code', case when f.closed then 4010 end,
    'scopes', to_jsonb(f.scopes),
    'app_id', play.app_id,
    'slug', f.slug
  )
  from facts f
$$;

CREATE OR REPLACE FUNCTION public.arcade_play_state(instance uuid, frame text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
begin
  if frame is null then
    raise exception 'play_not_found' using errcode = 'P0002';
  end if;
  return private.arcade_play_state_json(private.arcade_own_play(instance, frame, false));
end;
$$;

-- Seconds of play credited: what the host says, never more than the whole
-- seconds that passed on the server since the play was last seen (rounded
-- down, so heartbeats fired in quick succession earn nothing they did not
-- spend).
CREATE OR REPLACE FUNCTION private.arcade_credit(play public.arcade_plays, claimed integer)
RETURNS integer LANGUAGE sql STABLE SET search_path = ''
AS $$
  select least(
    greatest(coalesce(claimed, 0), 0),
    greatest(0, floor(extract(epoch from (now() - play.last_seen_at))))::integer
  )
$$;

CREATE OR REPLACE FUNCTION public.touch_arcade_play(instance uuid, frame text, active_seconds integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  play public.arcade_plays;
  state jsonb;
begin
  if frame is null then
    raise exception 'play_not_found' using errcode = 'P0002';
  end if;
  play := private.arcade_own_play(instance, frame, true);
  state := private.arcade_play_state_json(play);
  if state ->> 'state' = 'ok' then
    update public.arcade_plays p
       set active_seconds = p.active_seconds + private.arcade_credit(play, touch_arcade_play.active_seconds),
           last_seen_at = now()
     where p.id = play.id;
  end if;
  return state;
end;
$$;

CREATE OR REPLACE FUNCTION public.end_arcade_play(instance uuid, frame text, active_seconds integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  play public.arcade_plays;
begin
  if frame is null then
    raise exception 'play_not_found' using errcode = 'P0002';
  end if;
  play := private.arcade_own_play(instance, frame, true);
  if play.ended_at is not null then
    return;
  end if;
  update public.arcade_plays p
     set active_seconds = p.active_seconds + private.arcade_credit(play, end_arcade_play.active_seconds),
         last_seen_at = now(),
         ended_at = now()
   where p.id = play.id;
end;
$$;

-- A play still running: not ended, seen in the last three minutes, and
-- still allowed what the heartbeat would allow it (arcade_play_state_json),
-- so consent and identity stop the moment the heartbeat would close it.
CREATE OR REPLACE FUNCTION private.arcade_live_play(instance uuid)
RETURNS public.arcade_plays LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  play public.arcade_plays := private.arcade_own_play(instance, null, false);
  the_app public.arcade_apps;
begin
  if play.ended_at is not null or play.last_seen_at < now() - interval '3 minutes' then
    raise exception 'play_inactive' using errcode = '42501';
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = play.app_id;
  if not private.arcade_playable(the_app, private.arcade_role_kind(play.role))
     or private.arcade_profile_banned(play.profile_id)
     or (play.role = 'reviewer' and not private.arcade_review_open(play))
     or private.arcade_host_denied(private.arcade_origin_host(play.origin)) then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  return play;
end;
$$;

/**
 * The first-play notice was accepted, for the play's app and origin.
 */
CREATE OR REPLACE FUNCTION public.accept_arcade_notice(instance uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  play public.arcade_plays := private.arcade_own_play(instance, null, false);
begin
  if play.ended_at is not null then
    raise exception 'play_inactive' using errcode = '42501';
  end if;
  insert into public.arcade_notices (profile_id, app_id, origin)
  values (play.profile_id, play.app_id, play.origin)
  on conflict (profile_id, app_id, origin) do update set accepted_at = now();
end;
$$;

/**
 * What the consent text names (4.6) for the caller's own open play: the
 * game, its controller and the mode, from the listing the launch showed
 * (kept on the play, not looked up again). The consent route renders the
 * text from these and stores its sha256.
 */
CREATE OR REPLACE FUNCTION public.arcade_consent_context(instance uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  play public.arcade_plays := private.arcade_own_play(instance, null, false);
  shown public.arcade_listings;
begin
  if play.ended_at is not null then
    raise exception 'play_inactive' using errcode = '42501';
  end if;
  select l.* into shown from public.arcade_listings l where l.id = play.listing_id;
  if shown.id is null then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'game_name', shown.name,
    'controller_name', shown.controller_name,
    'controller_country', shown.controller_country,
    'mode', play.mode
  );
end;
$$;

/**
 * The player's consent (4.6): scopes the release declared, a nickname, and
 * the proof of the text shown. A reviewer's play keeps its persona's grant
 * on the play, never in arcade_grants. Ten per app per ten minutes.
 */
CREATE OR REPLACE FUNCTION public.grant_arcade_scopes(
  instance uuid,
  wanted_scopes text[],
  wanted_nickname text,
  consent_version text,
  consent_sha256 text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  current_settings private.arcade_settings := private.arcade_current_settings();
  play public.arcade_plays := private.arcade_live_play(instance);
  declared text[];
  clean_scopes text[] := coalesce((
    select array_agg(distinct s order by s) from unnest(wanted_scopes) as s
  ), '{}'::text[]);
begin
  if cardinality(clean_scopes) = 0 or not (clean_scopes <@ array['identify']) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'scopes';
  end if;
  select r.scopes into declared from public.arcade_releases r where r.id = play.release_id;
  if not (clean_scopes <@ declared) then
    raise exception 'scope_not_declared' using errcode = '42501';
  end if;
  if not private.arcade_nickname_valid(wanted_nickname) then
    raise exception 'nickname_invalid' using errcode = '22023', detail = 'nickname';
  end if;
  if grant_arcade_scopes.consent_version is distinct from current_settings.consent_version
     or coalesce(grant_arcade_scopes.consent_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'consent';
  end if;
  perform private.claim_rate_limit('arcade_consent:' || play.app_id::text, 10, interval '10 minutes');

  if play.role = 'reviewer' then
    update public.arcade_plays p
       set persona_scopes = clean_scopes, persona_nickname = wanted_nickname
     where p.id = play.id;
  else
    -- A consent that renames an existing grant is a rename (8.2: ten a day
    -- per account), and tells the game's server like one; otherwise every
    -- consent could rename, and fill the outbox for every game.
    if exists (
      select 1 from public.arcade_grants g
       where g.profile_id = play.profile_id and g.app_id = play.app_id
         and g.nickname is distinct from wanted_nickname
    ) then
      perform private.claim_rate_limit('arcade_nickname', 10, interval '1 day');
    end if;
    insert into public.arcade_grants as g (
      profile_id, app_id, nickname, scopes, consent_version, consent_sha256
    )
    values (
      play.profile_id, play.app_id, wanted_nickname, clean_scopes,
      grant_arcade_scopes.consent_version, grant_arcade_scopes.consent_sha256
    )
    on conflict (profile_id, app_id) do update
      set nickname = excluded.nickname, scopes = excluded.scopes,
          consent_version = excluded.consent_version,
          consent_sha256 = excluded.consent_sha256,
          revoked_at = null, granted_at = now(), updated_at = now();
  end if;
  return jsonb_build_object('scopes', to_jsonb(clean_scopes), 'nickname', wanted_nickname);
end;
$$;

-- Who the running play's player is to the game: the grant's subject and
-- nickname, or the reviewer persona's, when `identify` was granted.
CREATE OR REPLACE FUNCTION private.arcade_play_identity(play public.arcade_plays)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  held public.arcade_grants;
begin
  if play.role = 'reviewer' then
    if play.persona_subject is null or not ('identify' = any (coalesce(play.persona_scopes, '{}'::text[]))) then
      raise exception 'grant_required' using errcode = '42501';
    end if;
    return jsonb_build_object('id', play.persona_subject, 'nickname', play.persona_nickname);
  end if;
  select g.* into held from public.arcade_grants g
   where g.profile_id = play.profile_id and g.app_id = play.app_id
     and g.revoked_at is null and 'identify' = any (g.scopes);
  if not found then
    raise exception 'grant_required' using errcode = '42501';
  end if;
  return jsonb_build_object('id', held.subject, 'nickname', held.nickname);
end;
$$;

CREATE OR REPLACE FUNCTION public.read_arcade_player(instance uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
begin
  return private.arcade_play_identity(private.arcade_live_play(instance));
end;
$$;

/**
 * The claims of an identity token (5.2), for the caller's own recent play
 * with `identify`. The route signs them. 30 per player per app per hour, and
 * one every three seconds.
 */
CREATE OR REPLACE FUNCTION public.arcade_identity_claims(instance uuid, token_nonce text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  play public.arcade_plays;
  who jsonb;
begin
  if coalesce(token_nonce, '') !~ '^[A-Za-z0-9_-]{16,128}$' then
    raise exception 'nonce_invalid' using errcode = '22023';
  end if;
  play := private.arcade_live_play(instance);
  if not exists (
    select 1 from public.arcade_releases r where r.id = play.release_id and 'identify' = any (r.scopes)
  ) then
    raise exception 'scope_not_declared' using errcode = '42501';
  end if;
  who := private.arcade_play_identity(play);
  perform private.claim_rate_limit('arcade_identity_burst:' || play.app_id::text, 1, interval '3 seconds');
  perform private.claim_rate_limit('arcade_identity:' || play.app_id::text, 30, interval '1 hour');
  update public.arcade_plays p set tokens_issued = p.tokens_issued + 1 where p.id = play.id;
  return jsonb_build_object(
    'aud', play.app_id, 'sub', who ->> 'id', 'nickname', who ->> 'nickname',
    'scope', 'identify', 'iid', play.id, 'mode', play.mode
  );
end;
$$;

CREATE OR REPLACE FUNCTION public.arcade_grants()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select jsonb_build_object('data', coalesce((
    select jsonb_agg(private.arcade_grant_json(g) order by g.granted_at desc, g.app_id)
      from public.arcade_grants g
     where g.profile_id = private.current_profile_id()
  ), '[]'::jsonb))
$$;

/**
 * Renames the caller in one game. Ten renames per account per day; the
 * game's server is told (nickname_changed).
 */
CREATE OR REPLACE FUNCTION public.set_arcade_nickname(target_app uuid, wanted_nickname text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  held public.arcade_grants;
begin
  if caller is null then
    raise exception 'grant_required' using errcode = '42501';
  end if;
  if not private.arcade_nickname_valid(wanted_nickname) then
    raise exception 'nickname_invalid' using errcode = '22023', detail = 'nickname';
  end if;
  select g.* into held from public.arcade_grants g
   where g.profile_id = caller and g.app_id = target_app for update;
  if not found or held.revoked_at is not null then
    raise exception 'grant_required' using errcode = '42501';
  end if;
  if held.nickname is distinct from wanted_nickname then
    perform private.claim_rate_limit('arcade_nickname', 10, interval '1 day');
    update public.arcade_grants g
       set nickname = wanted_nickname, updated_at = now()
     where g.profile_id = caller and g.app_id = target_app
    returning g.* into held;
  end if;
  return private.arcade_grant_json(held);
end;
$$;

/**
 * Revogar: the game no longer gets tokens; the player keeps their id for it.
 * Nothing to revoke is not an error.
 */
CREATE OR REPLACE FUNCTION public.revoke_arcade_grant(target_app uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
begin
  update public.arcade_grants g
     set revoked_at = now(), updated_at = now()
   where g.profile_id = private.current_profile_id()
     and g.app_id = target_app
     and g.revoked_at is null;
end;
$$;

/**
 * Esquecer este jogo: the grant and the notices go, so the next consent
 * gives a new id. The game's server is told (grant_forgotten).
 */
CREATE OR REPLACE FUNCTION public.forget_arcade_grant(target_app uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null then
    return;
  end if;
  -- Tells the grant trigger that this delete is a forget, for this grant
  -- only, and only until the delete is done.
  perform set_config('uloggd.arcade_forget', caller::text || ':' || target_app::text, true);
  delete from public.arcade_grants g where g.profile_id = caller and g.app_id = target_app;
  perform set_config('uloggd.arcade_forget', '', true);
  delete from public.arcade_notices n where n.profile_id = caller and n.app_id = target_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5d. Public readers (uloggd_anon and uloggd_authenticated): approved
-- snapshots of playable apps, nothing else.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.arcade_directory_item(app public.arcade_apps, l public.arcade_listings)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'slug', app.slug, 'name', l.name, 'tagline', l.tagline,
    'icon_url', private.arcade_media_key(l.id, 'icon', 0),
    'tile_url', private.arcade_media_key(l.id, 'tile', 0),
    'tags', to_jsonb(l.tags),
    'age_rating', case
      when coalesce(private.arcade_rating_age(app.age_rating_floor), -1) > private.arcade_rating_age(l.age_rating)
        then app.age_rating_floor else l.age_rating end,
    'controller_name', l.controller_name,
    'platforms', to_jsonb(l.platforms)
  )
$$;

/**
 * The directory: listed games, newest approval first, with a name search and
 * a cursor (`<microseconds>_<app id>` of the last item); 24 a page unless
 * asked, at most 60 (DIRECTORY_PAGE_MAX, the API's `limit`).
 */
CREATE OR REPLACE FUNCTION public.arcade_directory(search text, after_cursor text, page_size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  wanted integer := greatest(1, least(coalesce(page_size, 24), 60));
  needle text := nullif(btrim(left(coalesce(search, ''), 100)), '');
  after_at timestamptz;
  after_id uuid;
  items jsonb;
  last_key text;
  more boolean;
begin
  if after_cursor is not null then
    if after_cursor !~ '^[0-9]{1,19}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'fields_invalid' using errcode = '22023', detail = 'cursor';
    end if;
    after_at := timestamptz 'epoch' + split_part(after_cursor, '_', 1)::bigint * interval '1 microsecond';
    after_id := split_part(after_cursor, '_', 2)::uuid;
  end if;
  if needle is not null then
    needle := '%' || replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with page as (
    select a, l, coalesce(l.decided_at, a.listed_at, a.created_at) as sort_at
      from public.arcade_apps a
      join public.arcade_listings l on l.id = a.approved_listing_id
     where a.status = 'listed'
       and private.arcade_playable(a, 'live')
       and (needle is null or l.name ilike needle)
       and (after_at is null
            or (coalesce(l.decided_at, a.listed_at, a.created_at), a.id) < (after_at, after_id))
     order by sort_at desc, a.id desc
     limit wanted + 1
  ), numbered as (
    select p.*, row_number() over (order by p.sort_at desc, (p.a).id desc) as n from page p
  )
  select
    coalesce(jsonb_agg(private.arcade_directory_item(n.a, n.l) order by n.n) filter (where n.n <= wanted), '[]'::jsonb),
    max(case when n.n = wanted then
      (floor(extract(epoch from n.sort_at) * 1000000))::bigint::text || '_' || (n.a).id::text end),
    count(*) > wanted
    into items, last_key, more
    from numbered n;
  return jsonb_build_object('data', items, 'next', case when more then last_key end);
end;
$$;

/**
 * A store page (2.1), only from the approved listing of a playable app, or
 * null.
 */
CREATE OR REPLACE FUNCTION public.arcade_app_page(target_slug text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select private.arcade_directory_item(a, l) || jsonb_build_object(
    -- What the store page's report dialog names (POST /api/v1/reports).
    'app_id', a.id,
    'description', l.description,
    'cover_url', private.arcade_media_key(l.id, 'cover', 0),
    'screenshots', coalesce((
      select jsonb_agg(m.image_url order by m.position)
        from public.arcade_app_media m where m.listing_id = l.id and m.kind = 'screenshot'
    ), '[]'::jsonb),
    'orientation', l.orientation,
    'privacy_url', l.privacy_url, 'terms_url', l.terms_url, 'support_url', l.support_url,
    'controller_country', l.controller_country, 'privacy_contact', l.privacy_contact,
    'host', private.arcade_origin_host(r.entry_origin),
    'scopes', to_jsonb(r.scopes), 'capabilities', to_jsonb(r.capabilities),
    'reviewed_at', greatest(l.decided_at, r.approved_at)
  )
  from public.arcade_apps a
  join public.arcade_listings l on l.id = a.approved_listing_id
  join public.arcade_releases r on r.id = a.live_release_id
  where a.slug = target_slug and private.arcade_playable(a, 'live')
$$;

-- ---------------------------------------------------------------------------
-- 5e. The backend (uloggd_backend only). User input reaches these only
-- through a pending check or a lease a user-callable function or a claim
-- created first; the URL a check fetches always comes from its row.
-- ---------------------------------------------------------------------------

/**
 * Claims the listed apps due a re-check (daily, or within the hour after a
 * report) and starts a check of each one's live release.
 */
CREATE OR REPLACE FUNCTION private.claim_arcade_rechecks(max_jobs integer)
RETURNS TABLE (check_id uuid, check_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  due record;
  started public.arcade_url_checks;
begin
  for due in
    select a.id, a.report_check_at, r.id as release_id, r.entry_url, r.entry_origin, r.data_events_url
      from public.arcade_apps a
      join public.arcade_releases r on r.id = a.live_release_id
     where a.status in ('listed', 'hidden')
       and a.live_release_id is not null
       and coalesce(a.next_check_at, '-infinity'::timestamptz) <= now()
     order by a.next_check_at nulls first
     limit greatest(1, least(coalesce(max_jobs, 4), 50))
     for update of a skip locked
  loop
    insert into public.arcade_url_checks (app_id, release_id, kind, url, origin, data_events_url, pending_until)
    values (
      due.id, due.release_id,
      case when due.report_check_at > now() - interval '1 hour' then 'report' else 'scheduled' end,
      due.entry_url, due.entry_origin, due.data_events_url, now() + interval '5 minutes'
    )
    returning * into started;
    -- Taken for half an hour; completing the check sets the real next time.
    update public.arcade_apps a set next_check_at = now() + interval '30 minutes' where a.id = due.id;
    check_id := started.id;
    check_token := started.check_token;
    return next;
  end loop;
end;
$$;

/**
 * What a pending check must fetch, for its token, until it expires, and the
 * third-party origins its release declares.
 */
CREATE OR REPLACE FUNCTION private.arcade_check_target(target_check uuid, check_token uuid)
RETURNS TABLE (
  app_id uuid, release_id uuid, url text, origin text, data_events_url text,
  third_party_origins text[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select c.app_id, c.release_id, c.url, c.origin, c.data_events_url,
         private.arcade_third_party_origins(r.third_parties)
    from public.arcade_url_checks c
    join public.arcade_releases r on r.id = c.release_id
   where c.id = $1 and c.check_token = $2
     and c.completed_at is null and c.pending_until > now()
$$;

/**
 * Records a check's result (ArcadeUrlCheckResult as snake_case JSON), once,
 * with its token, before it expires, and applies what follows (3.2, 10.3):
 * a passing proof claims the origin (or hands it over between apps of one
 * owner); for the live release, two invariant failures an hour apart hide
 * the app, a pass re-lists an app hidden that way, and a provider change
 * together with a new TLS key hides it until a re-review passes.
 */
CREATE OR REPLACE FUNCTION private.complete_arcade_url_check(target_check uuid, check_token uuid, result jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_check public.arcade_url_checks;
  the_app public.arcade_apps;
  live public.arcade_releases;
  holder private.arcade_origins;
  status_before text;
  claimed boolean := false;
  hide_reason text;
begin
  if jsonb_typeof(result) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'result';
  end if;
  select c.* into the_check from public.arcade_url_checks c where c.id = target_check for update;
  if not found or the_check.check_token is distinct from complete_arcade_url_check.check_token then
    raise exception 'check_not_found' using errcode = 'P0002';
  end if;
  if the_check.completed_at is not null or the_check.pending_until <= now() then
    raise exception 'check_stale' using errcode = '55006';
  end if;

  -- `entry.ok` is the checker's own verdict on the second invariant: a 200
  -- with text/html, no redirect.
  update public.arcade_url_checks c
     set completed_at = now(),
         proof_ok = coalesce(private.arcade_json_bool(result #> '{proof,ok}'), false),
         redirect_ok = coalesce(private.arcade_json_bool(result #> '{entry,ok}'), false),
         framing_ok = coalesce(private.arcade_json_bool(result #> '{framing,ok}'), false),
         status_code = private.arcade_json_int(result #> '{entry,status}'),
         location = private.arcade_json_text(result #> '{entry,location}', 1024),
         content_type = private.arcade_json_text(result #> '{entry,content_type}', 1024),
         x_frame_options = private.arcade_json_text(result #> '{framing,x_frame_options}', 1024),
         frame_ancestors = private.arcade_json_text(result #> '{framing,frame_ancestors}', 1024),
         hsts = private.arcade_json_text(result #> '{network,hsts}', 1024),
         entry_sha256 = case
           when lower(private.arcade_json_text(result #> '{entry,sha256}', 64)) ~ '^[0-9a-f]{64}$'
             then lower(private.arcade_json_text(result #> '{entry,sha256}', 64)) end,
         addresses = private.arcade_json_inets(result #> '{network,addresses}'),
         cname_chain = private.arcade_json_texts(result #> '{network,cname_chain}', 50, 300),
         tls_issuer = private.arcade_json_text(result #> '{network,tls_issuer}', 300),
         tls_spki_sha256 = private.arcade_json_text(result #> '{network,tls_spki_sha256}', 300),
         provider = private.arcade_json_text(result #> '{network,provider}', 300),
         signals = case
           when jsonb_typeof(result -> 'signals') = 'object' and octet_length((result -> 'signals')::text) <= 65536
             then result -> 'signals' else '{}'::jsonb end,
         data_events_check = case when jsonb_typeof(result -> 'data_events') = 'object' then result -> 'data_events' end,
         -- The fetch's error, else why the proof failed (proof_status,
         -- proof_invalid, proof_too_large, proof_app_missing).
         error = coalesce(
           private.arcade_json_text(result -> 'error', 300),
           private.arcade_json_text(result #> '{proof,error}', 300)
         )
   where c.id = the_check.id
  returning c.* into the_check;

  -- The developer's profile row first (shared), then the app's: the order
  -- the owner's writes take them in, since an origin claim reaches that row
  -- through its foreign key while the app is held.
  perform 1 from public.profiles p
   where p.id = (select a.profile_id from public.arcade_apps a where a.id = the_check.app_id)
   for key share;
  select a.* into the_app from public.arcade_apps a where a.id = the_check.app_id for update;
  status_before := the_app.status;

  -- The origin: claimed on a passing proof, or handed over between apps of
  -- one owner when the holder has nothing pending on it.
  if the_check.proof_ok and the_app.status <> 'removed' then
    select o.* into holder from private.arcade_origins o where o.origin = the_check.origin for update;
    if not found then
      insert into private.arcade_origins (origin, app_id, profile_id)
      values (the_check.origin, the_app.id, the_app.profile_id)
      on conflict (origin) do nothing;
      claimed := private.arcade_origin_held(the_check.origin, the_app.id);
      if claimed then
        insert into public.arcade_app_events (app_id, kind, release_id, metadata)
        values (the_app.id, 'origin_claimed', the_check.release_id, jsonb_build_object('origin', the_check.origin));
      end if;
    elsif holder.app_id = the_app.id then
      claimed := true;
    elsif private.arcade_origin_takeable(the_check.origin, the_app.id, the_app.profile_id) then
      update private.arcade_origins o
         set app_id = the_app.id, profile_id = the_app.profile_id, claimed_at = now()
       where o.origin = the_check.origin;
      claimed := true;
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'origin_claimed', the_check.release_id,
              jsonb_build_object('origin', the_check.origin, 'from_app', holder.app_id));
    end if;
  else
    claimed := private.arcade_origin_held(the_check.origin, the_app.id);
  end if;

  -- What a check of the live release says about the app.
  if the_check.release_id is not distinct from the_app.live_release_id
     and the_app.status in ('draft', 'listed', 'hidden') then
    select r.* into live from public.arcade_releases r where r.id = the_check.release_id;
    if the_check.provider is not null and the_check.tls_spki_sha256 is not null
       and live.approved_fingerprint is not null
       and the_check.provider is distinct from (live.approved_fingerprint ->> 'provider')
       and the_check.tls_spki_sha256 is distinct from (live.approved_fingerprint ->> 'tls_spki_sha256') then
      hide_reason := 'provider_change';
      the_app.rereview_requested_at := coalesce(the_app.rereview_requested_at, now());
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'provider_changed', live.id, jsonb_build_object(
        'check_id', the_check.id, 'provider', the_check.provider,
        'approved_provider', live.approved_fingerprint ->> 'provider'
      ));
    elsif the_check.passed then
      the_app.first_failure_at := null;
      if the_app.status = 'hidden' and the_app.hidden_reason = 'invariant' then
        the_app.status := 'listed';
        the_app.hidden_reason := null;
        insert into public.arcade_app_events (app_id, kind, release_id, metadata)
        values (the_app.id, 'relisted', live.id, jsonb_build_object('check_id', the_check.id));
      end if;
    else
      if the_app.first_failure_at is null then
        the_app.first_failure_at := now();
      elsif the_app.first_failure_at <= now() - interval '1 hour' then
        hide_reason := 'invariant';
      end if;
    end if;
    if hide_reason is not null
       and (the_app.status = 'listed'
            or (the_app.status = 'hidden' and the_app.hidden_reason = 'invariant' and hide_reason = 'provider_change')) then
      the_app.status := 'hidden';
      the_app.hidden_reason := hide_reason;
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'auto_hidden', live.id, jsonb_build_object('reason', hide_reason, 'check_id', the_check.id));
    end if;
  end if;
  if the_check.kind in ('scheduled', 'report') then
    the_app.next_check_at := now() + interval '21 hours' + random() * interval '6 hours';
  end if;

  update public.arcade_apps a
     set status = the_app.status,
         hidden_reason = the_app.hidden_reason,
         first_failure_at = the_app.first_failure_at,
         rereview_requested_at = the_app.rereview_requested_at,
         next_check_at = the_app.next_check_at,
         updated_at = now()
   where a.id = the_app.id;

  -- `hidden_reason` is the app's after the check, for the auto-hide email.
  return jsonb_build_object(
    'passed', the_check.passed, 'app_id', the_app.id, 'slug', the_app.slug,
    'status_before', status_before, 'status_after', the_app.status,
    'hidden_reason', the_app.hidden_reason,
    'origin_claimed', claimed
  );
end;
$$;

/**
 * Leases due data events for delivery, two minutes each. Only the oldest
 * open event of a player's subject in a game is ever leased: a later one
 * waits while an earlier one is out for delivery or waiting for its retry,
 * so the game's server hears a rename before the revoke that followed it,
 * whatever the replicas or the retries do (the token carries no time the
 * developer could sort by).
 */
CREATE OR REPLACE FUNCTION private.claim_arcade_data_events(max_jobs integer)
RETURNS TABLE (event_id uuid, lease_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
begin
  return query
  with due as (
    select e.id from private.arcade_data_events e
     where e.delivered_at is null and e.failed_at is null
       and e.next_attempt_at <= clock_timestamp()
       and (e.lease_until is null or e.lease_until < clock_timestamp())
       and not exists (
         select 1 from private.arcade_data_events p
          where p.app_id = e.app_id and p.subject = e.subject
            and p.delivered_at is null and p.failed_at is null
            and (p.created_at, p.id) < (e.created_at, e.id)
       )
     order by e.next_attempt_at, e.created_at, e.id
     limit greatest(1, least(coalesce(max_jobs, 10), 100))
     for update skip locked
  )
  update private.arcade_data_events e
     set lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    from due
   where e.id = due.id
  returning e.id, e.lease_token;
end;
$$;

/**
 * What a leased event delivers, and where; null without the lease.
 */
CREATE OR REPLACE FUNCTION private.arcade_data_event_payload(target_event uuid, lease_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select jsonb_build_object(
    'app_id', e.app_id, 'url', private.arcade_events_url(e.app_id), 'subject', e.subject,
    'event', e.event, 'nickname', e.nickname, 'created_at', e.created_at
  )
  from private.arcade_data_events e
  where e.id = $1 and e.lease_token = $2 and e.lease_until > now()
    and e.delivered_at is null and e.failed_at is null
$$;

/**
 * Settles a leased event: delivered, or retried after 1 min, 5 min, 30 min,
 * 2 h and 6 h, then every 12 h until 7 days have passed, then failed. Says
 * whether the owner should be emailed now: a failed attempt, retried or
 * final, when the app's owner has not been emailed about failing events in
 * the last day (5.5: at most one email a day while failures go on, from the
 * first one on, not only once an event gives up).
 */
CREATE OR REPLACE FUNCTION private.complete_arcade_data_event(
  target_event uuid,
  lease_token uuid,
  delivered boolean,
  error_code text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  ev private.arcade_data_events;
  delay interval;
  state text;
  first_today boolean := false;
begin
  select e.* into ev from private.arcade_data_events e where e.id = target_event for update;
  if not found
     or ev.lease_token is distinct from complete_arcade_data_event.lease_token
     or ev.lease_until is null or ev.lease_until < now()
     or ev.delivered_at is not null or ev.failed_at is not null then
    raise exception 'lease_lost' using errcode = '55006';
  end if;
  if delivered then
    update private.arcade_data_events e
       set delivered_at = now(), lease_token = null, lease_until = null, last_error = null
     where e.id = ev.id;
    state := 'delivered';
  else
    delay := case ev.attempts + 1
      when 1 then interval '1 minute' when 2 then interval '5 minutes'
      when 3 then interval '30 minutes' when 4 then interval '2 hours'
      when 5 then interval '6 hours' else interval '12 hours'
    end;
    -- One failure email per app per day: decide it with the app's events
    -- settled one at a time, and stamp it on the app.
    perform pg_advisory_xact_lock(hashtextextended('arcade_data_events:' || ev.app_id::text, 0));
    if now() + delay > ev.created_at + interval '7 days' then
      state := 'failed';
    else
      state := 'retry';
    end if;
    update public.arcade_apps a
       set data_events_mailed_at = now()
     where a.id = ev.app_id
       and (a.data_events_mailed_at is null or a.data_events_mailed_at <= now() - interval '1 day');
    first_today := found;
    update private.arcade_data_events e
       set attempts = e.attempts + 1,
           next_attempt_at = case when state = 'retry' then now() + delay else e.next_attempt_at end,
           failed_at = case when state = 'failed' then now() end,
           lease_token = null, lease_until = null,
           last_error = left(error_code, 200)
     where e.id = ev.id;
  end if;
  return jsonb_build_object('state', state, 'app_id', ev.app_id, 'first_failure_today', first_today);
end;
$$;

/**
 * Where to email an app's owner, in which language, and what the game is
 * called there (the approved name, else the slug).
 */
CREATE OR REPLACE FUNCTION private.arcade_owner_contact(target_app uuid)
RETURNS TABLE (email text, locale text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select u.email, p.locale::text, coalesce(l.name, a.slug)
    from public.arcade_apps a
    join public.profiles p on p.id = a.profile_id
    join uloggd_auth."user" u on u.id = p.id
    left join public.arcade_listings l on l.id = a.approved_listing_id
   where a.id = $1
$$;

/**
 * The cache keys of an app, or of every app a developer owns (either
 * argument may be null), for invalidating them after a staff decision or a
 * ban.
 */
CREATE OR REPLACE FUNCTION private.arcade_app_keys(target_app uuid, target_profile uuid)
RETURNS TABLE (app_id uuid, slug text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select a.id, a.slug from public.arcade_apps a where a.id = $1 or a.profile_id = $2
$$;

/**
 * Retention (5.6): plays 90 days, checks 180 days, delivered or failed data
 * events 30 days, removed apps' evidence 180 days. Slugs and origin claims
 * are never pruned. Run hourly by the Arcade worker.
 */
CREATE OR REPLACE FUNCTION private.prune_arcade()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
begin
  delete from public.arcade_plays p where p.last_seen_at < now() - interval '90 days';
  delete from public.arcade_url_checks c where c.created_at < now() - interval '180 days';
  delete from private.arcade_data_events e
   where coalesce(e.delivered_at, e.failed_at) < now() - interval '30 days';
  delete from public.arcade_apps a
   where a.status = 'removed' and a.removed_at < now() - interval '180 days';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Media and the account export.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.media_is_referenced(key text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
 or exists(select 1 from public.developer_apps where icon_url=key)
 or exists(select 1 from public.profile_layout_media where storage_key=key)
 or exists(select 1 from public.arcade_app_media where image_url=key)
$$;

-- The account export gains the developer apps it missed and every Arcade
-- table: the caller's apps with their listings, media, releases, checks and
-- timeline (never who reviewed them, who claimed or ran a staff check, or a
-- check's token, and nothing the owner view keeps from them: a report's
-- re-check reads as scheduled, a re-review scheduled by hand is left out),
-- their terms acceptances and origin claims, and as a player their grants,
-- the data events about them, notices and plays, and as a reviewer their
-- reviews.
CREATE OR REPLACE FUNCTION public.export_account_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select to_jsonb(p) - 'verified_by'
        from public.profiles p where p.id = private.current_profile_id()
    ),
    'library', (
      select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb)
        from public.user_games g where g.profile_id = private.current_profile_id()
    ),
    'copies', (
      select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at), '[]'::jsonb)
        from public.library_entries e where e.profile_id = private.current_profile_id()
    ),
    'ignored_games', (
      select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]'::jsonb)
        from public.ignored_games i where i.profile_id = private.current_profile_id()
    ),
    'reviews', (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
        from public.reviews r where r.profile_id = private.current_profile_id()
    ),
    'sessions', (
      select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
        from public.diary_entries d where d.profile_id = private.current_profile_id()
    ),
    'journeys', (
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        from public.journeys j where j.profile_id = private.current_profile_id()
    ),
    'lists', (
      select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
          'items', (
            select coalesce(jsonb_agg(to_jsonb(item) order by item.position, item.created_at), '[]'::jsonb)
              from public.game_list_items item where item.list_id = l.id
          ),
          'tiers', (
            select coalesce(jsonb_agg(to_jsonb(tier) order by tier.position), '[]'::jsonb)
              from public.tierlist_tiers tier where tier.list_id = l.id
          ),
          'tier_items', (
            select coalesce(jsonb_agg(to_jsonb(placed) order by placed.tier_id, placed.position), '[]'::jsonb)
              from public.tierlist_items placed where placed.list_id = l.id
          )
        )), '[]'::jsonb)
        from public.game_lists l where l.profile_id = private.current_profile_id()
    ),
    'list_folders', (
      select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
          'list_ids', (
            select coalesce(jsonb_agg(item.list_id order by item.created_at), '[]'::jsonb)
              from public.list_folder_items item where item.folder_id = f.id
          )
        ) order by f.position), '[]'::jsonb)
        from public.list_folders f where f.profile_id = private.current_profile_id()
    ),
    'awards', (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at), '[]'::jsonb)
        from public.game_awards a where a.profile_id = private.current_profile_id()
    ),
    'screenshots', (
      select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
        from public.screenshots s where s.profile_id = private.current_profile_id()
    ),
    'comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.content_comments c where c.author_id = private.current_profile_id()
    ),
    'profile_comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.profile_comments c where c.author_id = private.current_profile_id()
    ),
    'likes', (
      select coalesce(jsonb_agg(to_jsonb(k) order by k.created_at), '[]'::jsonb)
        from public.content_likes k where k.profile_id = private.current_profile_id()
    ),
    'follows', (
      select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb)
        from public.follows f where f.follower_id = private.current_profile_id()
    ),
    'drafts', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.drafts d where d.profile_id = private.current_profile_id()
    ),
    'profile_layout', (
      select to_jsonb(layout)
        from public.profile_layouts layout
       where layout.profile_id = private.current_profile_id()
    ),
    'minerals', (
      select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
        from public.mineral_grants m where m.profile_id = private.current_profile_id()
    ),
    'recently_viewed', (
      select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb)
        from public.content_views v where v.viewer_id = private.current_profile_id()
    ),
    'developer_apps', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.developer_apps d where d.profile_id = private.current_profile_id()
    ),
    -- Without when a report or staff asked for a re-check or a re-review,
    -- which the owner view leaves out too (the column grants above), and
    -- with each check's kind as the owner view shows it.
    'arcade_apps', (
      select coalesce(jsonb_agg(
          to_jsonb(a) - 'report_check_at' - 'rereview_requested_at' - 'next_check_at'
          || jsonb_build_object(
          'listings', (
            select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
                'media', (
                  select coalesce(jsonb_agg(to_jsonb(m) order by m.kind, m.position), '[]'::jsonb)
                    from public.arcade_app_media m where m.listing_id = l.id
                )
              ) order by l.number), '[]'::jsonb)
              from public.arcade_listings l where l.app_id = a.id
          ),
          'releases', (
            select coalesce(jsonb_agg(
                to_jsonb(r) - 'review_claimed_by' - 'review_claimed_until' order by r.number
              ), '[]'::jsonb)
              from public.arcade_releases r where r.app_id = a.id
          ),
          'checks', (
            select coalesce(jsonb_agg(
                to_jsonb(c) - 'check_token' - 'requested_by'
                  || jsonb_build_object('kind', private.arcade_owner_check_kind(c))
                order by c.created_at
              ), '[]'::jsonb)
              from public.arcade_url_checks c where c.app_id = a.id
          ),
          'events', (
            select coalesce(jsonb_agg(
                jsonb_build_object('kind', e.kind, 'at', e.at, 'release_id', e.release_id) order by e.at, e.id
              ), '[]'::jsonb)
              from public.arcade_app_events e
             where e.app_id = a.id and not private.arcade_staff_only_event(e.kind)
          )
        ) order by a.created_at), '[]'::jsonb)
        from public.arcade_apps a where a.profile_id = private.current_profile_id()
    ),
    'arcade_developer_terms', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.accepted_at), '[]'::jsonb)
        from private.arcade_developer_terms t where t.profile_id = private.current_profile_id()
    ),
    'arcade_origins', (
      select coalesce(jsonb_agg(to_jsonb(o) order by o.claimed_at), '[]'::jsonb)
        from private.arcade_origins o where o.profile_id = private.current_profile_id()
    ),
    'arcade_grants', (
      select coalesce(jsonb_agg(to_jsonb(g) order by g.granted_at), '[]'::jsonb)
        from public.arcade_grants g where g.profile_id = private.current_profile_id()
    ),
    -- What uloggd keeps and sends a game about the player's grants (renames,
    -- revokes and their delivery), found by the grant's pairwise subject;
    -- without the worker's lease.
    'arcade_data_events', (
      select coalesce(jsonb_agg(
          to_jsonb(e) - 'lease_token' - 'lease_until' order by e.created_at, e.id
        ), '[]'::jsonb)
        from private.arcade_data_events e
        join public.arcade_grants g on g.app_id = e.app_id and g.subject = e.subject
       where g.profile_id = private.current_profile_id()
    ),
    'arcade_notices', (
      select coalesce(jsonb_agg(to_jsonb(n) order by n.accepted_at), '[]'::jsonb)
        from public.arcade_notices n where n.profile_id = private.current_profile_id()
    ),
    'arcade_plays', (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.started_at), '[]'::jsonb)
        from public.arcade_plays p where p.profile_id = private.current_profile_id()
    ),
    'arcade_reviews', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.claimed_at), '[]'::jsonb)
        from public.arcade_reviews v where v.reviewer_id = private.current_profile_id()
    )
  )
  where private.current_profile_id() is not null
$function$;

-- ---------------------------------------------------------------------------
-- 7. Privileges. Every function above is closed to PUBLIC; the owner's and
-- the player's open to uloggd_authenticated, the readers to both request
-- roles, the backend's to uloggd_backend alone.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.arcade_eligibility_of(uuid), private.arcade_owner_app(uuid, boolean),
  private.arcade_listing_input(jsonb), private.arcade_draft_listing(public.arcade_apps),
  private.arcade_release_input(jsonb), private.arcade_fresh_check(uuid, uuid, text),
  private.arcade_launch_target(text, text, uuid), private.arcade_own_play(uuid, text, boolean),
  private.arcade_play_state_json(public.arcade_plays), private.arcade_credit(public.arcade_plays, integer),
  private.arcade_review_open(public.arcade_plays),
  private.arcade_live_play(uuid), private.arcade_play_identity(public.arcade_plays),
  private.arcade_directory_item(public.arcade_apps, public.arcade_listings),
  private.arcade_shown_listing(uuid, text)
FROM PUBLIC;

REVOKE ALL ON FUNCTION
  public.arcade_eligibility(), public.enable_arcade_app(uuid, text, text, text),
  public.arcade_owner_view(uuid), public.save_arcade_listing(uuid, jsonb),
  public.set_arcade_listing_media(uuid, text, smallint, text),
  public.submit_arcade_listing(uuid), public.save_arcade_release(uuid, uuid, jsonb),
  public.begin_arcade_url_check(uuid, uuid, text),
  public.submit_arcade_release(uuid, uuid, uuid), public.withdraw_arcade_release(uuid, uuid),
  public.set_arcade_live_release(uuid, uuid, uuid), public.remove_arcade_app(uuid),
  public.arcade_frame_policy(text, text), public.launch_arcade_app(text, text, text, text),
  public.arcade_play_state(uuid, text), public.touch_arcade_play(uuid, text, integer),
  public.end_arcade_play(uuid, text, integer), public.accept_arcade_notice(uuid),
  public.grant_arcade_scopes(uuid, text[], text, text, text), public.read_arcade_player(uuid),
  public.arcade_identity_claims(uuid, text), public.arcade_grants(),
  public.set_arcade_nickname(uuid, text), public.revoke_arcade_grant(uuid),
  public.forget_arcade_grant(uuid), public.arcade_consent_context(uuid),
  public.arcade_directory(text, text, integer), public.arcade_app_page(text),
  private.claim_arcade_rechecks(integer), private.arcade_check_target(uuid, uuid),
  private.complete_arcade_url_check(uuid, uuid, jsonb),
  private.claim_arcade_data_events(integer), private.arcade_data_event_payload(uuid, uuid),
  private.complete_arcade_data_event(uuid, uuid, boolean, text),
  private.arcade_owner_contact(uuid), private.arcade_app_keys(uuid, uuid), private.prune_arcade()
FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

GRANT EXECUTE ON FUNCTION
  public.arcade_eligibility(), public.enable_arcade_app(uuid, text, text, text),
  public.arcade_owner_view(uuid), public.save_arcade_listing(uuid, jsonb),
  public.set_arcade_listing_media(uuid, text, smallint, text),
  public.submit_arcade_listing(uuid), public.save_arcade_release(uuid, uuid, jsonb),
  public.begin_arcade_url_check(uuid, uuid, text),
  public.submit_arcade_release(uuid, uuid, uuid), public.withdraw_arcade_release(uuid, uuid),
  public.set_arcade_live_release(uuid, uuid, uuid), public.remove_arcade_app(uuid),
  public.arcade_frame_policy(text, text), public.launch_arcade_app(text, text, text, text),
  public.arcade_play_state(uuid, text), public.touch_arcade_play(uuid, text, integer),
  public.end_arcade_play(uuid, text, integer), public.accept_arcade_notice(uuid),
  public.grant_arcade_scopes(uuid, text[], text, text, text), public.read_arcade_player(uuid),
  public.arcade_identity_claims(uuid, text), public.arcade_grants(),
  public.set_arcade_nickname(uuid, text), public.revoke_arcade_grant(uuid),
  public.forget_arcade_grant(uuid), public.arcade_consent_context(uuid)
TO uloggd_authenticated;

GRANT EXECUTE ON FUNCTION
  public.arcade_directory(text, text, integer), public.arcade_app_page(text)
TO uloggd_anon, uloggd_authenticated;

GRANT EXECUTE ON FUNCTION
  private.claim_arcade_rechecks(integer), private.arcade_check_target(uuid, uuid),
  private.complete_arcade_url_check(uuid, uuid, jsonb),
  private.claim_arcade_data_events(integer), private.arcade_data_event_payload(uuid, uuid),
  private.complete_arcade_data_event(uuid, uuid, boolean, text),
  private.arcade_owner_contact(uuid), private.arcade_app_keys(uuid, uuid), private.prune_arcade()
TO uloggd_backend;

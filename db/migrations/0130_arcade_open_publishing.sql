-- Arcade, phase 2b: who may publish, and internationalized hosts.
--
-- The design is docs/architecture/arcade.md; the signatures, shapes and
-- refusal reasons are docs/architecture/arcade-contract.md and
-- src/features/arcade/contracts.ts (Eligibility, ArcadeAccessOverview,
-- ARCADE_SETTING_RANGES, ARCADE_SETTINGS_SAFE). This file adds, in order:
--
--  1. Pure helpers: RFC 3492 decoding of an `xn--` label, the Unicode form
--     of a host, whether a host has an internationalized label and which
--     input of a release names one, and whether a settings change only
--     moves switches to their safe values. arcade_host_valid, which the
--     CHECKs of arcade_releases call, now also accepts an `xn--` label that
--     decodes, when the decoded host is plain text that does not read as
--     uloggd; the development URL's origin rule keeps refusing every `xn--`
--     https host, as it did. Whether a release may use one at all is the
--     `allow_idn` switch.
--  2. The settings gain ten columns: the switches open_publishing,
--     allow_idn, network_lookups and report_hold_mode (all off), the number
--     of games an account that is not invited may hold, the youngest domain
--     a release may use, the report hold threshold, window and daily cap,
--     and open_publishing_min_terms, the terms version counsel approved for
--     open publishing, which only a migration sets. Then the accounts
--     blocked from publishing.
--  3. set_arcade_settings and the settings JSON learn the new keys. A change
--     that only moves switches to their safe values
--     (private.arcade_settings_restrictive) needs an ADMIN but no passkey
--     session, so a lost passkey never keeps a switch on; turning open
--     publishing on is `terms_not_ready` until the terms counsel approved
--     are published.
--  4. Publisher blocks (any staff member adds one, an ADMIN on a passkey
--     session lifts it), accepting the current developer terms again after
--     a new version, and the publisher gate: `publisher_blocked` on every
--     owner write that builds towards publishing, and, on those that put
--     something in front of reviewers or players, `not_allowlisted` for an
--     account that is not invited while open publishing is off (so turning
--     it off takes publishing back to the invited accounts) and
--     `terms_required`.
--  5. Eligibility and enabling: open publishing, the block and the app limit
--     of an account that is not invited.
--  6. The owner's writes behind the gate, and the IDN switch on saving,
--     submitting and making live a release; a development URL never takes
--     an `xn--` host. A per-account ceiling on the host lookups the
--     development URL route makes before it saves one.
--  7. The access overview lists the blocks; the export says since when the
--     account is blocked.
--
-- New refusal reasons: publisher_blocked (42501), arcade_app_limit and
-- terms_not_ready (55006). `not_allowlisted` (42501), which only enabling
-- answered, now also comes from submitting a listing or a release and from
-- making one live. `url_denied` gains DETAIL `idn`: an `xn--` host
-- while allow_idn is off, or any on a development URL. Its HINT names the
-- input (`entry_url`, `data_events_url`, `third_parties.<n>.origin`, `url`),
-- since DETAIL says why rather than where. Every refusal raises MESSAGE = the
-- reason and the SQLSTATE of its class.
--
-- The build running before this one keeps working:
--
--  - Every switch is off. With open_publishing off, enable_arcade_app
--    refuses an account that is not invited with `not_allowlisted` before
--    the app limit is read, as before. With allow_idn off an `xn--` host is
--    still refused: the previous build's routes refuse one before it
--    reaches the database, and a call that skipped them now meets
--    `url_denied` instead of `url_invalid`.
--  - `publisher_blocked` needs a block, which only the new console writes.
--    `terms_required` on submitting and making live needs a terms version
--    the account has not accepted: every account with an Arcade app
--    accepted the current one to enable it, and this file leaves the
--    version as it is (the counsel revision changes it).
--  - `not_allowlisted` on submitting and making live needs an account with
--    an Arcade game that is not invited. Before this file only an invited
--    account could enable a game, so the one such account is one whose
--    invitation staff withdrew: it keeps its games, live ones included, as
--    before, but from now on submits and makes live nothing more, which is
--    what withdrawing an invitation was for. The previous build already
--    maps the reason, the one enabling answered.
--  - The replaced functions keep their signatures, parameter names and
--    result types. The previous console sends set_arcade_settings the old
--    keys only, which need the passkey as they did. The access overview,
--    the settings, eligibility and the export carry new keys, which the
--    previous build forwards or ignores.
--  - The new columns have constant defaults, and the new table is read only
--    by the functions here.
--
-- Locks. Section 1 only creates functions; replacing arcade_host_valid
-- touches no table, and the CHECKs that call it only widen, so every stored
-- row stays valid and nothing is scanned. Section 2 then takes, in this
-- order and until the COMMIT, which follows within milliseconds (the rest
-- of the file only creates functions and grants):
--
--  - public.profiles in SHARE ROW EXCLUSIVE, as 0128 and 0129 do, since an
--    account deletion holds it and then reaches the settings' updated_by
--    and the new table through their foreign keys;
--  - ACCESS EXCLUSIVE on private.arcade_settings: new columns with constant
--    defaults, so nothing is rewritten, and their checks read the one row;
--  - the new private.arcade_publisher_blocks, whose foreign keys reference
--    profiles, already held.
--
-- A launch and a consent read the settings before they touch anything this
-- file changes, and no request writes profiles after reading the settings,
-- so each either finishes first or waits for the commit holding nothing
-- this file needs: the order 0129's lock test replays.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns, their checks and the table are IF NOT
-- EXISTS, functions are replaced, grants are restated.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Pure helpers.
-- ---------------------------------------------------------------------------

-- The Unicode text an `xn--` label stands for (RFC 3492, section 6.2), or
-- null when it is not one: no `xn--` prefix (in any case), a character
-- outside ASCII, a character Punycode has no digit for, a sequence that ends
-- mid-number, an overflow past 2^31 - 1, a surrogate or a code point past
-- U+10FFFF, or a result that is all ASCII, which no A-label may be. The case
-- annotations RFC 3492 allows are ignored, as browsers do. The same steps as
-- decodePunycode in src/shared/security/idn.ts, which tests/db/arcade-idn
-- compares it with; decoding proves nothing about the label on its own.
CREATE OR REPLACE FUNCTION private.arcade_punycode_decode(label text)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE SET search_path = ''
AS $$
declare
  input text;
  input_length integer;
  delimiter integer;
  output integer[] := '{}';
  n bigint := 128;
  bias bigint := 72;
  i bigint := 0;
  pos integer;
  previous bigint;
  weight bigint;
  k bigint;
  code integer;
  digit integer;
  threshold bigint;
  points integer;
  scaled bigint;
  shift bigint;
begin
  if pg_catalog.char_length(label) > 253
     or pg_catalog.translate(pg_catalog.left(label, 4), 'XN', 'xn') <> 'xn--' then
    return null;
  end if;
  input := pg_catalog.substr(label, 5);
  if input ~ '[^\u0001-\u007f]' then
    return null;
  end if;
  input_length := pg_catalog.char_length(input);

  -- Everything before the last hyphen is copied as it is; when nothing comes
  -- before it, that hyphen is read as a digit like any other (and fails).
  -- Positions count from 0, as the RFC's do.
  delimiter := pg_catalog.strpos(pg_catalog.reverse(input), '-');
  delimiter := case when delimiter = 0 then -1 else input_length - delimiter end;
  for copied in 1 .. delimiter loop
    output := output || pg_catalog.ascii(pg_catalog.substr(input, copied, 1));
  end loop;

  pos := case when delimiter > 0 then delimiter + 1 else 0 end;
  while pos < input_length loop
    previous := i;
    weight := 1;
    k := 36;
    loop
      if pos >= input_length then
        return null;
      end if;
      code := pg_catalog.ascii(pg_catalog.substr(input, pos + 1, 1));
      pos := pos + 1;
      digit := case
        when code between 48 and 57 then code - 22
        when code between 65 and 90 then code - 65
        when code between 97 and 122 then code - 97
        else -1
      end;
      if digit < 0 or digit > (2147483647 - i) / weight then
        return null;
      end if;
      i := i + digit * weight;
      threshold := case when k <= bias then 1 when k >= bias + 26 then 26 else k - bias end;
      exit when digit < threshold;
      if weight > 2147483647 / (36 - threshold) then
        return null;
      end if;
      weight := weight * (36 - threshold);
      k := k + 36;
    end loop;

    -- The bias adaptation of section 6.1.
    points := pg_catalog.cardinality(output) + 1;
    scaled := case when previous = 0 then (i - previous) / 700 else (i - previous) / 2 end;
    scaled := scaled + scaled / points;
    shift := 0;
    while scaled > 455 loop
      scaled := scaled / 35;
      shift := shift + 36;
    end loop;
    bias := shift + (36 * scaled) / (scaled + 38);

    if i / points > 2147483647 - n then
      return null;
    end if;
    n := n + i / points;
    i := i % points;
    if n > 1114111 or n between 55296 and 57343 then
      return null;
    end if;
    output := output[1:i::integer] || n::integer || output[(i + 1)::integer:];
    i := i + 1;
  end loop;

  if not exists (select 1 from pg_catalog.unnest(output) as c(point) where c.point >= 128) then
    return null;
  end if;
  return (
    select pg_catalog.string_agg(pg_catalog.chr(c.point), '' order by c.at)
      from pg_catalog.unnest(output) with ordinality as c(point, at)
  );
end;
$$;

-- A host as a reader sees it: every `xn--` label decoded, the others as they
-- are. Null when one does not decode.
CREATE OR REPLACE FUNCTION private.arcade_idn_unicode(host text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = ''
AS $$
  select case when bool_and(l.decoded is not null) then string_agg(l.decoded, '.' order by l.at) end
    from (
      select t.at,
             case when t.label ~ '^[xX][nN]--' then private.arcade_punycode_decode(t.label) else t.label end as decoded
        from pg_catalog.regexp_split_to_table(host, '\.') with ordinality as t(label, at)
    ) as l
$$;

-- Whether a host has an internationalized (`xn--`) label.
CREATE OR REPLACE FUNCTION private.arcade_has_idn(host text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(host ~ '(^|\.)[xX][nN]--', false)
$$;

-- A host a release may name (3.1): lowercase LDH labels, at least two, at
-- most 253 characters, not an IP literal, none of the special-use names,
-- nothing of uloggd's or its hosting's. Since 0130 an `xn--` label is a
-- host's too when it decodes, and the decoded host is plain text (no
-- control, bidi or zero-width character) that does not read as uloggd
-- either. Wider than 0127's rule and never narrower, so the CHECKs that call
-- it hold every row they held. The label rules a browser and a reader need
-- (script mixing, whole-script look-alikes, the WHATWG round trip) are the
-- route's (idnLabelVerdict in src/shared/security/idn.ts), which are
-- stricter; whether a release may use such a host at all is `allow_idn`.
CREATE OR REPLACE FUNCTION private.arcade_host_valid(host text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    host ~ '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'
    and char_length(host) <= 253
    and host !~ '\.[0-9]+$'
    and host !~ '(^|\.)(localhost|local|internal|lan|home\.arpa|test|example|invalid|onion)$'
    and host <> 'blob.squarecloud.dev'
    and host !~ '(^|\.)squareweb\.app$'
    and not private.arcade_names_uloggd(host)
    and case
      when host !~ '(^|\.)xn--' then true
      else private.arcade_plain_text(private.arcade_idn_unicode(host), false)
        and not private.arcade_names_uloggd(private.arcade_idn_unicode(host))
    end,
    false
  )
$$;

-- An origin a development URL may use (0129), with the same meaning it had:
-- its https branch keeps refusing every `xn--` host now that
-- arcade_host_valid accepts some, so the CHECK on arcade_dev_overrides
-- holds exactly what it held. A development URL never takes an
-- internationalized host (set_arcade_dev_override says `idn`).
CREATE OR REPLACE FUNCTION private.arcade_override_origin_valid(origin text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    origin !~ '^http://[^/]*:80$'
    and origin !~ '^https://[^/]*:443$'
    and case
      when origin ~ '^https?://(?:localhost|127\.0\.0\.1|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+localhost)(?::[1-9][0-9]{0,4})?$'
        then not private.arcade_names_uloggd(origin)
          and coalesce(substring(origin from ':([0-9]+)$')::integer <= 65535, true)
      when origin ~ '^https://[^/:?#@]+(?::[1-9][0-9]{0,4})?$'
        then private.arcade_host_valid(substring(origin from '^https://([^/:?#@]+)'))
          and substring(origin from '^https://([^/:?#@]+)') !~ '(^|\.)xn--'
          and substring(origin from '^https://([^/:?#@]+)') !~ '\.(?:[0-9]+|0x[0-9a-f]*)$'
          and coalesce(substring(origin from ':([0-9]+)$')::integer <= 65535, true)
      else false
    end,
    false
  )
$$;

-- The first input of a release that names an internationalized host, as the
-- release form names its inputs: `entry_url`, `data_events_url`, then
-- `third_parties.<n>.origin`. Null when none does.
CREATE OR REPLACE FUNCTION private.arcade_release_idn_field(entry_origin text, data_events_url text, third_parties jsonb)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case
    when private.arcade_has_idn(private.arcade_origin_host(entry_origin)) then 'entry_url'
    when private.arcade_has_idn(private.arcade_origin_host(private.arcade_url_origin(data_events_url))) then 'data_events_url'
    else (
      select 'third_parties.' || (t.at - 1)::text || '.origin'
        from jsonb_array_elements(case when jsonb_typeof(third_parties) = 'array' then third_parties else '[]'::jsonb end)
             with ordinality as t(item, at)
       where jsonb_typeof(t.item) = 'object'
         and private.arcade_has_idn(private.arcade_origin_host(t.item ->> 'origin'))
       order by t.at
       limit 1
    )
  end
$$;

-- Whether a settings change only moves switches to their safe values: open
-- publishing, IDN and network lookups off, report holds `off`. Such a change
-- needs an ADMIN but not a passkey session, so turning something off is
-- never held up by a lost passkey. Anything else is not restrictive, an
-- empty change and a lowered cap included. ARCADE_SETTINGS_SAFE in
-- src/features/arcade/contracts.ts is the same list.
CREATE OR REPLACE FUNCTION private.arcade_settings_restrictive(changes jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case
    when jsonb_typeof(changes) is distinct from 'object' then false
    when changes = '{}'::jsonb then false
    else not exists (
      select 1 from jsonb_each(changes) as e(key, value)
       where e.value is distinct from (case e.key
         when 'open_publishing' then 'false'::jsonb
         when 'allow_idn' then 'false'::jsonb
         when 'network_lookups' then 'false'::jsonb
         when 'report_hold_mode' then '"off"'::jsonb
       end)
    )
  end
$$;

-- ---------------------------------------------------------------------------
-- 2. The settings and the publisher blocks (the locks of the header).
-- ---------------------------------------------------------------------------

LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

-- Every switch off; each value inside the range set_arcade_settings holds it
-- to. open_publishing_min_terms is not a setting: it names the terms version
-- counsel approved for open publishing (a date), set only by the migration
-- that publishes those terms, and open_publishing cannot be turned on before
-- it is at or before the current version. report_hold_* and network_lookups,
-- min_domain_age_days are read by 0131 and 0132.
ALTER TABLE private.arcade_settings
  ADD COLUMN IF NOT EXISTS open_publishing boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS open_publishing_min_terms text
    CONSTRAINT arcade_settings_open_publishing_min_terms CHECK (
      open_publishing_min_terms IS NULL OR open_publishing_min_terms ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    ),
  ADD COLUMN IF NOT EXISTS open_publisher_app_limit smallint NOT NULL DEFAULT 3
    CONSTRAINT arcade_settings_open_publisher_app_limit CHECK (open_publisher_app_limit BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS allow_idn boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS network_lookups boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_domain_age_days smallint NOT NULL DEFAULT 0
    CONSTRAINT arcade_settings_min_domain_age_days CHECK (min_domain_age_days BETWEEN 0 AND 90),
  ADD COLUMN IF NOT EXISTS report_hold_mode text NOT NULL DEFAULT 'off'
    CONSTRAINT arcade_settings_report_hold_mode CHECK (report_hold_mode IN ('off', 'child_safety', 'all')),
  ADD COLUMN IF NOT EXISTS report_hold_threshold numeric(4,1) NOT NULL DEFAULT 3.0
    CONSTRAINT arcade_settings_report_hold_threshold CHECK (report_hold_threshold BETWEEN 2 AND 20),
  ADD COLUMN IF NOT EXISTS report_hold_window_hours smallint NOT NULL DEFAULT 24
    CONSTRAINT arcade_settings_report_hold_window_hours CHECK (report_hold_window_hours BETWEEN 1 AND 168),
  ADD COLUMN IF NOT EXISTS report_hold_daily_cap smallint NOT NULL DEFAULT 5
    CONSTRAINT arcade_settings_report_hold_daily_cap CHECK (report_hold_daily_cap BETWEEN 0 AND 50);

-- Accounts staff blocked from publishing, invited or not: they keep their
-- games and may still withdraw a release or remove a game, but enable,
-- edit, check, submit, make live and set a development URL nothing. Gone
-- with the account.
CREATE TABLE IF NOT EXISTS private.arcade_publisher_blocks (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason text NOT NULL CONSTRAINT arcade_publisher_blocks_reason CHECK (char_length(reason) BETWEEN 1 AND 1000),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.arcade_publisher_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arcade_publisher_blocks FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. The settings, as staff read and change them.
-- ---------------------------------------------------------------------------

-- The settings as the access view and set_arcade_settings answer them, with
-- 0130's switches and values. open_publishing_min_terms is read-only.
CREATE OR REPLACE FUNCTION private.arcade_settings_json()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'require_staff_passkey', s.require_staff_passkey,
    'min_player_age', s.min_player_age,
    'terms_version', s.terms_version,
    'consent_version', s.consent_version,
    'rereview_sample_size', s.rereview_sample_size,
    'open_publishing', s.open_publishing,
    'open_publishing_min_terms', s.open_publishing_min_terms,
    'open_publisher_app_limit', s.open_publisher_app_limit,
    'allow_idn', s.allow_idn,
    'network_lookups', s.network_lookups,
    'min_domain_age_days', s.min_domain_age_days,
    'report_hold_mode', s.report_hold_mode,
    'report_hold_threshold', s.report_hold_threshold,
    'report_hold_window_hours', s.report_hold_window_hours,
    'report_hold_daily_cap', s.report_hold_daily_cap
  )
  from private.arcade_settings s where s.id
$$;

/**
 * Changes the Arcade settings, ADMIN only: `require_staff_passkey`,
 * `min_player_age` (12 to 18), `rereview_sample_size` (0 to 10), and since
 * 0130 the switches `open_publishing`, `allow_idn`, `network_lookups` and
 * `report_hold_mode` (off, child_safety, all), `open_publisher_app_limit`
 * (1 to 10), `min_domain_age_days` (0 to 90), `report_hold_threshold` (2 to
 * 20, one decimal place), `report_hold_window_hours` (1 to 168) and
 * `report_hold_daily_cap` (0 to 50). DETAIL names the first key refused.
 * A passkey session too, unless the change only turns switches off
 * (private.arcade_settings_restrictive). Turning open publishing on is
 * `terms_not_ready` until open_publishing_min_terms names a version at or
 * before the current terms. Answers the settings as they now are, in one
 * audit line. The terms and consent versions, and the terms open publishing
 * waits for, are not settings: each names a text a build ships, so it
 * changes with its text in a release and a migration, never from the
 * console.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_settings(changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  current_settings private.arcade_settings;
  bad text;
begin
  perform private.arcade_require_admin(caller);
  if not private.arcade_settings_restrictive(changes) then
    perform private.arcade_require_passkey();
  end if;
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'changes';
  end if;
  bad := (
    select k.key from jsonb_object_keys(changes) as k(key)
     where k.key not in (
       'require_staff_passkey', 'min_player_age', 'rereview_sample_size',
       'open_publishing', 'open_publisher_app_limit', 'allow_idn', 'network_lookups',
       'min_domain_age_days', 'report_hold_mode', 'report_hold_threshold',
       'report_hold_window_hours', 'report_hold_daily_cap'
     )
     order by k.key
     limit 1
  );
  bad := coalesce(bad, case
    when changes ? 'require_staff_passkey' and jsonb_typeof(changes -> 'require_staff_passkey') <> 'boolean'
      then 'require_staff_passkey'
    when changes ? 'min_player_age'
      and coalesce(private.arcade_json_int(changes -> 'min_player_age') not between 12 and 18, true)
      then 'min_player_age'
    when changes ? 'rereview_sample_size'
      and coalesce(private.arcade_json_int(changes -> 'rereview_sample_size') not between 0 and 10, true)
      then 'rereview_sample_size'
    when changes ? 'open_publishing' and jsonb_typeof(changes -> 'open_publishing') <> 'boolean'
      then 'open_publishing'
    when changes ? 'open_publisher_app_limit'
      and coalesce(private.arcade_json_int(changes -> 'open_publisher_app_limit') not between 1 and 10, true)
      then 'open_publisher_app_limit'
    when changes ? 'allow_idn' and jsonb_typeof(changes -> 'allow_idn') <> 'boolean'
      then 'allow_idn'
    when changes ? 'network_lookups' and jsonb_typeof(changes -> 'network_lookups') <> 'boolean'
      then 'network_lookups'
    when changes ? 'min_domain_age_days'
      and coalesce(private.arcade_json_int(changes -> 'min_domain_age_days') not between 0 and 90, true)
      then 'min_domain_age_days'
    when changes ? 'report_hold_mode'
      and coalesce(
        jsonb_typeof(changes -> 'report_hold_mode') <> 'string'
          or (changes ->> 'report_hold_mode') not in ('off', 'child_safety', 'all'),
        true
      )
      then 'report_hold_mode'
    -- numeric(4,1): a value with more decimal places would be rounded in
    -- silence, so it is refused instead.
    when changes ? 'report_hold_threshold'
      and case
        when jsonb_typeof(changes -> 'report_hold_threshold') is distinct from 'number' then true
        else (changes ->> 'report_hold_threshold')::numeric not between 2 and 20
          or (changes ->> 'report_hold_threshold')::numeric <> round((changes ->> 'report_hold_threshold')::numeric, 1)
      end
      then 'report_hold_threshold'
    when changes ? 'report_hold_window_hours'
      and coalesce(private.arcade_json_int(changes -> 'report_hold_window_hours') not between 1 and 168, true)
      then 'report_hold_window_hours'
    when changes ? 'report_hold_daily_cap'
      and coalesce(private.arcade_json_int(changes -> 'report_hold_daily_cap') not between 0 and 50, true)
      then 'report_hold_daily_cap'
  end);
  if bad is not null then
    raise exception 'fields_invalid' using errcode = '22023', detail = bad;
  end if;
  select s.* into current_settings from private.arcade_settings s where s.id for update;
  -- Open publishing waits for the terms counsel approved for it: a version
  -- named by a migration, published at or before the current one.
  if coalesce(private.arcade_json_bool(changes -> 'open_publishing'), false)
     and not coalesce(current_settings.open_publishing_min_terms <= current_settings.terms_version, false) then
    raise exception 'terms_not_ready' using errcode = '55006';
  end if;
  update private.arcade_settings s
     set require_staff_passkey = coalesce(private.arcade_json_bool(changes -> 'require_staff_passkey'), s.require_staff_passkey),
         min_player_age = coalesce(private.arcade_json_int(changes -> 'min_player_age')::smallint, s.min_player_age),
         rereview_sample_size = coalesce(
           private.arcade_json_int(changes -> 'rereview_sample_size')::smallint, s.rereview_sample_size
         ),
         open_publishing = coalesce(private.arcade_json_bool(changes -> 'open_publishing'), s.open_publishing),
         open_publisher_app_limit = coalesce(
           private.arcade_json_int(changes -> 'open_publisher_app_limit')::smallint, s.open_publisher_app_limit
         ),
         allow_idn = coalesce(private.arcade_json_bool(changes -> 'allow_idn'), s.allow_idn),
         network_lookups = coalesce(private.arcade_json_bool(changes -> 'network_lookups'), s.network_lookups),
         min_domain_age_days = coalesce(
           private.arcade_json_int(changes -> 'min_domain_age_days')::smallint, s.min_domain_age_days
         ),
         report_hold_mode = coalesce(changes ->> 'report_hold_mode', s.report_hold_mode),
         report_hold_threshold = coalesce((changes ->> 'report_hold_threshold')::numeric, s.report_hold_threshold),
         report_hold_window_hours = coalesce(
           private.arcade_json_int(changes -> 'report_hold_window_hours')::smallint, s.report_hold_window_hours
         ),
         report_hold_daily_cap = coalesce(
           private.arcade_json_int(changes -> 'report_hold_daily_cap')::smallint, s.report_hold_daily_cap
         ),
         updated_at = now(), updated_by = caller
   where s.id;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, null, 'ARCADE_ACCESS_CHANGED', null,
          jsonb_build_object('access', 'settings', 'changes', changes));
  return private.arcade_settings_json();
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Publisher blocks, the developer terms, and the publisher gate.
-- ---------------------------------------------------------------------------

-- What an owner write that builds towards publishing needs of its caller
-- besides ownership, the second factor and no site ban (arcade_owner_app):
-- no publisher block (`publisher_blocked`), and, for the writes that put
-- something in front of reviewers or players (`needs_terms`), an invitation
-- while open publishing is off (`not_allowlisted`) and the current
-- developer terms as the newest the account accepted (`terms_required`), so
-- a new version is accepted before anything else is submitted or made live.
-- The invitation is asked here, and not only on enabling, because turning
-- open publishing off is the emergency move, which needs no passkey: it
-- must take publishing back to the invited accounts, not only stop new
-- games, or staff would have to block one by one every account that enabled
-- a game while it was on. Those accounts keep their games, live ones
-- included, and may still save and check drafts. Withdrawing, removing,
-- reading and launching never ask.
CREATE OR REPLACE FUNCTION private.arcade_publisher_gate(caller uuid, needs_terms boolean)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
begin
  if exists (select 1 from private.arcade_publisher_blocks b where b.profile_id = caller) then
    raise exception 'publisher_blocked' using errcode = '42501';
  end if;
  if needs_terms
     and not coalesce((select s.open_publishing from private.arcade_settings s where s.id), false)
     and not exists (select 1 from private.arcade_publishers p where p.profile_id = caller) then
    raise exception 'not_allowlisted' using errcode = '42501';
  end if;
  if needs_terms and (
    select t.version from private.arcade_developer_terms t
     where t.profile_id = caller
     order by t.accepted_at desc, t.version desc
     limit 1
  ) is distinct from (select s.terms_version from private.arcade_settings s where s.id) then
    raise exception 'terms_required' using errcode = '42501';
  end if;
end;
$$;

/**
 * Blocks an account from publishing on Arcade (`blocked` true, with a reason
 * of 1 to 1000 characters), by any staff member at once, or lifts the block,
 * ADMIN only on a passkey session. A block already in place takes the new
 * reason. The account keeps its games; the publisher gate refuses its
 * writes. One audit line when something changed.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_publisher_block(target_profile uuid, blocked boolean, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(false);
  clean_reason text := private.arcade_clean_note(set_arcade_publisher_block.reason, 'reason', 1000);
  touched integer;
begin
  if set_arcade_publisher_block.blocked is null then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'blocked';
  end if;
  if not set_arcade_publisher_block.blocked then
    perform private.arcade_require_admin(caller);
    perform private.arcade_require_passkey();
  end if;
  perform 1 from public.profiles p where p.id = target_profile for key share;
  if not found then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'profile_id';
  end if;

  if set_arcade_publisher_block.blocked then
    if clean_reason is null then
      raise exception 'fields_invalid' using errcode = '22023', detail = 'reason';
    end if;
    insert into private.arcade_publisher_blocks as b (profile_id, reason, added_by)
    values (target_profile, clean_reason, caller)
    on conflict (profile_id) do update set reason = excluded.reason
      where b.reason is distinct from excluded.reason;
  else
    delete from private.arcade_publisher_blocks b where b.profile_id = target_profile;
  end if;
  get diagnostics touched = row_count;
  if touched = 0 then
    return;
  end if;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, target_profile, 'ARCADE_ACCESS_CHANGED', clean_reason,
          jsonb_build_object('access', 'publisher_block', 'allowed', not set_arcade_publisher_block.blocked));
end;
$$;

/**
 * Accepts the current Arcade developer terms again (a new version since the
 * account enabled its games), recording the version and the sha256 of the
 * text shown, insert-only as enabling records it. The caller on a session
 * that passed its second factor, without a site ban; `terms_required` for a
 * version that is not the current one or a sha256 that is not 64 hex
 * characters. Ten a day. Answers {current, accepted}, as Eligibility.terms.
 */
CREATE OR REPLACE FUNCTION public.accept_arcade_terms(terms_version text, terms_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  current_version text := (select s.terms_version from private.arcade_settings s where s.id);
begin
  if caller is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if private.arcade_profile_banned(caller) then
    raise exception 'banned' using errcode = '42501';
  end if;
  if not private.current_mfa_verified() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if accept_arcade_terms.terms_version is distinct from current_version
     or coalesce(accept_arcade_terms.terms_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'terms_required' using errcode = '42501';
  end if;
  perform private.claim_rate_limit('arcade_terms', 10, interval '1 day');
  insert into private.arcade_developer_terms (profile_id, version, sha256)
  values (caller, accept_arcade_terms.terms_version, accept_arcade_terms.terms_sha256)
  on conflict (profile_id, version, sha256) do nothing;
  return jsonb_build_object(
    'current', current_version,
    'accepted', (
      select t.version from private.arcade_developer_terms t
       where t.profile_id = caller
       order by t.accepted_at desc, t.version desc
       limit 1
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Eligibility and enabling.
-- ---------------------------------------------------------------------------

-- What arcade_eligibility answers, for any account. Since 0130 `eligible`
-- also needs the account invited (`allowlisted`) or open publishing on, and,
-- when it is not invited, fewer games than the limit (`arcade_apps`: the
-- games that are not removed, and the limit, null for an invited account),
-- and no publisher block.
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
        where t.profile_id = caller order by t.accepted_at desc, t.version desc limit 1) as accepted_terms,
      private.arcade_profile_banned(caller) as banned,
      coalesce((select s.open_publishing from private.arcade_settings s where s.id), false) as open_publishing,
      exists (select 1 from private.arcade_publisher_blocks b where b.profile_id = caller) as blocked,
      (select count(*) from public.arcade_apps a
        where a.profile_id = caller and a.status <> 'removed')::integer as apps_used,
      (select s.open_publisher_app_limit from private.arcade_settings s where s.id)::integer as app_limit
    from public.profiles pr
    join uloggd_auth."user" u on u.id = pr.id
    where pr.id = caller
  )
  select jsonb_build_object(
    'eligible', (f.allowlisted or f.open_publishing)
      and (f.allowlisted or f.apps_used < f.app_limit)
      and f.two_factor and f.mfa_session and f.email_verified
      and f.account_age_days >= 30 and f.adult and not f.banned and not f.blocked,
    'allowlisted', f.allowlisted, 'two_factor', f.two_factor, 'mfa_session', f.mfa_session,
    'email_verified', f.email_verified, 'account_age_days', f.account_age_days,
    'adult', f.adult,
    'terms', jsonb_build_object('current', f.current_terms, 'accepted', f.accepted_terms),
    'banned', f.banned,
    'open_publishing', f.open_publishing,
    'blocked', f.blocked,
    'arcade_apps', jsonb_build_object(
      'used', f.apps_used,
      'limit', case when f.allowlisted then null else f.app_limit end
    )
  )
  from facts f
$$;

/**
 * Makes a developer app an Arcade app with a slug, for an eligible account
 * (arcade.md 2.2), recording its acceptance of the current developer terms.
 * Since 0130: `publisher_blocked` after a site ban; `not_allowlisted` only
 * while open publishing is off; and an account that is not invited holds at
 * most `open_publisher_app_limit` games that are not removed
 * (`arcade_app_limit`), read under the lock on the caller's profile so two
 * requests at once cannot both take the last place.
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
  elsif (facts ->> 'blocked')::boolean then
    raise exception 'publisher_blocked' using errcode = '42501';
  elsif not (facts ->> 'allowlisted')::boolean and not (facts ->> 'open_publishing')::boolean then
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
  if not (facts ->> 'allowlisted')::boolean
     and (facts #>> '{arcade_apps,used}')::integer >= (facts #>> '{arcade_apps,limit}')::integer then
    raise exception 'arcade_app_limit' using errcode = '55006';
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

-- ---------------------------------------------------------------------------
-- 6. The owner's writes behind the gate, and internationalized hosts.
-- ---------------------------------------------------------------------------

-- While `allow_idn` is off, a release names no internationalized host:
-- `url_denied` with DETAIL `idn` and the input in HINT. Saving, submitting
-- and making live a release ask; a release saved while it was on is
-- submitted or made live only while it still is.
CREATE OR REPLACE FUNCTION private.arcade_idn_gate(entry_origin text, data_events_url text, third_parties jsonb)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  field text := private.arcade_release_idn_field(entry_origin, data_events_url, third_parties);
begin
  if field is not null
     and not coalesce((select s.allow_idn from private.arcade_settings s where s.id), false) then
    raise exception 'url_denied' using errcode = '22023', detail = 'idn', hint = field;
  end if;
end;
$$;

/**
 * Creates or updates the app's single draft listing (ListingDraftInput).
 * Since 0130 behind the publisher gate.
 */
CREATE OR REPLACE FUNCTION public.save_arcade_listing(target_app uuid, fields jsonb)
RETURNS public.arcade_listings LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  input public.arcade_listings;
  draft_id uuid;
  saved public.arcade_listings;
begin
  perform private.arcade_publisher_gate(the_app.profile_id, false);
  input := private.arcade_listing_input(fields);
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
 * caller's own; 30 images per app per day. Since 0130 behind the publisher
 * gate.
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
  perform private.arcade_publisher_gate(caller, false);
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
 * approval. Since 0130 behind the publisher gate, with the current terms.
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
  perform private.arcade_publisher_gate(caller, true);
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

/**
 * Creates a draft release (null target_release) or edits one still in draft.
 * Since 0130 behind the publisher gate, and an internationalized host only
 * while allow_idn is on.
 */
CREATE OR REPLACE FUNCTION public.save_arcade_release(target_app uuid, target_release uuid, fields jsonb)
RETURNS public.arcade_releases LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  input public.arcade_releases;
  saved public.arcade_releases;
begin
  perform private.arcade_publisher_gate(the_app.profile_id, false);
  input := private.arcade_release_input(fields);
  perform private.arcade_idn_gate(input.entry_origin, input.data_events_url, input.third_parties);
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
 * ones it detects; 20 checks per app per day. Since 0130 behind the
 * publisher gate.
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
  perform private.arcade_publisher_gate(caller, false);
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

/**
 * Sends a draft release for review, on a fresh passing `submit` check of it,
 * with its origin held by this app. Five per app per day. Since 0130 behind
 * the publisher gate, with the current terms, and an internationalized host
 * only while allow_idn is on.
 */
CREATE OR REPLACE FUNCTION public.submit_arcade_release(target_app uuid, target_release uuid, passing_check uuid)
RETURNS public.arcade_releases LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
begin
  perform private.arcade_publisher_gate(caller, true);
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
  perform private.arcade_idn_gate(the_release.entry_origin, the_release.data_events_url, the_release.third_parties);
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
 * Makes an approved release the live one, the first time or as a rollback to
 * the immediately previous live release (3.4): a fresh passing `make_live`
 * check, an approval at most 90 days old, and the same provider as at
 * approval. Since 0130 behind the publisher gate, with the current terms,
 * and an internationalized host only while allow_idn is on.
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
  perform private.arcade_publisher_gate(caller, true);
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
  perform private.arcade_idn_gate(the_release.entry_origin, the_release.data_events_url, the_release.third_parties);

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
 * Sets the app's development URL for 24 hours, borrowing what the game may
 * ask for from `target_release` (a draft, submitted, in review or approved
 * release of the app). The owner on an MFA session, not banned, the app
 * playable for tests; the URL is a loopback origin on any port or an https
 * public host (the route resolves it first and refuses a private address),
 * with a release's path rules, at most 512 characters, its host not on the
 * denylist (the seeded tunnels excepted), and its origin not held by
 * another account's game. 20 saves per app a day; saving again, with the
 * same URL or another, renews it and counts. It never claims the origin.
 * Answers DevOverride. Since 0130 behind the publisher gate, and never on an
 * internationalized host (`url_denied`, DETAIL `idn`), whatever allow_idn
 * says: it is a tunnel or a host only its owner opens, and no review ever
 * looks at it.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_dev_override(target_app uuid, target_release uuid, wanted_url text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
  url_origin text := private.arcade_url_origin(wanted_url);
  url_path text;
  saved public.arcade_dev_overrides;
begin
  perform private.arcade_publisher_gate(caller, false);
  if not private.arcade_playable(the_app, 'test') then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id
     and r.status in ('draft', 'submitted', 'in_review', 'approved');
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if private.arcade_has_idn(private.arcade_origin_host(url_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'idn', hint = 'url';
  end if;
  url_path := substr(wanted_url, char_length(url_origin) + 1);
  if url_origin is null
     or char_length(wanted_url) > 512
     or not private.arcade_override_origin_valid(url_origin)
     or not private.arcade_path_valid(url_path) then
    raise exception 'url_invalid' using errcode = '22023', detail = 'url';
  end if;
  if private.arcade_override_host_denied(private.arcade_origin_host(url_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'url';
  end if;
  if exists (
    select 1 from private.arcade_origins x
     where x.origin = url_origin and x.profile_id is distinct from caller
  ) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  perform private.claim_rate_limit('arcade_override:' || the_app.id::text, 20, interval '1 day');

  insert into public.arcade_dev_overrides as o (
    app_id, profile_id, release_id, entry_url, origin, entry_path, set_at, expires_at
  )
  values (
    the_app.id, caller, the_release.id, wanted_url, url_origin, url_path, now(), now() + interval '24 hours'
  )
  on conflict (app_id) do update
    set profile_id = excluded.profile_id, release_id = excluded.release_id,
        entry_url = excluded.entry_url, origin = excluded.origin, entry_path = excluded.entry_path,
        set_at = excluded.set_at, expires_at = excluded.expires_at
  returning o.* into saved;
  return private.arcade_dev_override_json(saved, the_app);
end;
$$;

/**
 * Spends one of the caller's 60 host lookups an hour, which the development
 * URL route claims before it resolves the URL's host: a save refused later
 * spends none of set_arcade_dev_override's 20, so without this a session
 * could make the server resolve names without end. Keyed by the account,
 * whatever the app. Refused as the save would be first (`not_owner`,
 * `app_not_found`, `banned`, `mfa_required`, `publisher_blocked`), so no
 * lookup is made for a request that could never save; over the limit it
 * raises 53400 with the seconds to wait in HINT.
 */
CREATE OR REPLACE FUNCTION public.claim_arcade_override_lookup(target_app uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
begin
  perform private.arcade_publisher_gate(caller, false);
  perform private.claim_rate_limit('arcade_override_lookup', 60, interval '1 hour');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The access overview and the export.
-- ---------------------------------------------------------------------------

/**
 * The Acesso tab (ArcadeAccessOverview): publishers, reviewers, the host
 * denylist, the settings and whether the global kill is on, and since 0130
 * the accounts blocked from publishing. ADMIN only. A denylist entry and a
 * block are deleted when they are lifted, so every one listed is active.
 */
CREATE OR REPLACE FUNCTION public.arcade_access_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
begin
  perform private.arcade_require_admin(caller);
  return jsonb_build_object(
    'publishers', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id', x.profile_id, 'username', p.username,
          'note', x.note, 'added_at', x.added_at
        ) order by x.added_at desc, x.profile_id)
        from private.arcade_publishers x
        left join public.profiles p on p.id = x.profile_id
    ), '[]'::jsonb),
    'reviewers', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id', x.profile_id, 'username', p.username,
          'note', x.note, 'added_at', x.added_at
        ) order by x.added_at desc, x.profile_id)
        from private.arcade_reviewers x
        left join public.profiles p on p.id = x.profile_id
    ), '[]'::jsonb),
    'denylist', coalesce((
      select jsonb_agg(jsonb_build_object(
          'pattern', d.pattern, 'reason', d.reason, 'active', true, 'added_at', d.added_at
        ) order by d.pattern)
        from private.arcade_host_denylist d
    ), '[]'::jsonb),
    'publisher_blocks', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id', b.profile_id, 'username', p.username,
          'reason', b.reason, 'added_at', b.added_at
        ) order by b.added_at desc, b.profile_id)
        from private.arcade_publisher_blocks b
        left join public.profiles p on p.id = b.profile_id
    ), '[]'::jsonb),
    'settings', private.arcade_settings_json(),
    'global_kill', exists (
      select 1 from private.arcade_flags f where f.level = 'global' and f.cleared_at is null
    )
  );
end;
$$;

-- The account's data (art. 18 II and V): what 0129 exported, and since 0130
-- whether the account is blocked from publishing on Arcade, and since when
-- (`arcade_publisher_block`, null when it is not). The reason is staff's
-- note, as a review's staff note is, and stays out.
--
-- A session that still owes its second factor gets nothing at all
-- (`mfa_required`, 42501, as 0129 decided), whatever the route in front of
-- it checks. An account with no second factor has nothing but the password
-- to ask for.
CREATE OR REPLACE FUNCTION public.export_account_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is not null
     and not private.current_mfa_verified()
     and exists (
       select 1 from uloggd_auth."user" u
        where u.id = private.current_profile_id()
          and (u.two_factor_enabled or u.legacy_mfa_reenrollment)
     ) then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  return (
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
    'arcade_publisher_block', (
      select jsonb_build_object('since', b.added_at)
        from private.arcade_publisher_blocks b where b.profile_id = private.current_profile_id()
    ),
    -- Reached only by a session that passed the account's second factor,
    -- or by an account that has none (the refusal above).
    'arcade_dev_overrides', (
      select coalesce(jsonb_agg(to_jsonb(o) order by o.set_at), '[]'::jsonb)
        from public.arcade_dev_overrides o
       where o.profile_id = private.current_profile_id()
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
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 8. Privileges. Every new function is closed to all four roles; the
-- owner's terms and lookup claim and staff's block open to
-- uloggd_authenticated (each checks who calls). No role may call a helper.
-- The replaced functions keep the grants they had.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.arcade_punycode_decode(text),
  private.arcade_idn_unicode(text),
  private.arcade_has_idn(text),
  private.arcade_release_idn_field(text, text, jsonb),
  private.arcade_settings_restrictive(jsonb),
  private.arcade_publisher_gate(uuid, boolean),
  private.arcade_idn_gate(text, text, jsonb),
  public.set_arcade_publisher_block(uuid, boolean, text),
  public.accept_arcade_terms(text, text),
  public.claim_arcade_override_lookup(uuid)
FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

GRANT EXECUTE ON FUNCTION
  public.set_arcade_publisher_block(uuid, boolean, text),
  public.accept_arcade_terms(text, text),
  public.claim_arcade_override_lookup(uuid)
TO uloggd_authenticated;

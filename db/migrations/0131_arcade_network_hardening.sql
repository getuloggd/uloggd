-- Arcade, phase 2b: registrable domains, network facts, the network
-- denylist and the ban rule for whole domains.
--
-- The design is docs/architecture/arcade.md (8.1 ban evasion, 9.x); the
-- shapes are src/features/arcade/contracts.ts (UrlCheck.network,
-- ArcadeReviewNetwork, ArcadeReviewPublisher, ArcadeQueueItem,
-- ArcadeAccessOverview.network_denylist, ARCADE_REREVIEW_SOURCES). This file
-- adds, in order:
--
--  1. Pure helpers: a registrable domain's grammar, whether a host is a
--     domain or under it, and the readers that turn what the checker sends
--     about a host's registration (RDAP) and networks (ASN) into the few
--     facts uloggd keeps: never the registrant or any contact.
--  2. A check records its host's registrable domain (`registrable_domain`,
--     which its owner reads) and the facts it saw (`network_facts`, staff's
--     only). The facts are also cached per registrable domain
--     (private.arcade_domain_facts) and per address
--     (private.arcade_address_facts) for the checker, which asks
--     private.arcade_cached_network_facts what it may skip; an origin's
--     registrable domain is kept in private.arcade_origin_domains. Then the
--     network denylist: an autonomous system or a registrar, to deny or to
--     flag.
--  3. complete_arcade_url_check stores what the checker sends, when it
--     sends it; a key it leaves out is unknown, never guessed. Facts are
--     kept only while `network_lookups` is on. UrlCheck's network says the
--     registrable domain.
--  4. The network denylist: any staff member adds an entry or makes a flag
--     a denial, an ADMIN on a passkey session lifts one or makes a denial a
--     flag.
--  5. The verdict: submitting, approving and making live a release refuse a
--     host whose network or registrar is denied (`url_denied`, DETAIL
--     `network`, HINT `entry_url`), and, for a developer who is not invited,
--     a registration younger than `min_domain_age_days` (`domain_too_new`),
--     both read from the check named for the step. A flag refuses nothing.
--  6. A developer's ban also denies the registrable domains of the hosts
--     they proved (`*.` and the domain), unless another account that is not
--     banned keeps a stake under one (an origin claimed by a game it has not
--     removed, or a release approved or live there): that domain is
--     withheld, its exact hosts are denied as before, the ban event names
--     it, and the other accounts' live games under it wait for a re-review
--     (source `domain_withheld`), as the weekly draw schedules one.
--  7. Staff readers: the review item's network and publisher cards, the
--     queue item's publisher and network flags (a network denylist match,
--     or a banned account that proved a host under the domain, so whatever
--     comes in under a withheld domain is marked where reviewers triage),
--     the access overview's network denylist. The prune drops cached facts
--     nobody refers to 180 days after they were looked up.
--
-- The export needs no change: it carries every column of a check but its
-- token and requester, so the account's checks bring their registrable
-- domain and their facts with them.
--
-- An origin's registrable domain is a table of its own rather than a column
-- of private.arcade_origins: this file already holds ACCESS EXCLUSIVE on the
-- checks, and the requests read the origins and the checks in both orders
-- (completing a check writes the check and then its origin; beginning one
-- reads the origin and then writes the check), so altering both in one
-- file could deadlock with either. The new table touches no busy table.
--
-- New refusal reason: domain_too_new (55006). `url_denied` gains DETAIL
-- `network`, its HINT naming the input (`entry_url`), as 0130's `idn` does.
--
-- The build running before this one keeps working:
--
--  - Its checker sends neither the registrable domain nor facts, so its
--    checks store nulls: the verdict knows nothing to refuse, and a ban
--    finds no domain and denies the exact hosts, as before.
--  - The network denylist starts empty, and 0130 left `network_lookups` off
--    and `min_domain_age_days` at 0, so nothing new is refused until staff
--    act.
--  - The replaced functions keep their signatures, parameter names and
--    result types. The readers and UrlCheck's network carry new keys,
--    which the previous build ignores or strips.
--  - The new columns are nullable without a default, and the new tables are
--    read only by the functions here.
--
-- Locks. Section 1 only creates functions. Section 2 then takes, in this
-- order and until the COMMIT, which follows within milliseconds (the rest
-- of the file only creates functions and grants):
--
--  - public.profiles in SHARE ROW EXCLUSIVE, as 0128 to 0130 do: an account
--    deletion holds it and then reaches the checks through their apps, and
--    the network denylist's added_by references it;
--  - ACCESS EXCLUSIVE on public.arcade_url_checks: two nullable columns, so
--    nothing is rewritten, and their checks are added NOT VALID, so nothing
--    is scanned (every row written before this file has nulls there);
--  - the four new tables, of which only the network denylist references
--    another table (profiles, already held).
--
-- No request holds the checks and then writes profiles, so each request
-- either finishes first or waits for the commit holding nothing this file
-- needs.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns, tables and indexes are IF NOT EXISTS, the
-- constraints added NOT VALID are added only when missing, functions are
-- replaced, grants are restated.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Pure helpers.
-- ---------------------------------------------------------------------------

-- A registrable domain as the checker names it (the Public Suffix List's
-- answer for a host): lowercase LDH labels, at least two, at most 253
-- characters, A-labels as they are.
CREATE OR REPLACE FUNCTION private.arcade_domain_valid(domain text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    domain ~ '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'
    and char_length(domain) <= 253,
    false
  )
$$;

-- Whether a host is the domain or a name under it.
CREATE OR REPLACE FUNCTION private.arcade_host_under(host text, domain text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    host = domain or right(host, char_length(domain) + 1) = '.' || domain,
    false
  )
$$;

-- A moment the checker sends as an ISO 8601 string, or null: anything else,
-- or a moment before 1980 or after 2200, which no registration has.
CREATE OR REPLACE FUNCTION private.arcade_json_time(value jsonb)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  moment timestamptz;
begin
  if jsonb_typeof(value) is distinct from 'string'
     or (value #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:[T ][0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]{1,9})?)?)?(?:[Zz]|[+-][0-9]{2}(?::?[0-9]{2})?)?$' then
    return null;
  end if;
  begin
    moment := (value #>> '{}')::timestamptz;
  exception when others then
    return null;
  end;
  if moment < '1980-01-01T00:00:00Z'::timestamptz or moment > '2200-01-01T00:00:00Z'::timestamptz then
    return null;
  end if;
  return moment;
end;
$$;

-- An address or a network prefix the checker sends, or null.
CREATE OR REPLACE FUNCTION private.arcade_json_inet(value jsonb)
RETURNS inet LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
begin
  if jsonb_typeof(value) is distinct from 'string' or char_length(value #>> '{}') > 64 then
    return null;
  end if;
  return pg_catalog.host((value #>> '{}')::inet)::inet;
exception when others then
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION private.arcade_json_cidr(value jsonb)
RETURNS cidr LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
begin
  if jsonb_typeof(value) is distinct from 'string' or char_length(value #>> '{}') > 64 then
    return null;
  end if;
  return (value #>> '{}')::cidr;
exception when others then
  return null;
end;
$$;

-- An autonomous system number as a JSON number, 1 to 2^32 - 1, or null.
CREATE OR REPLACE FUNCTION private.arcade_json_asn(value jsonb)
RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case
    when jsonb_typeof(value) = 'number' and (value #>> '{}') ~ '^[1-9][0-9]{0,9}$'
      then case when (value #>> '{}')::bigint <= 4294967295 then (value #>> '{}')::bigint end
  end
$$;

-- A fact as text a person reads in the console: trimmed, plain, at most
-- `cap` characters; null otherwise.
CREATE OR REPLACE FUNCTION private.arcade_fact_text(value jsonb, cap integer)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case
    when jsonb_typeof(value) = 'string'
     and btrim(value #>> '{}') <> ''
     and private.arcade_plain_text(btrim(value #>> '{}'), false)
      then left(btrim(value #>> '{}'), cap)
  end
$$;

-- What the checker found of a registration (RDAP), as uloggd keeps it: the
-- registrar and its IANA id, the dates, the status codes and the name
-- servers, where it came from, an error code when the lookup failed, and
-- when it was looked up (now when it does not say, never later than now).
-- Every other key is dropped, so the registrant and any contact never reach
-- the database. Null when the facts name another domain than the check's.
CREATE OR REPLACE FUNCTION private.arcade_domain_facts_input(value jsonb, domain text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when domain is null or jsonb_typeof(value) is distinct from 'object' then null
    when value ? 'registrable_domain' and (value ->> 'registrable_domain') is distinct from domain then null
    else jsonb_build_object(
      'registrable_domain', domain,
      'registrar', private.arcade_fact_text(value -> 'registrar', 200),
      'registrar_iana_id', nullif(private.arcade_json_int(value -> 'registrar_iana_id'), 0),
      'registered_at', private.arcade_json_time(value -> 'registered_at'),
      'expires_at', private.arcade_json_time(value -> 'expires_at'),
      'changed_at', private.arcade_json_time(value -> 'changed_at'),
      'statuses', coalesce((
        select jsonb_agg(lower(btrim(s.item)) order by s.at)
          from unnest(private.arcade_json_texts(value -> 'statuses', 20, 100)) with ordinality as s(item, at)
         where btrim(s.item) <> '' and private.arcade_plain_text(s.item, false)
      ), '[]'::jsonb),
      'nameservers', coalesce((
        select jsonb_agg(n.host order by n.at)
          from (
            select rtrim(lower(btrim(t.item)), '.') as host, t.at
              from unnest(private.arcade_json_texts(value -> 'nameservers', 20, 254)) with ordinality as t(item, at)
          ) as n
         where private.arcade_domain_valid(n.host)
      ), '[]'::jsonb),
      'source', private.arcade_fact_text(value -> 'source', 200),
      'error', private.arcade_fact_text(value -> 'error', 100),
      'fetched_at', least(now(), coalesce(private.arcade_json_time(value -> 'fetched_at'), now()))
    )
  end
$$;

-- What the checker found of the addresses (ASN): for at most eight of the
-- addresses the check resolved, each once, the autonomous system and its
-- holder, the announced prefix (when it holds the address), where it came
-- from, an error code, and when it was looked up. Facts about an address
-- the check did not resolve are dropped.
CREATE OR REPLACE FUNCTION private.arcade_address_facts_input(value jsonb, resolved inet[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(jsonb_agg(x.fact order by x.at), '[]'::jsonb)
    from (
      select distinct on (a.address) a.at, jsonb_build_object(
          'address', pg_catalog.host(a.address),
          'asn', private.arcade_json_asn(a.item -> 'asn'),
          'holder', private.arcade_fact_text(a.item -> 'holder', 200),
          'prefix', case
            when a.prefix is not null and family(a.prefix) = family(a.address) and a.address <<= a.prefix
              then a.prefix::text
          end,
          'source', private.arcade_fact_text(a.item -> 'source', 200),
          'error', private.arcade_fact_text(a.item -> 'error', 100),
          'fetched_at', least(now(), coalesce(private.arcade_json_time(a.item -> 'fetched_at'), now()))
        ) as fact
        from (
          select t.at, t.item,
                 private.arcade_json_inet(t.item -> 'address') as address,
                 private.arcade_json_cidr(t.item -> 'prefix') as prefix
            from jsonb_array_elements(case when jsonb_typeof(value) = 'array' then value else '[]'::jsonb end)
                 with ordinality as t(item, at)
           where t.at <= 8 and jsonb_typeof(t.item) = 'object'
        ) as a
       where a.address is not null and a.address = any(coalesce(resolved, '{}'::inet[]))
       order by a.address, a.at
    ) as x
$$;

-- A network denylist value as it is kept: an autonomous system number in
-- decimal (1 to 2^32 - 1, without "AS"), or a registrar's name as the
-- checker reads it, trimmed, plain, 1 to 200 characters. Null when it is
-- neither.
CREATE OR REPLACE FUNCTION private.arcade_network_value(entry_kind text, entry_value text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case entry_kind
    when 'asn' then case
      when btrim(coalesce(entry_value, '')) ~ '^[1-9][0-9]{0,9}$'
        then case when btrim(entry_value)::bigint <= 4294967295 then btrim(entry_value) end
    end
    when 'registrar' then case
      when char_length(btrim(coalesce(entry_value, ''))) between 1 and 200
       and private.arcade_plain_text(btrim(entry_value), false)
        then btrim(entry_value)
    end
  end
$$;

-- ---------------------------------------------------------------------------
-- 2. The columns and the tables (the locks of the header).
-- ---------------------------------------------------------------------------

LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

-- What a check found of its host's network: the registrable domain under
-- the Public Suffix List (its owner reads it), and the registration and
-- address facts it saw, kept with the check so a later lookup never
-- rewrites what a decision read (staff's only, through the definers).
ALTER TABLE public.arcade_url_checks
  ADD COLUMN IF NOT EXISTS registrable_domain text,
  ADD COLUMN IF NOT EXISTS network_facts jsonb;
DO $network_checks$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'arcade_url_checks_registrable_domain' AND conrelid = 'public.arcade_url_checks'::regclass
  ) THEN
    ALTER TABLE public.arcade_url_checks ADD CONSTRAINT arcade_url_checks_registrable_domain
      CHECK (registrable_domain IS NULL OR private.arcade_domain_valid(registrable_domain)) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'arcade_url_checks_network_facts' AND conrelid = 'public.arcade_url_checks'::regclass
  ) THEN
    ALTER TABLE public.arcade_url_checks ADD CONSTRAINT arcade_url_checks_network_facts
      CHECK (
        network_facts IS NULL
        OR (jsonb_typeof(network_facts) = 'object' AND octet_length(network_facts::text) <= 16384)
      ) NOT VALID;
  END IF;
END
$network_checks$;
-- The owner reads the registrable domain as UrlCheck does; the facts stay
-- staff's (no grant).
GRANT SELECT (registrable_domain) ON public.arcade_url_checks TO uloggd_authenticated;

-- An origin's registrable domain, as the newest check that found one said,
-- for every origin an app claimed. Read by the ban rule and the network
-- card; never pruned, as the origin claims are not.
CREATE TABLE IF NOT EXISTS private.arcade_origin_domains (
  origin text PRIMARY KEY,
  registrable_domain text NOT NULL
    CONSTRAINT arcade_origin_domains_domain CHECK (private.arcade_domain_valid(registrable_domain)),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arcade_origin_domains_domain_idx
  ON private.arcade_origin_domains (registrable_domain);

-- The checker's cache of registrations (RDAP), one row per registrable
-- domain. Never the registrant or a contact: only these columns exist.
CREATE TABLE IF NOT EXISTS private.arcade_domain_facts (
  registrable_domain text PRIMARY KEY
    CONSTRAINT arcade_domain_facts_domain CHECK (private.arcade_domain_valid(registrable_domain)),
  registrar text CONSTRAINT arcade_domain_facts_registrar CHECK (registrar IS NULL OR char_length(registrar) <= 200),
  registrar_iana_id integer CONSTRAINT arcade_domain_facts_iana CHECK (registrar_iana_id IS NULL OR registrar_iana_id > 0),
  registered_at timestamptz,
  expires_at timestamptz,
  changed_at timestamptz,
  statuses text[] NOT NULL DEFAULT '{}'
    CONSTRAINT arcade_domain_facts_statuses CHECK (cardinality(statuses) <= 20),
  nameservers text[] NOT NULL DEFAULT '{}'
    CONSTRAINT arcade_domain_facts_nameservers CHECK (cardinality(nameservers) <= 20),
  source text CONSTRAINT arcade_domain_facts_source CHECK (source IS NULL OR char_length(source) <= 200),
  error text CONSTRAINT arcade_domain_facts_error CHECK (error IS NULL OR char_length(error) <= 100),
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arcade_domain_facts_fetched_idx ON private.arcade_domain_facts (fetched_at);

-- The checker's cache of addresses (ASN), one row per address.
CREATE TABLE IF NOT EXISTS private.arcade_address_facts (
  address inet PRIMARY KEY,
  asn bigint CONSTRAINT arcade_address_facts_asn CHECK (asn IS NULL OR asn BETWEEN 1 AND 4294967295),
  holder text CONSTRAINT arcade_address_facts_holder CHECK (holder IS NULL OR char_length(holder) <= 200),
  prefix cidr,
  source text CONSTRAINT arcade_address_facts_source CHECK (source IS NULL OR char_length(source) <= 200),
  error text CONSTRAINT arcade_address_facts_error CHECK (error IS NULL OR char_length(error) <= 100),
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arcade_address_facts_fetched_idx ON private.arcade_address_facts (fetched_at);

-- Networks staff refuse (`deny`: submitting, approving and making live a
-- release on them) or want a person to weigh (`flag`: the review item and
-- the queue say so): an autonomous system by its number, or a registrar by
-- its name, matched without regard to case. A lifted entry is deleted.
CREATE TABLE IF NOT EXISTS private.arcade_network_denylist (
  kind text NOT NULL CONSTRAINT arcade_network_denylist_kind CHECK (kind IN ('asn', 'registrar')),
  value text NOT NULL,
  action text NOT NULL CONSTRAINT arcade_network_denylist_action CHECK (action IN ('deny', 'flag')),
  reason text CONSTRAINT arcade_network_denylist_reason CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 1000),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, value),
  CONSTRAINT arcade_network_denylist_value CHECK (value = private.arcade_network_value(kind, value))
);
CREATE UNIQUE INDEX IF NOT EXISTS arcade_network_denylist_folded_idx
  ON private.arcade_network_denylist (kind, lower(value));

ALTER TABLE private.arcade_origin_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_domain_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_address_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arcade_network_denylist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arcade_origin_domains, private.arcade_domain_facts,
  private.arcade_address_facts, private.arcade_network_denylist
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. Reading the facts.
-- ---------------------------------------------------------------------------

-- A cached registration and a cached address as the checker reads them and
-- sends them back: the same keys a check keeps in network_facts.
CREATE OR REPLACE FUNCTION private.arcade_domain_facts_json(f private.arcade_domain_facts)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when f.registrable_domain is null then null else jsonb_build_object(
    'registrable_domain', f.registrable_domain,
    'registrar', f.registrar, 'registrar_iana_id', f.registrar_iana_id,
    'registered_at', f.registered_at, 'expires_at', f.expires_at, 'changed_at', f.changed_at,
    'statuses', to_jsonb(f.statuses), 'nameservers', to_jsonb(f.nameservers),
    'source', f.source, 'error', f.error, 'fetched_at', f.fetched_at
  ) end
$$;

CREATE OR REPLACE FUNCTION private.arcade_address_facts_json(f private.arcade_address_facts)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when f.address is null then null else jsonb_build_object(
    'address', pg_catalog.host(f.address), 'asn', f.asn, 'holder', f.holder,
    'prefix', f.prefix::text, 'source', f.source, 'error', f.error, 'fetched_at', f.fetched_at
  ) end
$$;

-- Whether a cached fact is still good: a lookup that answered for 7 days, a
-- failed one for an hour, so a failure is tried again soon and a registrar
-- is not asked about one domain on every check.
CREATE OR REPLACE FUNCTION private.arcade_fact_fresh(fetched_at timestamptz, error text)
RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    fetched_at > now() - case when error is null then interval '7 days' else interval '1 hour' end,
    false
  )
$$;

/**
 * What the checker may skip looking up (uloggd_backend only): whether
 * lookups are on, the cached registration of `target_domain` and the cached
 * facts of up to 16 of `target_addresses` (in their order), fresh or not,
 * and which of them to look up again (`stale`: the domain, and the
 * addresses, when missing, older than 7 days, or a failure older than an
 * hour). Answers
 * {lookups, domain: DomainFacts | null, addresses: AddressFacts[],
 *  stale: {domain: boolean, addresses: string[]}}.
 */
CREATE OR REPLACE FUNCTION private.arcade_cached_network_facts(target_domain text, target_addresses inet[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  with asked as (
    select case when private.arcade_domain_valid(lower(target_domain)) then lower(target_domain) end as domain
  ), wanted as (
    select w.address, w.at
      from (
        select distinct on (pg_catalog.host(a.address)) pg_catalog.host(a.address)::inet as address, a.at
          from unnest(coalesce(target_addresses, '{}'::inet[])) with ordinality as a(address, at)
         where a.address is not null
         order by pg_catalog.host(a.address), a.at
      ) as w
     order by w.at
     limit 16
  )
  select jsonb_build_object(
    'lookups', coalesce((select s.network_lookups from private.arcade_settings s where s.id), false),
    'domain', (
      select private.arcade_domain_facts_json(f)
        from private.arcade_domain_facts f, asked q
       where f.registrable_domain = q.domain
    ),
    'addresses', coalesce((
      select jsonb_agg(private.arcade_address_facts_json(f) order by w.at)
        from wanted w
        join private.arcade_address_facts f on f.address = w.address
    ), '[]'::jsonb),
    'stale', jsonb_build_object(
      'domain', (select q.domain is not null from asked q) and not exists (
        select 1 from private.arcade_domain_facts f, asked q
         where f.registrable_domain = q.domain and private.arcade_fact_fresh(f.fetched_at, f.error)
      ),
      'addresses', coalesce((
        select jsonb_agg(pg_catalog.host(w.address) order by w.at)
          from wanted w
         where not exists (
           select 1 from private.arcade_address_facts f
            where f.address = w.address and private.arcade_fact_fresh(f.fetched_at, f.error)
         )
      ), '[]'::jsonb)
    )
  )
$$;

-- An origin's registrable domain: what its claim recorded, else the newest
-- check of a release on it that found one. Null when no check said, or when
-- what it said is not over the origin's host.
CREATE OR REPLACE FUNCTION private.arcade_origin_domain(target_origin text)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select found.domain
    from (
      select od.registrable_domain as domain, 1 as rank
        from private.arcade_origin_domains od
       where od.origin = target_origin
      union all
      (select c.registrable_domain, 2
         from public.arcade_releases r
         join public.arcade_url_checks c on c.release_id = r.id
        where r.entry_origin = target_origin and c.origin = target_origin
          and c.registrable_domain is not null and c.completed_at is not null
        order by c.completed_at desc
        limit 1)
    ) as found
   where private.arcade_host_under(private.arcade_origin_host(target_origin), found.domain)
   order by found.rank
   limit 1
$$;

-- The accounts that hold something under a registrable domain: an https
-- origin one of their apps claimed (an origin outlives its app), or a
-- release that was submitted, approved or live there, which needed one.
-- A draft that only names a host proves nothing and does not count. Who
-- ever proved a host there, as reviewers want to know it (the review card,
-- the queue's flag); whose stake a ban spares is arcade_domain_keepers.
CREATE OR REPLACE FUNCTION private.arcade_domain_holders(target_domain text)
RETURNS TABLE (profile_id uuid) LANGUAGE sql STABLE SET search_path = ''
AS $$
  select o.profile_id
    from private.arcade_origins o
   where o.profile_id is not null
     and o.origin like 'https://%'
     and private.arcade_host_under(private.arcade_origin_host(o.origin), target_domain)
  union
  select a.profile_id
    from public.arcade_releases r
    join public.arcade_apps a on a.id = r.app_id
   where a.profile_id is not null
     and r.entry_origin like 'https://%'
     and (r.status in ('submitted', 'in_review', 'approved', 'revoked') or r.went_live_at is not null)
     and private.arcade_host_under(private.arcade_origin_host(r.entry_origin), target_domain)
$$;

-- The accounts whose stake under a registrable domain keeps a ban of
-- somebody else from denying it whole, because the denial would take
-- something from them: an https origin claimed by a game of theirs that is
-- not removed (the denial would refuse its next release), or a release of
-- such a game that a reviewer approved, or that went live, there. What a
-- removed game left behind does not count, since it loses nothing: one
-- proof file and a removal would otherwise let a person who expected a ban
-- keep their whole domain open for good with a second account. A release
-- only submitted proves no more than its claim. A game kept as a draft
-- still keeps the domain, so the queue marks whatever comes in under a
-- domain a banned account proved a host of (arcade_queue_item).
CREATE OR REPLACE FUNCTION private.arcade_domain_keepers(target_domain text)
RETURNS TABLE (profile_id uuid) LANGUAGE sql STABLE SET search_path = ''
AS $$
  select o.profile_id
    from private.arcade_origins o
    join public.arcade_apps a on a.id = o.app_id
   where o.profile_id is not null
     and a.status <> 'removed'
     and o.origin like 'https://%'
     and private.arcade_host_under(private.arcade_origin_host(o.origin), target_domain)
  union
  select a.profile_id
    from public.arcade_releases r
    join public.arcade_apps a on a.id = r.app_id
   where a.profile_id is not null
     and a.status <> 'removed'
     and r.entry_origin like 'https://%'
     and (r.status = 'approved' or r.went_live_at is not null)
     and private.arcade_host_under(private.arcade_origin_host(r.entry_origin), target_domain)
$$;

-- The network denylist entries a check's facts match (ArcadeNetworkMatch),
-- denials and flags alike: an autonomous system one of its addresses is in,
-- or its registrar, whatever the case. Empty without facts.
CREATE OR REPLACE FUNCTION private.arcade_network_matches(facts jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', d.kind, 'value', d.value, 'action', d.action, 'reason', d.reason
    ) order by d.kind, d.value), '[]'::jsonb)
    from private.arcade_network_denylist d
   where jsonb_typeof(facts) = 'object'
     and (
       (d.kind = 'asn' and exists (
         select 1
           from jsonb_array_elements(case when jsonb_typeof(facts -> 'addresses') = 'array'
                                     then facts -> 'addresses' else '[]'::jsonb end) as a(item)
          where a.item ->> 'asn' = d.value
       ))
       or (d.kind = 'registrar' and lower(d.value) = lower(facts #>> '{domain,registrar}'))
     )
$$;

/**
 * What the network facts of `c` say about the step it was named for: null,
 * `network` (a network denylist entry denies its network or registrar), or
 * `domain_too_new` (its registration is known and younger than
 * `min_domain_age_days`, for a developer who is not `invited`). A fact the
 * check does not have says nothing, and a flag refuses nothing.
 */
CREATE OR REPLACE FUNCTION private.arcade_network_verdict(c public.arcade_url_checks, invited boolean)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when exists (
      select 1 from jsonb_array_elements(private.arcade_network_matches(c.network_facts)) as m(item)
       where m.item ->> 'action' = 'deny'
    ) then 'network'
    when not coalesce(invited, false)
     and s.min_domain_age_days > 0
     and private.arcade_json_time(c.network_facts #> '{domain,registered_at}')
           > now() - make_interval(days => s.min_domain_age_days)
      then 'domain_too_new'
  end
  from private.arcade_settings s where s.id
$$;

-- The verdict as a refusal, for submitting, approving and making live: the
-- check named for the step, and the developer whose invitation exempts
-- them from the domain age.
CREATE OR REPLACE FUNCTION private.arcade_network_gate(c public.arcade_url_checks, developer uuid)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  verdict text := private.arcade_network_verdict(
    c, exists (select 1 from private.arcade_publishers p where p.profile_id = developer)
  );
begin
  if verdict = 'network' then
    raise exception 'url_denied' using errcode = '22023', detail = 'network', hint = 'entry_url';
  elsif verdict = 'domain_too_new' then
    raise exception 'domain_too_new' using errcode = '55006';
  end if;
end;
$$;

-- The review item's network card (ArcadeReviewNetwork) for a release, from
-- the newest check `c` when it fetched the release's own origin: its
-- registrable domain (else the origin's), the host decoded when it has an
-- `xn--` label, the registration and the autonomous systems it saw, the
-- denylist entries they match, and how many other accounts hold something
-- under the domain, and how many of those are banned.
CREATE OR REPLACE FUNCTION private.arcade_network_card(app public.arcade_apps, r public.arcade_releases, c public.arcade_url_checks)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with seen as (
    select case when c.origin = r.entry_origin then c.network_facts end as facts,
           case when c.origin = r.entry_origin then c.registrable_domain end as domain
  ), base as (
    select private.arcade_origin_host(r.entry_origin) as host,
           coalesce(s.domain, private.arcade_origin_domain(r.entry_origin)) as domain,
           s.facts,
           case when jsonb_typeof(s.facts -> 'domain') = 'object' then s.facts -> 'domain' end as registration,
           case when jsonb_typeof(s.facts -> 'addresses') = 'array' then s.facts -> 'addresses' else '[]'::jsonb end as addresses
      from seen s
  ), holders as (
    select h.profile_id, private.arcade_profile_banned(h.profile_id) as banned
      from base b
      cross join lateral private.arcade_domain_holders(b.domain) as h
     where b.domain is not null and h.profile_id is distinct from app.profile_id
  )
  select jsonb_build_object(
    'registrable_domain', b.domain,
    'host_unicode', case when private.arcade_has_idn(b.host) then private.arcade_idn_unicode(b.host) end,
    'registrar', b.registration ->> 'registrar',
    'registered_at', b.registration -> 'registered_at',
    'domain_age_days', case when private.arcade_json_time(b.registration -> 'registered_at') is not null
      then greatest(0, floor(extract(epoch from now() - private.arcade_json_time(b.registration -> 'registered_at')) / 86400))::integer
    end,
    'asns', coalesce((
      select jsonb_agg(jsonb_build_object('asn', x.asn, 'holder', x.holder) order by x.asn)
        from (
          select (a.item ->> 'asn')::bigint as asn, min(a.item ->> 'holder') as holder
            from jsonb_array_elements(b.addresses) as a(item)
           where jsonb_typeof(a.item -> 'asn') = 'number'
           group by 1
        ) as x
    ), '[]'::jsonb),
    'flags', private.arcade_network_matches(b.facts),
    'same_domain_accounts', (select count(*) from holders)::integer,
    'same_domain_banned', (select count(*) from holders h where h.banned)::integer
  )
  from base b
$$;

-- ---------------------------------------------------------------------------
-- 4. Completing a check, and UrlCheck.
-- ---------------------------------------------------------------------------

/**
 * 0128's complete_arcade_url_check, which since 0131 also records what the
 * checker found of the host's network: `result.network.registrable_domain`,
 * kept when it is the check's host or a domain over it, and, while
 * `network_lookups` is on, `result.network.facts` ({domain, addresses},
 * read by private.arcade_domain_facts_input and
 * private.arcade_address_facts_input), kept with the check and in the
 * checker's cache unless the cache holds a newer answer (a failed lookup
 * never replaces one that answered). A claimed origin keeps its registrable
 * domain. A key the checker leaves out is unknown: the build before this one
 * sends neither, and its checks complete as they did.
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
  relisted boolean := false;
  restored_told boolean := false;
  resolved inet[];
  checked_domain text;
  facts jsonb;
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

  -- The host's network (0131): its registrable domain, when it is the
  -- host's own or over it, and the facts only while lookups are on, about
  -- that domain and the addresses this check resolved.
  resolved := private.arcade_json_inets(result #> '{network,addresses}');
  checked_domain := lower(private.arcade_json_text(result #> '{network,registrable_domain}', 254));
  if not (private.arcade_domain_valid(checked_domain)
          and private.arcade_host_under(private.arcade_origin_host(the_check.origin), checked_domain)) then
    checked_domain := null;
  end if;
  if coalesce((select s.network_lookups from private.arcade_settings s where s.id), false)
     and jsonb_typeof(result #> '{network,facts}') = 'object' then
    facts := jsonb_build_object(
      'domain', private.arcade_domain_facts_input(result #> '{network,facts,domain}', checked_domain),
      'addresses', private.arcade_address_facts_input(result #> '{network,facts,addresses}', resolved)
    );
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
         addresses = resolved,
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
         ),
         registrable_domain = checked_domain,
         network_facts = facts
   where c.id = the_check.id
  returning c.* into the_check;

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

  -- A claimed origin keeps the registrable domain its newest check found,
  -- for the ban rule once the checks are pruned; the facts go to the
  -- checker's cache unless it holds a newer answer, and a failed lookup
  -- never replaces one that answered.
  if checked_domain is not null and exists (select 1 from private.arcade_origins o where o.origin = the_check.origin) then
    insert into private.arcade_origin_domains as od (origin, registrable_domain)
    values (the_check.origin, checked_domain)
    on conflict (origin) do update
      set registrable_domain = excluded.registrable_domain, updated_at = now()
      where od.registrable_domain is distinct from excluded.registrable_domain;
  end if;
  if jsonb_typeof(facts -> 'domain') = 'object' then
    insert into private.arcade_domain_facts as f (
      registrable_domain, registrar, registrar_iana_id, registered_at, expires_at, changed_at,
      statuses, nameservers, source, error, fetched_at
    )
    select checked_domain, d ->> 'registrar', (d ->> 'registrar_iana_id')::integer,
           (d ->> 'registered_at')::timestamptz, (d ->> 'expires_at')::timestamptz,
           (d ->> 'changed_at')::timestamptz,
           array(select jsonb_array_elements_text(d -> 'statuses')),
           array(select jsonb_array_elements_text(d -> 'nameservers')),
           d ->> 'source', d ->> 'error', (d ->> 'fetched_at')::timestamptz
      from (select facts -> 'domain' as d) as given
    on conflict (registrable_domain) do update
      set registrar = excluded.registrar, registrar_iana_id = excluded.registrar_iana_id,
          registered_at = excluded.registered_at, expires_at = excluded.expires_at,
          changed_at = excluded.changed_at, statuses = excluded.statuses,
          nameservers = excluded.nameservers, source = excluded.source,
          error = excluded.error, fetched_at = excluded.fetched_at
      where excluded.fetched_at > f.fetched_at and (excluded.error is null or f.error is not null);
  end if;
  if jsonb_typeof(facts -> 'addresses') = 'array' then
    insert into private.arcade_address_facts as f (address, asn, holder, prefix, source, error, fetched_at)
    select (x.item ->> 'address')::inet, (x.item ->> 'asn')::bigint, x.item ->> 'holder',
           (x.item ->> 'prefix')::cidr, x.item ->> 'source', x.item ->> 'error',
           (x.item ->> 'fetched_at')::timestamptz
      from jsonb_array_elements(facts -> 'addresses') as x(item)
    on conflict (address) do update
      set asn = excluded.asn, holder = excluded.holder, prefix = excluded.prefix,
          source = excluded.source, error = excluded.error, fetched_at = excluded.fetched_at
      where excluded.fetched_at > f.fetched_at and (excluded.error is null or f.error is not null);
  end if;

  -- What a check of the live release says about the app.
  if the_check.release_id is not distinct from the_app.live_release_id
     and the_app.status in ('draft', 'listed', 'hidden') then
    select r.* into live from public.arcade_releases r where r.id = the_check.release_id;
    if private.arcade_provider_changed(the_check, live.approved_fingerprint) then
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
        relisted := true;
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
      perform private.arcade_notify(the_app.id, 'arcade_app_hidden');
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
         -- The developer reads updated_at: a check moves it only with a
         -- status it changed, which the developer is told anyway. One rule
         -- for every kind, so its time never tells a check staff ran from a
         -- scheduled one; when a reviewer looked is not theirs to know.
         updated_at = case
           when a.status = the_app.status
                and a.hidden_reason is not distinct from the_app.hidden_reason
             then a.updated_at
           else now()
         end
   where a.id = the_app.id;
  if relisted then
    restored_told := private.arcade_notify_restored(the_app);
  end if;

  -- `hidden_reason` is the app's after the check, for the auto-hide email;
  -- `restored_notified` says whether the developer was told the game is back,
  -- so the email says it only when the notice did.
  return jsonb_build_object(
    'passed', the_check.passed, 'app_id', the_app.id, 'slug', the_app.slug,
    'status_before', status_before, 'status_after', the_app.status,
    'hidden_reason', the_app.hidden_reason,
    'restored_notified', restored_told,
    'origin_claimed', claimed
  );
end;
$$;

-- A check as UrlCheck. "Changed since approval" compares the entry's hash
-- with the one the approving check saw: a signal, since a site can serve the
-- checker the reviewed bytes (10.3). Since 0131 its network says the host's
-- registrable domain (null when the check did not find one); the facts the
-- checker looked up are staff's, in the review item's network card.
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
      'tls_issuer', c.tls_issuer, 'tls_spki_sha256', c.tls_spki_sha256, 'hsts', c.hsts,
      'registrable_domain', c.registrable_domain
    ),
    'signals', private.arcade_empty_signals() || coalesce(c.signals, '{}'::jsonb),
    'error', c.error
  ) end
$$;

-- ---------------------------------------------------------------------------
-- 5. The network denylist.
-- ---------------------------------------------------------------------------

/**
 * Adds an entry to the network denylist (`active` true): an autonomous
 * system (`asn`, its number in decimal) or a registrar (`registrar`, its
 * name, matched without regard to case), to `deny` or to `flag`, by any
 * staff member at once. Adding what is there already takes the new action
 * and, when one is given, the new reason; making a denial a flag weakens
 * it, as lifting an entry (`active` false) does, and both are an ADMIN's,
 * on a passkey session. One audit line when something changed.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_network_denylist(
  entry_kind text,
  entry_value text,
  entry_action text,
  active boolean,
  reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(false);
  clean_value text;
  clean_reason text := private.arcade_clean_note(set_arcade_network_denylist.reason, 'reason', 1000);
  existing private.arcade_network_denylist;
  touched integer;
begin
  if entry_kind is null or entry_kind not in ('asn', 'registrar') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'kind';
  end if;
  clean_value := private.arcade_network_value(entry_kind, entry_value);
  if clean_value is null then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'value';
  end if;
  if set_arcade_network_denylist.active is null then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'active';
  end if;
  if set_arcade_network_denylist.active
     and (entry_action is null or entry_action not in ('deny', 'flag')) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'action';
  end if;

  select d.* into existing from private.arcade_network_denylist d
   where d.kind = entry_kind and lower(d.value) = lower(clean_value)
   for update;

  if not set_arcade_network_denylist.active then
    perform private.arcade_require_admin(caller);
    perform private.arcade_require_passkey();
    delete from private.arcade_network_denylist d
     where d.kind = entry_kind and lower(d.value) = lower(clean_value);
  elsif existing.kind is null then
    insert into private.arcade_network_denylist (kind, value, action, reason, added_by)
    values (entry_kind, clean_value, entry_action, clean_reason, caller);
  else
    if existing.action = 'deny' and entry_action = 'flag' then
      perform private.arcade_require_admin(caller);
      perform private.arcade_require_passkey();
    end if;
    update private.arcade_network_denylist d
       set action = entry_action, reason = coalesce(clean_reason, d.reason)
     where d.kind = existing.kind and d.value = existing.value
       and (d.action is distinct from entry_action or d.reason is distinct from coalesce(clean_reason, d.reason));
  end if;
  get diagnostics touched = row_count;
  if touched = 0 then
    return;
  end if;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, null, 'ARCADE_ACCESS_CHANGED', clean_reason,
          jsonb_build_object('access', 'network_denylist', 'kind', entry_kind,
            'value', coalesce(existing.value, clean_value),
            'action', case when set_arcade_network_denylist.active then entry_action end,
            'allowed', not set_arcade_network_denylist.active));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The verdict on submitting, approving and making live.
-- ---------------------------------------------------------------------------

/**
 * Sends a draft release for review, on a fresh passing `submit` check of it,
 * with its origin held by this app. Five per app per day. Since 0130 behind
 * the publisher gate, with the current terms, and an internationalized host
 * only while allow_idn is on. Since 0131 not on a network or registrar staff
 * denied, nor, for a developer who is not invited, on a domain registered
 * more recently than `min_domain_age_days`, as the submit check found them.
 */
CREATE OR REPLACE FUNCTION public.submit_arcade_release(target_app uuid, target_release uuid, passing_check uuid)
RETURNS public.arcade_releases LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
  the_check public.arcade_url_checks;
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
  the_check := private.arcade_fresh_check(passing_check, the_release.id, 'submit');
  if not private.arcade_origin_held(the_release.entry_origin, the_app.id) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
  end if;
  perform private.arcade_idn_gate(the_release.entry_origin, the_release.data_events_url, the_release.third_parties);
  perform private.arcade_network_gate(the_check, the_app.profile_id);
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
 * and an internationalized host only while allow_idn is on. Since 0131 not
 * on a network or registrar staff denied, nor, for a developer who is not
 * invited, on a domain registered more recently than `min_domain_age_days`,
 * as the make-live check found them.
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
  perform private.arcade_network_gate(the_check, the_app.profile_id);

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
 * Decides a release under the caller's claim. `approved` needs a passkey
 * session, every checklist line, 180 seconds of the persona's play under
 * the claim, and `passing_check`: a passing `approval` check of this
 * release the caller began through begin_arcade_staff_check, completed in
 * the last ten minutes (`check_required`, `check_failed`, `check_stale`),
 * with the origin still the game's and its host not denied, and since 0131
 * its network and registrar not denied and, for a developer who is not
 * invited, its domain not registered more recently than
 * `min_domain_age_days`, as that check found them. Approval records that
 * check, the entry hash it saw and the network fingerprint (3.4).
 * `rejected` needs at least one canned reason, and no passkey.
 */
CREATE OR REPLACE FUNCTION public.decide_arcade_release(
  target_release uuid,
  decision text,
  reasons text[],
  note_to_developer text,
  staff_note text,
  checklist jsonb,
  passing_check uuid
)
RETURNS public.arcade_reviews LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(true);
  wanted text := decide_arcade_release.decision;
  app_id uuid;
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  claim public.arcade_reviews;
  the_check public.arcade_url_checks;
  clean_reasons text[];
  clean_checklist jsonb;
  developer_note text;
  internal_note text;
  decided public.arcade_reviews;
begin
  if wanted is null or wanted not in ('approved', 'rejected') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'decision';
  end if;
  select r.app_id into app_id from public.arcade_releases r where r.id = target_release;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  the_app := private.arcade_lock_app(app_id);
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  if wanted = 'approved' then
    perform private.arcade_require_passkey();
  end if;
  select r.* into the_release from public.arcade_releases r where r.id = target_release for update;
  if the_release.status not in ('submitted', 'in_review') then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  claim := private.arcade_held_claim('release', the_release.id, caller);

  clean_reasons := private.arcade_clean_reasons(decide_arcade_release.reasons, wanted = 'rejected');
  clean_checklist := private.arcade_clean_checklist(decide_arcade_release.checklist, wanted = 'approved');
  developer_note := private.arcade_clean_note(decide_arcade_release.note_to_developer, 'note_to_developer', 2000);
  internal_note := private.arcade_clean_note(decide_arcade_release.staff_note, 'staff_note', 2000);

  if wanted = 'approved' then
    if private.arcade_played_seconds(claim) < 180 then
      raise exception 'play_time_required' using errcode = '42501';
    end if;
    the_check := private.arcade_fresh_check(passing_check, the_release.id, 'approval');
    if the_check.requested_by is distinct from caller then
      raise exception 'check_required' using errcode = '55006';
    end if;
    if not private.arcade_origin_held(the_release.entry_origin, the_app.id) then
      raise exception 'origin_in_use' using errcode = '55006';
    end if;
    if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
      raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
    end if;
    perform private.arcade_network_gate(the_check, the_app.profile_id);
    update public.arcade_releases r
       set status = 'approved', decided_at = now(), approved_at = now(),
           approved_check_id = the_check.id,
           approved_entry_sha256 = the_check.entry_sha256,
           approved_fingerprint = private.arcade_fingerprint(the_check),
           review_claimed_by = null, review_claimed_until = null, updated_at = now()
     where r.id = the_release.id;
  else
    update public.arcade_releases r
       set status = 'rejected', decided_at = now(),
           review_claimed_by = null, review_claimed_until = null, updated_at = now()
     where r.id = the_release.id;
  end if;

  update public.arcade_reviews v
     set decision = wanted, reasons = case when wanted = 'rejected' then clean_reasons else '{}'::text[] end,
         note_to_developer = developer_note, staff_note = internal_note,
         checklist = clean_checklist, check_id = the_check.id, decided_at = now()
   where v.id = claim.id
  returning v.* into decided;

  insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
  values (
    the_app.id, wanted, caller, the_release.id,
    jsonb_build_object('review_id', decided.id, 'number', the_release.number)
      || case when wanted = 'approved' then jsonb_build_object('check_id', the_check.id)
         else jsonb_build_object('reasons', to_jsonb(decided.reasons)) end
  );
  perform private.arcade_audit(
    case when wanted = 'approved' then 'ARCADE_RELEASE_APPROVED' else 'ARCADE_RELEASE_REJECTED' end,
    the_app, array_to_string(decided.reasons, ', '),
    jsonb_build_object('release_id', the_release.id, 'number', the_release.number,
      'review_id', decided.id, 'reasons', to_jsonb(decided.reasons), 'check_id', the_check.id)
  );
  perform private.arcade_notify(the_app.id, 'arcade_release_decided');
  return decided;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. A developer's ban, and whole domains.
-- ---------------------------------------------------------------------------

/**
 * When an account is banned (a row of profile_moderation_state written or
 * moved on, permanent or until a time still to come), each of its games
 * that is not removed gets a `banned` line on its timeline, and the exact
 * hosts it proved control of go on the denylist: the https origins its apps
 * claimed through the proof file, and those of every release of theirs
 * that was submitted, approved or live (which needed that claim). Hosts a
 * draft only named are left alone, since anybody can type a host into a
 * draft. Playability already follows the ban when it is read; the denylist
 * outlives it, so a host stays refused after the ban ends until an admin
 * lifts it (8.1, ban evasion). Nothing happens for an account without
 * Arcade apps.
 *
 * Since 0131 the registrable domain of each of those hosts, as their checks
 * found it, goes on the denylist too (`*.` and the domain, so a new name
 * under it does not start over), unless another account that is not banned
 * keeps a stake under it (private.arcade_domain_keepers: an origin claimed
 * by a game it has not removed, or a release approved or live there). Such
 * a domain is withheld: the ban event names it (`domains_withheld`, beside
 * `domains_denied`), the other accounts' live games under it wait for a
 * re-review (`rereview_scheduled`, source `domain_withheld`, no actor),
 * covertly, as the weekly draw schedules one, so a second account of the
 * same person is looked at rather than trusted, and the queue marks every
 * release that comes in under it later (arcade_queue_item's network flag,
 * read while the ban lasts).
 */
CREATE OR REPLACE FUNCTION private.arcade_developer_banned()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  hosts text[];
  denied_domains text[] := '{}';
  withheld text[] := '{}';
  found_domain text;
begin
  if new.banned_until is not null and new.banned_until <= now() then
    return null;
  end if;
  if tg_op = 'UPDATE'
     and old.banned_at is not distinct from new.banned_at
     and old.banned_until is not distinct from new.banned_until then
    return null;
  end if;
  if not exists (select 1 from public.arcade_apps a where a.profile_id = new.profile_id) then
    return null;
  end if;

  select coalesce(array_agg(distinct found.host order by found.host), '{}'::text[]) into hosts
    from (
      select private.arcade_origin_host(o.origin) as host
        from private.arcade_origins o
       where o.origin like 'https://%'
         and (o.profile_id = new.profile_id
              or o.app_id in (select a.id from public.arcade_apps a where a.profile_id = new.profile_id))
      union
      select private.arcade_origin_host(r.entry_origin)
        from public.arcade_releases r
        join public.arcade_apps a on a.id = r.app_id
       where a.profile_id = new.profile_id
         and r.entry_origin like 'https://%'
         and (r.status in ('submitted', 'in_review', 'approved', 'revoked') or r.went_live_at is not null)
    ) found
   where found.host is not null;

  -- Each host's registrable domain: denied whole when nobody else who is
  -- not banned keeps a stake under it, withheld otherwise.
  for found_domain in
    select distinct d.domain
      from (
        select private.arcade_origin_domain('https://' || h.host) as domain from unnest(hosts) as h(host)
      ) as d
     where d.domain is not null
     order by d.domain
  loop
    if exists (
      select 1 from private.arcade_domain_keepers(found_domain) as x
       where x.profile_id <> new.profile_id
         and not private.arcade_profile_banned(x.profile_id)
    ) then
      withheld := withheld || found_domain;
    else
      denied_domains := denied_domains || found_domain;
    end if;
  end loop;

  insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
  select a.id, 'banned', new.moderated_by,
         jsonb_build_object('banned_until', new.banned_until, 'hosts', to_jsonb(hosts),
                            'domains_denied', to_jsonb(denied_domains),
                            'domains_withheld', to_jsonb(withheld))
    from public.arcade_apps a
   where a.profile_id = new.profile_id and a.status <> 'removed';

  insert into private.arcade_host_denylist (pattern, reason, added_by)
  select h.host, 'developer banned', new.moderated_by
    from unnest(hosts) as h(host)
  union
  select '*.' || d.domain, 'developer banned', new.moderated_by
    from unnest(denied_domains) as d(domain)
  on conflict (pattern) do nothing;

  if cardinality(withheld) > 0 then
    -- The other developers' profile rows first, shared, then their games:
    -- the order their own writes and staff's take them in.
    perform 1 from public.profiles p
     where p.id in (
       select a.profile_id
         from public.arcade_apps a
         join public.arcade_releases r on r.id = a.live_release_id
        where a.profile_id is distinct from new.profile_id
          and exists (
            select 1 from unnest(withheld) as w(domain)
             where private.arcade_host_under(private.arcade_origin_host(r.entry_origin), w.domain)
          )
     )
     order by p.id
     for key share;
    with due as (
      select a.id as app_id, r.id as release_id, w.domain
        from public.arcade_apps a
        join public.arcade_releases r on r.id = a.live_release_id
        cross join lateral (
          select x.domain from unnest(withheld) as x(domain)
           where private.arcade_host_under(private.arcade_origin_host(r.entry_origin), x.domain)
           order by char_length(x.domain) desc
           limit 1
        ) as w
       where a.profile_id is not null
         and a.profile_id <> new.profile_id
         and a.status in ('draft', 'listed', 'hidden')
         and a.rereview_requested_at is null
         and not private.arcade_profile_banned(a.profile_id)
    ), scheduled as (
      update public.arcade_apps a
         set rereview_requested_at = now()
        from due d
       where a.id = d.app_id and a.rereview_requested_at is null
      returning d.app_id, d.release_id, d.domain
    )
    insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
    select s.app_id, 'rereview_scheduled', null, s.release_id,
           jsonb_build_object('source', 'domain_withheld', 'domain', s.domain,
                              'banned_profile_id', new.profile_id)
      from scheduled s;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Staff readers.
-- ---------------------------------------------------------------------------

-- One queue row (ArcadeQueueItem): 0129's, with whether the developer is
-- invited (`publisher`, null when their account is gone) and whether the
-- host needs a look at its network card (`network`, null for a listing,
-- which has no host): a network denylist entry matches what the newest
-- check of the release found, or another account that is banned now proved
-- a host under its registrable domain (the card's `same_domain_banned`).
-- The second is what marks a release under a domain a ban withheld rather
-- than denied, which nothing else in the queue would show.
CREATE OR REPLACE FUNCTION private.arcade_queue_item(
  queue_item_kind text,
  queue_item uuid,
  queue_app uuid,
  queued_at timestamptz,
  holder uuid,
  held_until timestamptz,
  viewer uuid
)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'item_kind', queue_item_kind,
    'id', queue_item,
    'app_id', a.id,
    'slug', a.slug,
    'name', coalesce(shown.name, a.slug),
    'icon_url', private.arcade_media_key(shown.id, 'icon', 0),
    'number', case when queue_item_kind = 'listing' then shown.number else r.number end,
    'entry_url', r.entry_url,
    'submitted_at', queued_at,
    'claimed_until', held_until,
    'claimed_by_me', coalesce(holder = viewer, false),
    'last_check', (
      select jsonb_build_object('passed', c.passed, 'checked_at', c.completed_at)
        from public.arcade_url_checks c
       where c.release_id = r.id and c.completed_at is not null
       order by c.completed_at desc
       limit 1
    ),
    -- Why a re-review waits (sample, quarterly, staff, provider_change,
    -- domain_withheld), and whether the viewer approved the live release,
    -- which the different-reviewer rule reads.
    'rereview_source', case when queue_item_kind = 'rereview'
      then private.arcade_rereview_source(a) ->> 'source' end,
    'approved_by_me', case when queue_item_kind = 'rereview'
      then coalesce(private.arcade_release_approver(a.live_release_id) = viewer, false)
      else false end,
    'publisher', case when a.profile_id is not null then jsonb_build_object(
      'invited', exists (select 1 from private.arcade_publishers p where p.profile_id = a.profile_id)
    ) end,
    'network', case when r.id is not null then (
      select jsonb_build_object(
        'flagged', jsonb_array_length(private.arcade_network_matches(n.network_facts)) > 0
          or exists (
            select 1
              from private.arcade_domain_holders(
                coalesce(n.registrable_domain, private.arcade_origin_domain(r.entry_origin))
              ) as h
             where h.profile_id is distinct from a.profile_id
               and private.arcade_profile_banned(h.profile_id)
          )
      )
      from (select 1) as one
      left join lateral (
        select c.network_facts, c.registrable_domain
          from public.arcade_url_checks c
         where c.release_id = r.id and c.completed_at is not null and c.origin = r.entry_origin
         order by c.completed_at desc
         limit 1
      ) as n on true
    ) end
  )
  from public.arcade_apps a
  left join lateral (
    select l.* from public.arcade_listings l
     where case when queue_item_kind = 'listing' then l.id = queue_item else l.app_id = a.id end
     order by (l.id = a.approved_listing_id) desc nulls last, l.number desc
     limit 1
  ) shown on true
  left join public.arcade_releases r
    on r.id = case queue_item_kind
      when 'release' then queue_item
      when 'rereview' then a.live_release_id
    end
  where a.id = queue_app
$$;

/**
 * One review item in full (ArcadeReviewItem), or null when there is no
 * such release, listing or app: `release` by release id (any status, the
 * live one included), `listing` by listing id, `rereview` by app id (its live
 * release). The checks are the release's ten newest completed ones, newest
 * first; the detected origins come from the newest. A claim shows its
 * persona and played seconds; another reviewer's persona is never shown.
 * Staff only. Since 0129 a re-review also says why it waits and when the
 * live release was last reviewed (`rereview`), whether the viewer approved
 * that release (`approved_by_me`) and what the different-reviewer rule says
 * to them (`claim_rule`), and its claim whether the holder approved it
 * (`same_reviewer`); a release or listing item answers null, false, null.
 * Since 0131 the network card (`network`, ArcadeReviewNetwork, null without
 * a release) and the publisher card (`publisher`, ArcadeReviewPublisher,
 * null when the developer's account is gone).
 */
CREATE OR REPLACE FUNCTION public.arcade_review_item(item_kind text, target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  the_listing public.arcade_listings;
  previous public.arcade_listings;
  claim public.arcade_reviews;
  newest public.arcade_url_checks;
  approver uuid;
begin
  if item_kind is null or item_kind not in ('release', 'listing', 'rereview') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'item_kind';
  end if;
  if item_kind = 'release' then
    select r.* into the_release from public.arcade_releases r where r.id = target;
    if not found then
      return null;
    end if;
    select a.* into the_app from public.arcade_apps a where a.id = the_release.app_id;
    the_listing := private.arcade_display_listing(the_app.id);
    claim := private.arcade_active_claim('release', target);
  elsif item_kind = 'listing' then
    select l.* into the_listing from public.arcade_listings l where l.id = target;
    if not found then
      return null;
    end if;
    select a.* into the_app from public.arcade_apps a where a.id = the_listing.app_id;
    if the_app.approved_listing_id is distinct from the_listing.id then
      select l.* into previous from public.arcade_listings l where l.id = the_app.approved_listing_id;
    end if;
    claim := private.arcade_active_claim('listing', target);
  else
    select a.* into the_app from public.arcade_apps a where a.id = target;
    if not found then
      return null;
    end if;
    select r.* into the_release from public.arcade_releases r where r.id = the_app.live_release_id;
    the_listing := private.arcade_display_listing(the_app.id);
    claim := private.arcade_active_claim('rereview', target);
  end if;

  select c.* into newest
    from public.arcade_url_checks c
   where c.release_id = the_release.id and c.completed_at is not null
   order by c.completed_at desc
   limit 1;
  if item_kind = 'rereview' then
    approver := private.arcade_release_approver(the_release.id);
  end if;

  return jsonb_build_object(
    'item_kind', item_kind,
    'id', target,
    'app_id', the_app.id,
    'slug', the_app.slug,
    'status', the_app.status,
    'developer', jsonb_build_object(
      'profile_id', the_app.profile_id,
      'username', (select p.username from public.profiles p where p.id = the_app.profile_id)
    ),
    -- With what the newest check said of the data events URL (DNS and
    -- address rules only, no request sent), which the review covers (5.5).
    'release', case when the_release.id is null then null
      else private.arcade_release_json(the_release, the_app) || jsonb_build_object(
        'data_events_check', case when newest.id is null or jsonb_typeof(newest.data_events_check) is distinct from 'object'
          then null else jsonb_build_object(
            'checked', coalesce(private.arcade_json_bool(newest.data_events_check -> 'checked'), false),
            'ok', private.arcade_json_bool(newest.data_events_check -> 'ok'),
            'error', private.arcade_json_text(newest.data_events_check -> 'error', 300),
            'checked_at', newest.completed_at
          ) end
      ) end,
    'listing', private.arcade_listing_json(the_listing),
    'previous_listing', private.arcade_listing_json(previous),
    'checks', coalesce((
      select jsonb_agg(private.arcade_check_json(s.c, the_release.approved_entry_sha256)
               order by (s.c).completed_at desc)
        from (
          select c from public.arcade_url_checks c
           where c.release_id = the_release.id and c.completed_at is not null
           order by c.completed_at desc
           limit 10
        ) s
    ), '[]'::jsonb),
    'declared_origins', to_jsonb(private.arcade_third_party_origins(coalesce(the_release.third_parties, '[]'::jsonb))),
    'detected_origins', case when newest.id is null then '[]'::jsonb
      else private.arcade_detected_origins(newest, the_release.entry_origin) end,
    'claim', case when claim.id is null then null else jsonb_build_object(
      'claimed_until', claim.claimed_until,
      'mine', claim.reviewer_id is not distinct from caller,
      'persona', case when claim.reviewer_id is not distinct from caller and claim.persona_subject is not null
        then jsonb_build_object('subject', claim.persona_subject, 'nickname', claim.persona_nickname) end,
      'played_seconds', private.arcade_played_seconds(claim),
      'same_reviewer', coalesce(claim.reviewer_id = approver, false)
    ) end,
    'timeline', private.arcade_timeline(the_app.id, 50),
    -- A re-review: why it waits (with the draw's factors when the weekly run
    -- scheduled it) and when a person last vouched for the live release.
    'rereview', case when item_kind = 'rereview' then
      coalesce(private.arcade_rereview_source(the_app), jsonb_build_object(
        'source', null, 'requested_at', null, 'week', null, 'players_28d', null,
        'hash_changes', null, 'days_since_review', null, 'weight', null
      )) || jsonb_build_object('last_reviewed_at', private.arcade_last_review(the_app))
    end,
    'approved_by_me', coalesce(approver = caller, false),
    -- What the different-reviewer rule says to the viewer: they approved the
    -- live release, and somebody else could take it (`same_reviewer`, the
    -- claim is refused) or nobody else could (`same_reviewer_exception`, the
    -- claim goes through and the decision records it).
    'claim_rule', case when approver = caller then
      case when private.arcade_other_reviewer(the_app, caller)
        then 'same_reviewer' else 'same_reviewer_exception' end
    end,
    -- The host's network as the newest check found it, and who publishes.
    'network', case when the_release.id is not null
      then private.arcade_network_card(the_app, the_release, newest) end,
    'publisher', case when the_app.profile_id is not null then (
      select jsonb_build_object(
          'invited', exists (select 1 from private.arcade_publishers x where x.profile_id = p.id),
          'open_publishing', coalesce((select s.open_publishing from private.arcade_settings s where s.id), false),
          'account_age_days', greatest(0, floor(extract(epoch from (now() - p.created_at)) / 86400))::integer
        )
        from public.profiles p where p.id = the_app.profile_id
    ) end
  );
end;
$$;

/**
 * The Acesso tab (ArcadeAccessOverview): publishers, reviewers, the host
 * denylist, the settings and whether the global kill is on, since 0130 the
 * accounts blocked from publishing, and since 0131 the network denylist.
 * ADMIN only. A denylist entry and a block are deleted when they are
 * lifted, so every one listed is active.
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
    'network_denylist', coalesce((
      select jsonb_agg(jsonb_build_object(
          'kind', d.kind, 'value', d.value, 'action', d.action,
          'reason', d.reason, 'added_at', d.added_at
        ) order by d.kind, lower(d.value))
        from private.arcade_network_denylist d
    ), '[]'::jsonb),
    'settings', private.arcade_settings_json(),
    'global_kill', exists (
      select 1 from private.arcade_flags f where f.level = 'global' and f.cleared_at is null
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Retention.
-- ---------------------------------------------------------------------------

/**
 * Retention (5.6): plays 90 days; checks 180 days, except the approved
 * check of a game's live or previous live release while the game is not
 * removed (what the check diff compares with); delivered or failed data
 * events 30 days, and an event held because its game has no events URL 30
 * days after its first attempt, or after it was written when it was never
 * attempted (one attempted and then held again, its URL gone, would fail at
 * its next attempt anyway: its seven days are over); development URLs 30
 * days after they expired; removed apps' evidence 180 days. Slugs and
 * origin claims, and an origin's registrable domain, are never pruned.
 * Since 0131 the checker's cached network facts go 180 days after they were
 * looked up, unless something still refers to them: a registration while
 * an origin an app claimed is under its domain, an address while the newest
 * check of a live release resolved it (each check keeps the facts it saw
 * itself). Run hourly by the Arcade worker; no lease, and running it twice
 * deletes nothing more.
 */
CREATE OR REPLACE FUNCTION private.prune_arcade()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
begin
  delete from public.arcade_plays p where p.last_seen_at < now() - interval '90 days';
  delete from public.arcade_url_checks c
   where c.created_at < now() - interval '180 days'
     and not exists (
       select 1
         from public.arcade_releases r
         join public.arcade_apps a on a.id = r.app_id
        where r.approved_check_id = c.id
          and (r.id = a.live_release_id or r.id = a.previous_live_release_id)
          and a.status <> 'removed'
     );
  delete from private.arcade_data_events e
   where coalesce(e.delivered_at, e.failed_at) < now() - interval '30 days';
  delete from private.arcade_data_events e
   where e.delivered_at is null and e.failed_at is null
     and coalesce(e.first_attempted_at, e.created_at) < now() - interval '30 days'
     and private.arcade_events_url(e.app_id) is null;
  delete from public.arcade_dev_overrides o where o.expires_at < now() - interval '30 days';
  delete from public.arcade_apps a
   where a.status = 'removed' and a.removed_at < now() - interval '180 days';
  delete from private.arcade_domain_facts f
   where f.fetched_at < now() - interval '180 days'
     and not exists (
       select 1 from private.arcade_origin_domains od where od.registrable_domain = f.registrable_domain
     );
  delete from private.arcade_address_facts f
   where f.fetched_at < now() - interval '180 days'
     and f.address <> all (coalesce((
       select array_agg(distinct x.address)
         from public.arcade_apps a
         cross join lateral (
           select c.addresses
             from public.arcade_url_checks c
            where c.release_id = a.live_release_id and c.completed_at is not null
            order by c.completed_at desc
            limit 1
         ) as newest
         cross join lateral unnest(newest.addresses) as x(address)
        where a.live_release_id is not null and a.status <> 'removed'
     ), '{}'::inet[]));
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Privileges. Every new function is closed to all four roles; the
-- checker's cache reader opens to uloggd_backend alone and the network
-- denylist setter to uloggd_authenticated (it checks who calls). No role may
-- call a helper. The replaced functions keep the grants they had.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.arcade_domain_valid(text),
  private.arcade_host_under(text, text),
  private.arcade_json_time(jsonb),
  private.arcade_json_inet(jsonb),
  private.arcade_json_cidr(jsonb),
  private.arcade_json_asn(jsonb),
  private.arcade_fact_text(jsonb, integer),
  private.arcade_domain_facts_input(jsonb, text),
  private.arcade_address_facts_input(jsonb, inet[]),
  private.arcade_network_value(text, text),
  private.arcade_domain_facts_json(private.arcade_domain_facts),
  private.arcade_address_facts_json(private.arcade_address_facts),
  private.arcade_fact_fresh(timestamptz, text),
  private.arcade_cached_network_facts(text, inet[]),
  private.arcade_origin_domain(text),
  private.arcade_domain_holders(text),
  private.arcade_domain_keepers(text),
  private.arcade_network_matches(jsonb),
  private.arcade_network_verdict(public.arcade_url_checks, boolean),
  private.arcade_network_gate(public.arcade_url_checks, uuid),
  private.arcade_network_card(public.arcade_apps, public.arcade_releases, public.arcade_url_checks),
  public.set_arcade_network_denylist(text, text, text, boolean, text)
FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

GRANT EXECUTE ON FUNCTION private.arcade_cached_network_facts(text, inet[]) TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.set_arcade_network_denylist(text, text, text, boolean, text)
  TO uloggd_authenticated;

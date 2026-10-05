-- Search keys beside the folded name: ways a person types a title that the
-- folded text alone does not match. Expression indexes, not stored columns, so
-- adding them builds indexes without rewriting the games table under a lock.
--
--   compact       "Mega Man X5"      -> megamanx5     (spaces, hyphens,
--                                                       punctuation dropped)
--   sequence text "Dark Souls III"   -> dark souls 3  (roman sequence
--                                                       numbers as digits)
--   sequence key  "Dark Souls III"   -> darksouls3
--   numbers       "Mega Man X5"      -> {5}           (the sequence numbers
--                                                       in a title)
--
-- The folded name stays the primary representation; these are extra signals.
--
-- Separators are spaces and punctuation, ASCII and Latin-1, general Unicode,
-- CJK and full-width, listed explicitly, not [^[:alnum:]]: under the C locale
-- [:alnum:] is ASCII only and would drop every Chinese or Japanese letter,
-- turning "zelda无双" into "zelda". Letters of any script stay in the keys.
--
-- The *_folded functions take text already folded (lower case, no accents)
-- and are plain SQL without a search_path setting, so the planner inlines
-- them: search scores a candidate from one fold of its name instead of
-- unaccenting it again for every key.

CREATE OR REPLACE FUNCTION catalog.compact_folded(folded text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT pg_catalog.regexp_replace(folded, '[[:space:][:punct:]¡-¿‐-⁞、-〿・！-／：-＠［-｀｛-･]+', '', 'g') $$;

-- Roman numerals as whole words only, II to XX, plus a lone V or X (Grand
-- Theft Auto V, Final Fantasy X, Mega Man X). A lone I is left alone: it is
-- usually the pronoun. Letters attached to digits (X5) are not numerals.
CREATE OR REPLACE FUNCTION catalog.sequence_text_folded(folded text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT coalesce(pg_catalog.string_agg(coalesce(r.n::text, t.w), ' ' ORDER BY t.i), '')
  FROM pg_catalog.regexp_split_to_table(folded, '[[:space:][:punct:]¡-¿‐-⁞、-〿・！-／：-＠［-｀｛-･]+') WITH ORDINALITY AS t(w, i)
  LEFT JOIN (VALUES ('ii',2),('iii',3),('iv',4),('v',5),('vi',6),('vii',7),('viii',8),
    ('ix',9),('x',10),('xi',11),('xii',12),('xiii',13),('xiv',14),('xv',15),('xvi',16),
    ('xvii',17),('xviii',18),('xix',19),('xx',20)) AS r(w, n) ON r.w = t.w
  WHERE t.w <> ''
$$;

-- The numbers in a sequence text: what identifies a sequel.
CREATE OR REPLACE FUNCTION catalog.sequence_numbers(sequence_text text) RETURNS integer[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT m[1]::integer), '{}')
  FROM pg_catalog.regexp_matches(sequence_text, '([0-9]{1,6})', 'g') AS m
$$;

-- Every folded alias in its compact and sequence forms, for exact matching of
-- "gta5", "darksouls3" or "megamanx4" against what IGDB lists.
CREATE OR REPLACE FUNCTION catalog.alias_keys(aliases_folded text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT k), '{}')
  FROM pg_catalog.unnest(aliases_folded) AS a,
    LATERAL (VALUES (catalog.compact_folded(a)),
      (pg_catalog.replace(catalog.sequence_text_folded(a), ' ', ''))) AS v(k)
  WHERE k <> ''
$$;

-- The same keys from raw text, for queries and the name indexes.
CREATE OR REPLACE FUNCTION catalog.compact(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT catalog.compact_folded(catalog.fold(value)) $$;

CREATE OR REPLACE FUNCTION catalog.sequence_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT catalog.sequence_text_folded(catalog.fold(value)) $$;

CREATE OR REPLACE FUNCTION catalog.sequence_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT pg_catalog.replace(catalog.sequence_text(value), ' ', '') $$;

CREATE OR REPLACE FUNCTION catalog.numbers(value text) RETURNS integer[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT catalog.sequence_numbers(catalog.sequence_text(value)) $$;

-- Exact and prefix on the compact name (text_pattern_ops serves both), exact
-- on the sequence key, membership on the alias keys.
CREATE INDEX IF NOT EXISTS games_name_compact
  ON catalog.games (catalog.compact(name) text_pattern_ops);
CREATE INDEX IF NOT EXISTS games_name_sequence
  ON catalog.games (catalog.sequence_key(name));
CREATE INDEX IF NOT EXISTS games_alias_keys
  ON catalog.games USING gin (catalog.alias_keys(aliases_folded));

GRANT EXECUTE ON FUNCTION
  catalog.compact_folded(text),
  catalog.sequence_text_folded(text),
  catalog.sequence_numbers(text),
  catalog.alias_keys(text[]),
  catalog.compact(text),
  catalog.sequence_text(text),
  catalog.sequence_key(text),
  catalog.numbers(text)
TO uloggd_catalog;

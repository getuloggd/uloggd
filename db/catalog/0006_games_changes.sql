-- The change feed Qirvox follows: every write to catalog.games sets
-- updated_at (the IGDB upsert, tombstones, the relevance rebuild), and each
-- search worker asks every minute for the games changed after its cursor,
-- ordered by (updated_at, id). Without this index that question reads the
-- whole table each time. Additive: an index, no column, no rewrite.
CREATE INDEX IF NOT EXISTS games_changes ON catalog.games (updated_at, id);

-- uloggd's popularity is recomputed in place; the same question, smaller.
CREATE INDEX IF NOT EXISTS community_signals_computed ON catalog.community_signals (computed_at);

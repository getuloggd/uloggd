-- Durable public answers for IGDB endpoints beyond game documents (series,
-- companies, events, time-to-beat and lookup entities). No viewer data.
CREATE TABLE catalog.query_answers (
  cache_key text PRIMARY KEY CHECK(cache_key ~ '^query:v1:[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='array'),
  fetched_at bigint NOT NULL,
  CHECK(octet_length(payload::text)<=4194304)
);
CREATE INDEX query_answers_expiry ON catalog.query_answers(fetched_at);
REVOKE ALL ON catalog.query_answers FROM PUBLIC;

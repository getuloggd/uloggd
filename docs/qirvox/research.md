# Qirvox: what the established engines do, and what we keep

The question was not which engine to copy but which mechanisms uloggd's
problem needs. The problem: about 380k game titles (3.4 words and 21
characters on average, 208k aliases, 160k distinct words once folded),
looked up by people typing a name, often partly, often misspelt, often with
a sequel number in a different spelling. Not billions of documents, not
long text, not logs.

Sources are the projects' own documentation and design writing (Lucene and
Tantivy file formats and FST/Levenshtein automata posts, Meilisearch's
ranking rules and typo-tolerance docs, Typesense's ranking and typo
settings, Sonic's README and design notes, Quickwit's architecture docs,
Elasticsearch's `multi_match` types). No code was copied; Qirvox depends on
none of them.

## Mechanism by mechanism

### Inverted index

All of them: a term dictionary pointing to postings (the documents with the
term). Lucene and Tantivy write immutable segments with compressed postings
(delta + bit-packing), an FST term dictionary, skip lists, positions, norms,
and merge segments in the background; Typesense keeps an in-memory adaptive
radix tree; Meilisearch keeps word→docids bitmaps (Roaring) in LMDB.

**Kept**, reduced: a sorted term dictionary (B-tree map, for exact and prefix
lookups) and plain `Vec<u32>` postings in memory. 2M postings are 8 MB
uncompressed; compression, skip lists and memory-mapping solve problems we
measured we do not have (`benchmarks.md`). No positions: titles are short
enough that the ranking stage re-reads them.

### Tokenisation and normalisation

Lucene/Elasticsearch: configurable analyzer chains (char filters, tokenizer,
token filters: ASCII folding, lower case, stemming, stop words, synonyms,
word-delimiter splits). Meilisearch: Charabia, language-aware segmentation
and normalisation. Typesense: Unicode-aware splitting, symbols removable.

**Kept**: folding (compatibility decomposition, marks removed, lower case)
and splitting on anything that is not a letter or digit in any script. The
rules are the catalogue's own (`db/catalog/0000`, `0005`), so both engines
agree. **Dropped**: stemming (titles are names; "souls" is not "soul"), stop
words ("The Witcher" and "The" are both titles), language-specific
segmentation (CJK titles are matched as whole runs; see limitations).

**Added for the domain**: the compact key ("Mega Man X5" → `megamanx5`), the
sequence key with roman numerals as digits (`darksouls3`), and the sequence
numbers. None of the engines has these; they are what makes `megaman x5`,
`darksouls3` and `final fantasy 7` work. Word-delimiter filters in Lucene
are the closest relative.

### Prefix search and autocomplete

Lucene/Tantivy: prefix queries walk the FST; completion suggesters build a
separate weighted FST. Meilisearch and Typesense: the last word of the query
is a prefix by default. Sonic: a separate suggestion FST.

**Kept**: Meilisearch's rule, the last typed word is a prefix (expanded to
at most 64 terms, the most frequent first), plus a compact-key prefix for a
title typed joined and cut short (`megaman` → Mega Man X5, only when the cut
falls at a word boundary of the title). No separate suggester: search is the
autocomplete.

### Fuzzy matching and typo tolerance

Lucene/Tantivy/Elasticsearch: Levenshtein automata (Schulz-Mihov) intersected
with the FST, `fuzziness: AUTO` = 0 edits up to 2 characters, 1 up to 5, 2
beyond. Meilisearch: 1 typo from 5 letters, 2 from 9; typos are a ranking
rule. Typesense: `num_typos` with similar thresholds; Damerau-style. pg_trgm
(today's uloggd): trigram similarity over whole titles.

**Kept**: Meilisearch's thresholds (5 and 9), optimal string alignment
distance (a swap of neighbours is one edit), typos as a ranking signal, no
typo on words with digits. **How** terms within the budget are found was
decided by an experiment rather than taken from any of them
(`fuzzy-experiment.md`): a scan over terms of reachable lengths, filtered by
a 64-bit letter signature, won.

### N-grams

Elasticsearch `edge_ngram` for search-as-you-type, `ngram` for infix; pg_trgm
for similarity. Costly in index size, and similarity over whole strings is
weak on short words.

**Dropped** as an index over titles. A trigram index over the _terms_ was
one of the typo candidates in the experiment; it lost.

### Ranking and scoring

Lucene/Elasticsearch/Solr: BM25 (term frequency, inverse document frequency,
field length), plus function scores for popularity. Meilisearch: no single
score; a bucket sort by ranking rules in order: words, typo, proximity,
attribute, sort, exactness. Typesense: a text-match score, then sort fields.

**Kept**: Meilisearch's lexicographic structure, because it answers the
brief's central requirement (a popular game must not pass a clearly better
textual match): strong evidence in buckets the prior cannot cross (share of
words matched, the sequence number, unity: one name or gathered from
several, certainty: typos and unfinished prefixes), then weak evidence (exactness, coverage, order) blended with the
prior inside a bucket. Meilisearch ranks exactness _after_ a custom sort; we
blend the two, measured against the corpus (`rank.rs`).
**Dropped**: BM25. IDF and term frequency are signals for long text; in
three-word titles they mostly reward rare words and short titles, which the
coverage signal states directly.

### Storage and persistence

Lucene/Tantivy: immutable segment files, memory-mapped, commit points.
Meilisearch: LMDB. Typesense: RocksDB for documents, the index rebuilt in
memory on start. Sonic: RocksDB plus FST files.

**Kept**: Typesense's choice in its simplest form. The snapshot stores the
documents (folded titles, prior, visibility) with a checksum; loading
rebuilds the index, the same code path as a build from PostgreSQL. 18 MB on
disk, 1.3 s to load (`benchmarks.md`). Persisting derived structures is a
later optimisation if load time ever matters.

### Incremental updates

Lucene: new segments for new documents, deletes as bitsets (tombstones),
background merges. Meilisearch: batched update tasks. Typesense: in place.

**Kept**: Lucene's idea without segments. A changed document is tombstoned
and appended; postings stay sorted without moving anything; a rebuild drops
the dead once they pass 25% (`engine.rs`). Readers keep searching during a
rebuild.

### Memory

Lucene relies on the page cache; Typesense and Sonic keep the index in RAM.
For 380k titles everything fits in about 100 MB, so Qirvox is in memory and
measures it (`benchmarks.md`). Compression is the first lever if the
document count grows by an order of magnitude.

### Concurrency

Lucene: immutable segments, any number of readers. Typesense: per-collection
locks. Qirvox: a read lock shared by all searches, a separate writer mutex
so a rebuild happens beside the live index and is swapped in.

### Recovery

Lucene: commit points, the last good segment set survives a crash.
Qirvox: the snapshot is written to a temporary file, synced and renamed, so
the previous one survives a crash; a corrupt or missing snapshot is rebuilt
from PostgreSQL (`npm run qirvox:index`). PostgreSQL is the source of truth,
so recovery never depends on the index.

### Distribution

Elasticsearch, OpenSearch, Solr Cloud, Quickwit: shards, replicas, cluster
coordination. Quickwit in particular is built for append-only logs on object
storage. **Dropped** entirely: one index of this size fits in one process
many times over.

## What remains, in one paragraph

A folded, compact and sequence-aware tokeniser from the catalogue; an
in-memory term dictionary with postings; last-word prefix; typo tolerance by
budget with a signature-filtered scan; candidates first, then a per-title
alignment; Meilisearch-style bucketed ranking with the prior inside buckets;
document snapshots with rebuild on load; append-and-tombstone updates. Each
piece exists because a query in the corpus needed it or a benchmark chose
it.

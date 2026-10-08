# Qirvox design: fourteen questions

Every number below is measured, on the catalogue snapshot of 2026-10-07
(379,342 games), on one Windows laptop; [benchmarks.md](benchmarks.md) has
the method and the raw results.

## 1. Which index structure?

An in-memory inverted index, sized to the domain:

- a term dictionary (sorted map: word → term id) for exact and prefix
  lookups; 160k terms;
- postings: per term, the sorted document numbers that have the word in any
  of their names; 2M entries;
- every document's names (own title, other fields, aliases), folded, in one
  string arena; the ranking stage re-reads them instead of storing positions;
- the names sorted by compact key and by sequence key, for a whole query
  typed joined (`megamanx5`) or with its numeral switched (`darksouls3`);
- the terms by length, each with a 64-bit letter signature, for typos.

No segments, no compression, no memory mapping (research.md, "inverted
index"): the whole index is about 62 MB of heap.

## 2. How is text normalised?

As the catalogue normalises it (`db/catalog/0000`, `0005`), so the two
engines agree on what a word is: compatibility decomposition, combining
marks dropped, lower case, plus the letters unaccent folds (ß → ss, æ → ae,
ø → o, ł → l...). Words are runs of letters or digits in any script. No
stemming, no stop words: titles are names.

## 3. How are tokens stored?

Each distinct folded word once, in the dictionary, with an id; a posting
list per id. Numerals are stored as typed (`iii`, `3`); the query looks up
both spellings. Names keep their folded text, from which compact and
sequence forms are derived when compared (no allocation).

Acronyms are a second dictionary, apart from the words, so a derived acronym
never passes for a word a title has: each name's initials from where it
starts reading (its start, after a separator, after a leading "the"), cut
before the first number, through it and at the end of the part ("gta",
"gta5", "gtav"; "tloz", "loz", "botw", "tlozbotw"), numbers in digits and in
roman numerals, a possessive's "s" skipped ("ac"). A name yields a handful
of keys, not every run of its words: 14 MB for the catalogue. A query word
of two to ten characters is looked up there as well; scoring reads it as the
run of the name's words it stands for, certain evidence. The query being a
name's whole acronym is an exact match of its own ("exact acronym"): "ffx" is
Final Fantasy X; Final Fantasy XV only starts with it.

## 4. How does prefix search work?

The last typed word is a prefix (Meilisearch's rule): it expands to the
terms that start with it, at most 64, the most frequent first. A query typed
joined and cut short (`megaman`) also matches names whose compact key starts
with it, only when the cut falls at a word boundary of the name (`witchr` is
not "Witch R..."). A prefix that is not the whole word counts as uncertain
evidence, like a typo (question 7).

The last word (letters only, not a numeral) may still be being typed, at
any length: "night" is as likely the start of "Nights" as the word itself.
Any match of it, whole or as a prefix, is uncertain alike, so games titled
with the word "Night" do not hide Five Nights at Freddy's from "five night",
nor a game named "Map" MapleStory from "map", and trust decides between them.
A typo of it, when it is a word of its own, is a guess on top ("emerald" is
not "Emeralt"); when it is no word ("witchr"), a typo and a prefix are equal
guesses. Under five letters the word is open: no typo is guessed at, and two
letters read as initials cost one level more; from three letters an acronym
is evidence ("gta", "cod"). The thresholds were set by the evaluation set
([evaluation.md](evaluation.md)), by query length.

A word also matches in the other grammatical number, an "s" or "es" more or
less ("night"/"nights", "noite"/"noites", "hero"/"heroes"): certain, just
below the word itself in exactness. Retrieval looks up the same forms, and a
split anywhere in a word, as scoring reads it, so a candidate's words bound
its score; neither form nor a split through one letter makes a word look
selective.

## 5. How does fuzzy matching work?

A word of 5 to 8 letters may carry one edit, from 9 two (Meilisearch's and
Typesense's thresholds); words with digits none. A four-letter word may
carry one when another word follows it, so it was typed in full ("bloo
strike"); the last word, still being typed, keeps the threshold of five, as
its prefixes answer it (measured: one typo at four letters everywhere fixed
as many queries as it broke, every broken one a last word). Edits are optimal string
alignment (a swap of neighbours is one). Candidates come from the terms of
reachable lengths, each ruled out first by its letter signature (an edit
changes at most two letters' presence, so `popcount(a ^ b) > 2 x budget`
proves the distance too large), then checked by a bounded distance. This
won the experiment in [fuzzy-experiment.md](fuzzy-experiment.md).

## 6. How are aliases handled?

As names of the document, indexed like its title: they feed the same
postings and keys. In ranking, a match on an alias is the same strong
evidence as on the title (`gta v` _is_ Grand Theft Auto V, `ffx` is Final
Fantasy X, `cs go` is Counter-Strike: Global Offensive) but weaker in
exactness (x 0.85). The game adapter drops aliases that are executable names
(`re4.exe`).

Two kinds of evidence are weaker, and strong evidence says so (unity, below):

- **Words across names.** When no single name has every typed word but the
  names together do (`gta` in the alias GTA SA, `san` in the title), the
  words count across names (Elasticsearch's cross_fields; the catalogue's
  `search_vector` does the same), below any one name with as many words.
  Go Catch 'Em has "Pokémon" in an alias and "em" in its title; that is not
  a name reading `pokemon em`, and Pokémon Emerald is.
- **A qualified title.** An alias that holds the whole title and more, or
  ends with the start of the title after other words, is the title with its
  series written in: "Shin Megami Tensei: Persona 5" for Persona 5 and for
  Persona 5: Ultimate Edition. The added words say what the game relates
  to, like a field would; a match only on them is a qualifier's, and a
  match mixing them with the title's is across names. So `shin megami`
  finds the games titled so before Persona 5, and `shin megami tensei v`
  finds Shin Megami Tensei V although Persona 5's alias has every word (5
  for V) and the catalogue's highest prior. Typed whole, the alias is a name
  again.

Fields after the first (none for games today) are related information, not
names: the weakest unity.

## 7. How does ranking work?

Lexicographic, like Meilisearch's ranking rules (`rank.rs`):

1. bucket, compared first, the prior can never cross it:
   share of typed words matched → sequence number (matches / absent /
   different) → unity (one name / across names / only a qualifier or a
   field) → certainty (typed in full and right / one uncertain word / more);
2. inside a bucket: weak textual signals (exactly the name, how much of the
   name the query covers, starts with it, in order; an alias's discounted)
   blended 40/60 with the prior.

A missing word, a wrong sequel or a typo are strong: `megaman x5` puts Mega
Man X5 first although Mega Man X is better known. Exactness is weak, as
Meilisearch ranks it after a custom sort: `zelda` shows The Legend of Zelda
games before an obscure game named exactly "Zelda". Unity sits above
certainty: a name the query reads as, its last word still being typed
(`pokemon em` → Pokémon Emerald), beats words found in two places and typed
in full. The score returned is `(bucket + blend) / 297`, between 0 and 1 and
in rank order. With `explain`, each hit says its bucket's levels, where the
evidence was found (title, alias, alias qualifier, field, across names), the
words found and missing, typos, unfinished words and the prior's part of the
score.

When documents with every word do not fill the page, those lacking one come
next, but only ones with the query's most selective word. A last word of
letters may still be being typed: when it is a word of its own it is judged
by the reach of everything it can become, so a short one ("em") is never the
word required and "pokemon em" falls back to Pokémon games, not to games
with "em".

The product's rules reach the engine as two numbers set by the adapter:
prior (catalogue relevance plus uloggd popularity, bounded) and visibility
(normal; fallback, shown while normal ones do not fill the page; exact-only).
The engine knows nothing about games.

## 8. How is the index persisted?

A snapshot of the documents as indexed (id, kind, prior, visibility, folded
names), with a CRC-32, written to a temporary file, synced and renamed.
Loading rebuilds the structures: one format, nothing derived that could
disagree with the code. 18 MB for the catalogue.

## 9. How is the index rebuilt?

From PostgreSQL, read-only: `npm run qirvox:index` (the indexer and game
adapter) writes the documents, `qirvox build` builds and saves. The index
holds nothing that is not in the catalogue.

## 10. How is it updated incrementally?

`upsert` and `remove`, visible to the next search. A changed document is
marked dead and appended (Lucene's tombstones without segments), so postings
stay sorted; new words join the dictionary and the typo index in place. Once
a quarter of stored documents are dead, the engine rebuilds beside the live
index and swaps it in; searches continue throughout.

## 11. How much RAM?

About 76 MB of index structures for 379k games (titles 17 MB, acronyms
14 MB, documents 14 MB, terms 10 MB, postings 9 MB, typo index 7 MB, ids
2 MB, keys 2 MB).
In a Node process the native module adds what `benchmarks.md` reports as
RSS.

## 12. What does indexing cost?

Documents from the catalogue: see `benchmarks.md` (export, adapter, build,
save, load). A full rebuild takes seconds; an update is a fraction of a
millisecond.

## 13. How is latency measured?

`qirvox latency` (in Rust, no adapter): every corpus query 200 times after a
warm-up, p50/p95/p99 over all samples, throughput with 1 and 4 threads.
`npm run qirvox:benchmark:integration`: the same from Node through Node-API
(sync and thread pool) and through HTTP. PostgreSQL by `npm run
catalog:benchmark` against a local copy of the catalogue (client and
EXPLAIN ANALYZE server times). Measured on an idle machine, one engine at a
time.

## 14. How is result quality measured?

By the evaluation set ([evaluation.md](evaluation.md)): 4,265 queries
generated from the catalogue in fifteen families, scored by top-1,
Recall@1/5/10, MRR and NDCG@10, comparing any two versions. And by the
relevance corpus in `scripts/catalog/search-corpus.ts`: 52 queries,
each with what must come first, what must not beat what, what must stay out
of the top results, which results must be complete games and which must not
be obscure. The same judge scores both engines on the same snapshot. The
core's tests carry a fixture catalogue with the hard queries among their
distractors, so a regression fails `cargo test` without the catalogue.

## Limitations

- CJK titles are matched as whole runs of characters, not words: a query
  must type a whole run or its start.
- No phrase or proximity scoring beyond "in order"; titles are short enough
  that it has not mattered in the corpus.
- Typos in words under five letters are not guessed (`mrio`); as in
  Meilisearch and Typesense, one edit there reaches too many other words.
- A typo inside a word typed joined with another (`megamn` for "mega man")
  is found only when some name has the joined form; otherwise via the other
  words.
- No filters (platform, genre, year) yet: the API shape allows them.
- The native module is built for the developer's platform; the Linux build
  for production is a CI job not yet written (integration.md).
- `total` is approximate when scoring stops early.

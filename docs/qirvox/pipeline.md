# The search pipeline

One query, from the characters typed to a ranked page, stage by stage: what
each stage owns, where it lives, and what it may not do. `qirvox explain
<index> <query>` prints the same stages for a real query (see the end).

```text
query
  -> normalisation      text.rs::fold, analyze
  -> tokenisation       text.rs::words
  -> reading the words  rank.rs::QueryWord (kind, last, pending, open, typo budget)
  -> retrieval          search.rs: candidates and the words each one has
  -> candidate filter   search.rs: complete, else partial with the required word
  -> relevance          rank.rs::score_title, best_title, across_names
  -> ranking            rank.rs::TitleScore::score: bucket, then blend
  -> popularity         the prior, inside the bucket only
  -> tie-break          search.rs: score, then id
  -> pagination         search.rs: offset, limit, visibility
```

## The stages

**Normalisation** (`text.rs`). Compatibility decomposition, combining marks
dropped, lower case, the letters NFKD keeps whole folded by hand (ß, æ, œ,
ø, đ, ł, þ, ı). The same function folds titles at indexing and queries at
search, and agrees with the catalogue's PostgreSQL rules, so "Pokémon",
"POKEMON" and "ｐｏｋｅｍｏｎ" are one word, and "İstanbul" folds like
"istanbul". A query is read to 256 characters (`MAX_QUERY_CHARS`).

**Tokenisation** (`text.rs::words`). Runs of letters or digits, in any
script; everything else separates. "Counter-Strike" is two words, "x5" one,
"我的世界" one. The whole query is also kept as two keys: joined
("megamanx5") and with numerals as digits ("darksouls3").

**Reading the words** (`rank.rs::QueryWord`). Query understanding lives
here, per word, not as a classifier over whole queries: every later stage
reads these attributes, so there is one place that decides what a typed word
is taken for.

| Attribute   | Meaning                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| kind        | word, number (digits or a roman numeral II to XX, V, X) or code (letters and digits, "x5")                       |
| last        | the word being typed: it may match as a prefix                                                                   |
| pending     | the last word, letters only, not a numeral: it may still be being typed, at any length ("night" of "Nights")     |
| open        | pending and under five letters: no typo is guessed, and two letters read as initials cost one level more         |
| known       | the index has the word as typed: read as a typo of another, it is a weaker guess                                 |
| typo budget | 0 under five letters (four for a word followed by another), 1 to eight, 2 from nine; none for a word with digits |
| acronym     | some name is abbreviated to it (set from the index during retrieval)                                             |
| joined      | it and the next word written together ("x" + "5", "ff" + "7")                                                    |

The query-level shapes the brief lists fall out of these: one word or
several; an unfinished last word (last, pending); a sequel (a number word);
an acronym (acronym, joined); a code ("mk8"); a very short query (open).

Every word also matches in the other grammatical number: "night" and
"nights", "hero" and "heroes", "noite" and "noites" (an "s" or "es" more or
less, words of three letters or more, numerals aside), as certain evidence a
little less exact than the word itself. No other stemming.

**Retrieval** (`search.rs`). Cheap and wide: every way a word can match is
looked up, and each candidate records which typed words it has (a bit mask).

| Way          | Structure                       | For                                         |
| ------------ | ------------------------------- | ------------------------------------------- |
| itself       | term dictionary, postings       | every word                                  |
| numeral twin | term dictionary                 | "3" and "iii"                               |
| prefix       | the sorted dictionary, 64 terms | the last word, two letters or more          |
| typo         | `fuzzy.rs` (length, signature)  | words within their budget                   |
| split        | two terms, postings intersected | "megaman" over "mega" + "man"               |
| join         | term dictionary                 | "mega man" over "megaman"                   |
| acronym      | acronym dictionary              | "gta", "ff7", "botw" (and "ff" + "7")       |
| whole query  | titles sorted by compact key    | "megamanx5", "darksouls3", "megaman" + more |

The acronym dictionary is separate from the term dictionary on purpose: a
derived acronym must never pass for a word a title has.

A word that finds nothing at all, in any form, within its typo budget is
looked up again with one more typo (four letters and up, two at most):
"bayoenta" is two edits from "bayonetta". Only then, so a query whose words
are found pays nothing for it.

**Candidate filter** (`search.rs`). A candidate with every word (or keyed
by the whole query) is complete. Only when complete candidates do not fill
the page are those lacking one word added, and only those with the most
selective word: the one that literally reaches fewest documents. An open
last word that is a word of its own is judged by everything it can become,
so "em" in "pokemon em" never becomes the required word; acronym hits do
not count towards it, so a typo that happens to be some names' initials
("gae") does not either. A number is never the required word: it says which
sequel, not which game; with no other word to require there are no partial
matches, rather than every game with a 2.

**Relevance** (`rank.rs`). Each candidate's names (title, aliases, other
fields) are aligned with the typed words, left to right; the best name
gives the document its evidence. A name holding the whole title and more is
the title qualified by a series, and words matched only there count as
qualifier evidence. When no single name has every word, the words may count
across names, as second-class evidence.

**Ranking** (`rank.rs::TitleScore`). Strong evidence first, in buckets the
prior can never cross, compared in this order:

1. share of the typed words found (tenths);
2. sequence: the typed number present, absent, or a different one;
3. unity: one name; across names; only a qualifier or a field;
4. certainty: every word typed in full and right; one not (a typo, an
   unfinished prefix, any match of a pending last word); more. Two letters
   read as initials cost one level more, and so does a typo of a pending word
   that is a word of its own ("emerald" is not "Emeralt").

Inside a bucket, the text's weak signals (exactness, coverage of the name,
starting with it, order, completeness) are blended 40/60 with the prior.
Exactness ranks the same name typed (1.0), joined (0.97), as its whole
acronym (0.97), with numerals switched (0.95), a word as an acronym of its
run (0.95), as a prefix (0.85 up).

**Popularity** (the prior). The adapter's trust in a game before any text
matches (catalogue relevance and uloggd's own signals, 0 to 1). It orders
games inside a bucket and nowhere else: no prior lifts a game over one with
a missing word, a wrong sequel, a scattered match or a typo.

**Tie-break**. Equal scores order by document id, so a page is the same on
every run and every replica.

**Pagination and visibility** (`search.rs`). Documents are numbered by
descending prior, so scoring goes best-first and stops considering a
candidate once even a perfect match on the words it has could not reach the
page (strictly below the last place; ties are still scored). The bound is
exact: `qirvox verify-bound` compares every page with one where every
candidate is scored. Exact-only documents appear only on an exact name;
fallback ones only while normal ones do not fill the page.

## Where each concern enters

1. **Retrieval** is "which documents could answer": every way a word may
   match, looked up wide, nothing ordered. It may bring in a bad candidate;
   it must not miss a good one.
2. **Relevance** is "how well this document answers": evidence from its
   names, classified into the levels above and the weak signals.
3. **Ranking** is the order: the bucket, then the blend, then the id.
4. **Popularity** is the prior inside a bucket, never across.
5. **Typo tolerance** enters at retrieval (the typo index, by budget) and
   at relevance (bounded edit distance with transpositions); a typo costs a
   certainty level, so it never passes the word typed right.
6. **Prefix matching** enters at retrieval for the last word, and at
   relevance as an unfinished match. The last word may still be being typed
   at any length, so a match on it, whole or as a prefix, is uncertain alike
   and trust decides: "five night" finds Five Nights at Freddy's before the
   games titled with the word "Night".
7. **Aliases** enter at indexing as names (postings, keys and acronyms like a
   title's) and at relevance, a little weaker in the weak signals; an alias
   that qualifies the title is qualifier evidence.
8. **Multilingual normalisation** enters once, in `fold`, for titles and
   queries alike; other languages' names arrive as aliases from the catalogue.
   No translation, no stemming: "pokemon" and "pokémon" are one word, and
   "Smaragd" is found because the catalogue lists it.

## Seeing it

```text
$ qirvox explain .qirvox/games.qvx "shin megami tensei v" --limit 3
QUERY          "shin megami tensei v"
NORMALIZATION  folded "shin megami tensei v", compact "shinmegamitenseiv", sequence "shinmegamitensei5", numbers [5]
TOKENS
  1. shin           word    typo budget 1
  ...
  4. v              number  typo budget 0  (last)
RETRIEVAL      documents per way of matching each word
  shin           itself 408, 36 words within 1 typo(s) | certain 408, any form 1711
  ...
CANDIDATES     4929 found: 24 with every word, 84 lacking one (not scored: the complete fill the page)
  scored 20, skipped 4 (could not make the page)
RANKING        score = (bucket + blend) / 297; blend = 0.4 x text + 0.6 x prior, under 1
  #1     26775  0.9993  shin megami tensei v
       bucket 296 = words 10/10, sequence 2, unity 2, certainty 2  (exact name)
       matched in the title "shin megami tensei v"
       ...
```

## Limits, chosen

- **No CJK segmentation.** A Chinese or Japanese title without spaces is one
  word: found whole or by its start, not by a word inside it. uloggd is
  Portuguese-first; the catalogue carries romanised and translated names as
  aliases.
- **No number words.** "final fantasy seven" is not "VII": English number
  words are too common inside titles ("Two Point Hospital", "Xbox One") to
  read as sequels.
- **Prefix expansion is capped** at the 64 most frequent words a last word
  starts; past that, the exact bounds are switched off for the query.

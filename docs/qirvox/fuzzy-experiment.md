# The "word as a number" hypothesis

## Hypothesis

From the brief: textual features of a word or name could become a numeric
representation that shrinks the search space, so that `final`, `fantasy`
and `vi` each become numbers and `final fantasy vi` finds nearby candidates
quickly.

Not assumed to work. Two readings, each tied to known techniques:

1. **Similar words get the same number** (locality-sensitive hashing:
   MinHash over character n-grams, SimHash). Candidates are words sharing a
   hash bucket.
2. **A number bounds how far two words can be** (signature filters, the
   pigeonhole and count filters of approximate string matching). The number
   does not find candidates; it rules most words out cheaply and never rules
   out a true match.

A third, whole-title reading (an embedding of `final fantasy vi` and a
nearest-neighbour search over titles) is discussed at the end.

## Where it applies

Typo tolerance: given a typed word and an edit budget (one edit for 5 to 8
letters, two from 9), find every indexed word within that many edits. The
exact answer comes from a scan over every term of a reachable length; the
question is what finds it faster, with how much memory, and whether it
finds all of it.

## Implementation

`qirvox fuzzy-experiment` (`qirvox/bench/src/experiment.rs`), over the
catalogue's 160k distinct folded words:

| method           | what it is                                                                                         | family                    |
| ---------------- | -------------------------------------------------------------------------------------------------- | ------------------------- |
| scan             | terms grouped by length, bounded edit distance                                                     | baseline, exact           |
| scan + signature | the same, after a 64-bit letter-set signature rules a term out when `popcount(a ^ b) > 2 x budget` | reading 2                 |
| SymSpell         | every term's deletions up to its budget in a hash map                                              | deletion neighbourhood    |
| BK-tree          | a metric tree on Levenshtein distance                                                              | metric index              |
| trigram          | padded trigrams of each term, count filter, verify                                                 | n-gram (pg_trgm's family) |
| MinHash LSH      | MinHash of trigram sets, bands x rows, verify                                                      | reading 1                 |

Queries: 2,000 real terms (5+ letters, in 3+ games) each given one random
edit (substitution, insertion, deletion or swap), seed 20261007. Recall is
against the scan's exact answer; "original" is how often the word that was
misspelt is found.

## Result

See the table in [benchmarks.md](benchmarks.md#typo-matching-experiment)
(measured on an idle machine). In short:

- **Reading 2 works.** The signature is a lower bound: one edit changes at
  most two letters' presence, so words further apart than the budget differ
  in more bits than it allows. It never loses a match (recall 1.0 by
  construction, and measured) and lets most terms be skipped with one XOR
  and a popcount: 16 to 19 times faster than the scan in two runs, for
  about a megabyte.
- **Reading 1 does not.** MinHash LSH either loses true matches (cheaper
  band settings missed 5 to 17% of them, and the misspelt word itself up
  to 13% of the time) or, banded loosely enough to find them all, costs
  more than the plain scan and tens of megabytes. Short words have few
  trigrams, and one edit changes up to three of them, so their Jaccard
  similarity is low and LSH needs very loose bands; it is a tool for large
  sets (documents, near-duplicate detection), not for 8-letter words.
- SymSpell is the fastest lookup by far but needs hundreds of megabytes for
  a two-edit budget on 160k terms. The BK-tree is slower than the scan here
  (an edit budget of 1 to 2 on short words still visits a large part of
  the tree) and, being Levenshtein-based, misses swaps. The trigram filter
  lost recall (its set-based count is not the q-gram lemma's multiset
  bound) and was slower than the signature scan anyway.

## Decision

The signature scan is the core's typo index (`core/src/fuzzy.rs`). It also
keeps updates trivial: a new term is appended to its length's list with its
signature.

So the brief's idea, taken literally as "a number per word", survives in
its second reading: not to find neighbours, but to prove most words are not
neighbours. In the first reading (similar words hash together) it was
measured and rejected.

## The whole-title reading

`final fantasy vi` as one vector, nearest titles by vector distance
(embeddings, or n-gram vectors with cosine similarity), was not built, for
reasons the corpus already shows:

- The decisive signal in this domain is discrete: `x5` versus `x4`, `vi`
  versus `vii`. A vector space puts Final Fantasy VI and VII next to each
  other by design; the ranking would then have to undo that, which is the
  inverted index's job done twice.
- A query's words must all be present, typed partly or misspelt; an
  inverted index answers exactly that, a nearest-neighbour index
  approximately.
- At 380k titles the inverted index answers in under a millisecond typically
  (benchmarks.md); there is no latency problem for approximation to solve,
  and an approximate index would add memory (a vector per title) and a
  recall loss to measure.

Where vectors would earn their place is semantic search ("games like
Hollow Knight"), a different question from finding a title by name, and a
candidate for a later, separate hypothesis.

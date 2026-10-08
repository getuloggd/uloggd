//! Running a query: candidates from the index, then a score for each.
//!
//! Two stages, as in every engine studied (docs/qirvox/research.md):
//!
//! 1. Retrieval, cheap and wide. Each typed word is looked up as itself, as
//!    its numeral twin ("3"/"iii"), as a prefix (the last word only), within
//!    its typo budget, split in two ("megaman" = "mega" + "man") and joined
//!    with the next ("x" + "5" = "x5"). The whole query is also looked up by
//!    its compact and sequence keys ("megamanx5", "darksouls3") and as a
//!    compact prefix. A document is a candidate when it has every word; only
//!    when those do not fill the page, also when it lacks one.
//!
//! 2. Ranking, exact and narrow. Each candidate's titles are aligned with the
//!    query word by word, and the best title gives the document its text
//!    score (rank.rs). The prior is added, bounded, last.

use std::cell::RefCell;

use crate::document::Visibility;
use crate::index::{DocId, Index, TermId};
use crate::rank::{self, QueryWord, TitleScore};
use crate::text::{self, analyze, roman_of};

/// The most typos a word may carry, its budget widened or not.
const MAX_TYPOS: u8 = 2;
/// Typed words considered; the rest of a long query is ignored.
pub const MAX_WORDS: usize = 10;
/// Characters of a query read at all: past any title anyone types, and a
/// bound on the work a query costs whoever sends it (the whole query is
/// folded and keyed, not just its first words).
pub const MAX_QUERY_CHARS: usize = 256;
/// Terms a prefix may expand to (the most frequent first).
const PREFIX_TERMS: usize = 64;
/// Titles a compact prefix may bring in.
const COMPACT_PREFIX_TITLES: usize = 4096;

#[derive(Debug, Clone)]
pub struct SearchOptions {
    pub limit: usize,
    pub offset: usize,
    /// Only documents of these kinds; empty for any.
    pub kinds: Vec<String>,
    /// The prior's share of the order inside a bucket (rank.rs).
    pub prior_weight: f32,
    /// Typo matching may also change a word's first letter (slower).
    pub typo_first_letter: bool,
    /// Attach the reasons for each score.
    pub explain: bool,
    /// Record how the query was read and its candidates found
    /// (`SearchResult::trace`), for `qirvox explain`. Costs a little.
    pub trace: bool,
    /// Score every candidate instead of skipping those that cannot make the
    /// page. The same results, slower: for proving that the skipping is
    /// exact (tests, `qirvox verify-bound`).
    pub exhaustive: bool,
    /// The page a person sees, when more results are asked for than that:
    /// a catalogue takes 2,400 ids to filter and paginate, but whether to
    /// add matches lacking a word, or obscure documents, is decided for the
    /// page as a search box decides it. Its first page is then the search
    /// box's list. None: the results asked for (offset + limit).
    pub page: Option<usize>,
}

impl Default for SearchOptions {
    fn default() -> Self {
        SearchOptions {
            limit: 12,
            offset: 0,
            kinds: Vec::new(),
            prior_weight: rank::PRIOR_WEIGHT,
            typo_first_letter: true,
            explain: false,
            trace: false,
            exhaustive: false,
            page: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Hit {
    pub id: String,
    /// Relevance between 0 and 1.
    pub score: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub explain: Option<Explain>,
}

/// Why a hit scored what it did (rank.rs): its bucket and the levels that
/// make it up, then what was blended inside the bucket.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Explain {
    pub class: &'static str,
    pub bucket: u16,
    /// The bucket's parts, strongest first.
    pub levels: rank::Levels,
    /// Where the evidence was found: "title", "alias", "field" or "across
    /// names".
    pub source: &'static str,
    pub weak: f32,
    pub prior: f32,
    /// How much of the final score the prior contributed.
    pub prior_part: f32,
    /// The name that matched best.
    pub title: String,
    pub matched_words: u8,
    /// The typed words found, and those not.
    pub found: Vec<String>,
    pub missing: Vec<String>,
    pub typos: u8,
    /// Words matched as a prefix still being typed.
    pub unfinished: u8,
    pub sequence: &'static str,
}

/// How a query was read and its candidates found: the pipeline before
/// ranking, for debugging (`qirvox explain`).
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
pub struct Trace {
    /// Characters past MAX_QUERY_CHARS were not read.
    pub truncated: bool,
    pub folded: String,
    /// The words joined ("megamanx5"), and with numerals as digits.
    pub compact: String,
    pub sequence_key: String,
    pub numbers: Vec<u32>,
    pub words: Vec<WordTrace>,
    /// Titles brought in by the whole query as one key.
    pub keyed_titles: usize,
    /// Titles brought in as starting with the query typed joined (0 when
    /// over the limit, and so not used).
    pub compact_prefixed_titles: usize,
    pub candidates: usize,
    /// Candidates with every word, and with all but one.
    pub complete: usize,
    pub partial: usize,
    /// Whether the partial ones were scored (the complete did not fill the
    /// page).
    pub partial_used: bool,
    /// The word every partial candidate must have.
    pub required: Option<String>,
    /// Whether each candidate was bounded by its own words (exact masks).
    pub exact_bounds: bool,
    pub scored: usize,
    /// Candidates not scored: even a perfect match could not make the page.
    pub skipped: usize,
}

/// One typed word: what it is taken for, and what each way of matching it
/// found in the index.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
pub struct WordTrace {
    pub text: String,
    /// "word", "number" (digits or a roman numeral) or "code" (letters and
    /// digits, "x5").
    pub kind: &'static str,
    pub last: bool,
    /// Too short to know finished (rank.rs, QueryWord::open).
    pub open: bool,
    pub typo_budget: u8,
    /// Documents with the word itself, and with its numeral twin.
    pub exact: usize,
    pub numeral_twin: usize,
    /// Words it is the start of, looked up (and whether there were more).
    pub prefix_terms: usize,
    pub prefix_cut: bool,
    /// Words within its typo budget.
    pub typo_terms: usize,
    /// Documents with it split in two, joined with the next word, or as an
    /// acronym (alone and with the next word).
    pub split: usize,
    pub joined: usize,
    pub acronym: usize,
    pub acronym_joined: usize,
    /// Documents reached by its certain forms, and by any.
    pub certain: usize,
    pub reach: usize,
}

#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
pub struct SearchResult {
    pub hits: Vec<Hit>,
    /// Documents the retrieval stage brought in.
    pub candidates: usize,
    /// Documents scored (candidates that passed kind and visibility checks).
    pub scored: usize,
    /// Matches that could be shown, at least `hits.len()`; approximate when
    /// scoring stopped early (documents skipped are counted as matches).
    pub total: usize,
    /// Time spent finding candidates, in microseconds.
    pub retrieval_us: f32,
    /// Time spent scoring and ordering them, in microseconds.
    pub ranking_us: f32,
    /// With `SearchOptions::trace`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trace: Option<Box<Trace>>,
}

/// Per-thread scratch, sized to the index once and reused: a stamp marks the
/// documents this search touched, so nothing is cleared between searches.
#[derive(Default)]
struct Scratch {
    epoch: u32,
    stamp: Vec<u32>,
    mask: Vec<u16>,
    key: Vec<bool>,
    touched: Vec<DocId>,
}

thread_local! {
    static SCRATCH: RefCell<Scratch> = RefCell::new(Scratch::default());
}

impl Scratch {
    fn begin(&mut self, docs: usize) {
        if self.stamp.len() < docs {
            self.stamp.resize(docs, 0);
            self.mask.resize(docs, 0);
            self.key.resize(docs, false);
        }
        self.epoch = self.epoch.wrapping_add(1);
        if self.epoch == 0 {
            self.stamp.iter_mut().for_each(|s| *s = 0);
            self.epoch = 1;
        }
        self.touched.clear();
    }

    #[inline]
    fn mark(&mut self, doc: DocId, bits: u16, key: bool) {
        let d = doc as usize;
        if self.stamp[d] != self.epoch {
            self.stamp[d] = self.epoch;
            self.mask[d] = 0;
            self.key[d] = false;
            self.touched.push(doc);
        }
        self.mask[d] |= bits;
        self.key[d] |= key;
    }
}

fn mark_postings(scratch: &mut Scratch, list: &[DocId], bits: u16) {
    for doc in list {
        scratch.mark(*doc, bits, false);
    }
}

/// Documents in both sorted lists.
fn intersect(a: &[DocId], b: &[DocId], out: &mut Vec<DocId>) {
    out.clear();
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        match a[i].cmp(&b[j]) {
            std::cmp::Ordering::Less => i += 1,
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => {
                out.push(a[i]);
                i += 1;
                j += 1;
            }
        }
    }
}

/// Where a word may be split into two indexed words: anywhere, as scoring
/// splits it (rank.rs, match_word): "megaman" over "mega" + "man", "x5"
/// over "x" + "5", "wl" over the "w" and "l" of "W.L.F.". The same points in
/// both stages, so a candidate's words bound its score (the skipping).
fn split_points(word: &[char]) -> impl Iterator<Item = usize> + '_ {
    1..word.len()
}

pub fn search(index: &Index, query: &str, options: &SearchOptions) -> SearchResult {
    let started = std::time::Instant::now();
    let truncated = query.char_indices().nth(MAX_QUERY_CHARS);
    let query = match truncated {
        Some((end, _)) => &query[..end],
        None => query,
    };
    let analysis = analyze(query);
    if analysis.compact.is_empty() || index.is_empty() {
        return SearchResult::default();
    }
    let mut words: Vec<QueryWord> = analysis
        .words
        .iter()
        .take(MAX_WORDS)
        .enumerate()
        .map(|(i, w)| {
            let count = analysis.words.len().min(MAX_WORDS);
            QueryWord::new(
                w,
                i + 1 == count,
                analysis
                    .words
                    .get(i + 1)
                    .filter(|_| i + 1 < count)
                    .map(String::as_str),
            )
        })
        .collect();
    let n = words.len();
    let full: u16 = if n >= 16 { u16::MAX } else { (1u16 << n) - 1 };
    let kinds: Vec<u16> = options
        .kinds
        .iter()
        .filter_map(|k| {
            index
                .kinds
                .iter()
                .position(|known| &**known == k)
                .map(|p| p as u16)
        })
        .collect();
    if !options.kinds.is_empty() && kinds.is_empty() {
        return SearchResult::default();
    }

    SCRATCH.with(|cell| {
        let mut scratch = cell.borrow_mut();
        scratch.begin(index.docs.len());
        let mut both = Vec::new();
        // How many documents each typed word reaches through its certain
        // forms (itself, its numeral twin, a split or a join), and through
        // any form (a prefix, a typo too): the least reaching word is the
        // most selective, judged by certain forms first, since a typo's
        // reach says more about the guess than about the word.
        let mut certain = vec![0usize; words.len()];
        let mut reach = vec![0usize; words.len()];
        let mut acronym = vec![false; words.len()];
        // Whether the last word's prefixes were more than were looked up.
        let mut prefix_cut = false;
        let mut acronym_joined = vec![false; words.len()];
        // Typo budgets widened for words that found nothing (below).
        let mut widened: Vec<Option<u8>> = vec![None; words.len()];

        let mut traces: Vec<WordTrace> = Vec::new();
        let postings_of =
            |term: Option<TermId>| term.map_or(0, |t| index.postings[t as usize].len());
        for (i, word) in words.iter().enumerate() {
            let bit = 1u16 << i;
            let mut trace = options.trace.then(|| WordTrace {
                text: word.text.clone(),
                kind: if word.numeral.is_some() {
                    "number"
                } else if word.chars.iter().any(|c| c.is_ascii_digit()) {
                    "code"
                } else {
                    "word"
                },
                last: word.last,
                open: word.open,
                typo_budget: word.budget,
                exact: postings_of(index.term(&word.text)),
                numeral_twin: word.numeral.map_or(0, |v| {
                    if word.text.chars().all(|c| c.is_ascii_digit()) {
                        postings_of(roman_of(v).and_then(|r| index.term(r)))
                    } else {
                        postings_of(index.term(&v.to_string()))
                    }
                }),
                ..WordTrace::default()
            });
            let mut terms: Vec<TermId> = Vec::new();
            terms.extend(index.term(&word.text));
            if let Some(value) = word.numeral {
                terms.extend(index.term(&value.to_string()));
                terms.extend(roman_of(value).and_then(|r| index.term(r)));
            }
            terms.sort_unstable();
            terms.dedup();
            certain[i] = terms
                .iter()
                .map(|t| index.postings[*t as usize].len())
                .sum();
            // The word in the other number ("nights" for "night"), as
            // scoring matches it. Counted in reach, not in what makes the
            // word selective: a misspelt "wre" is no word, but "wres" may be,
            // and the typo must not become the word every partial match
            // needs.
            for form in text::number_forms(&word.text) {
                terms.extend(index.term(&form));
            }
            if word.last && word.chars.len() >= 2 {
                let (prefixed, cut) = index.terms_with_prefix(&word.text, PREFIX_TERMS);
                prefix_cut |= cut;
                if let Some(t) = trace.as_mut() {
                    t.prefix_terms = prefixed.len();
                    t.prefix_cut = cut;
                }
                terms.extend(prefixed);
            } else if word.last && !word.chars[0].is_ascii_digit() {
                // One letter is not looked up as a prefix, though a title
                // word starting with it still matches when scored. One digit
                // is a whole sequel number in both stages ("2" is not "2077").
                prefix_cut = true;
            }
            if word.budget > 0 {
                let typos =
                    index
                        .fuzzy
                        .within(&word.chars, word.budget, !options.typo_first_letter);
                if let Some(t) = trace.as_mut() {
                    t.typo_terms = typos.len();
                }
                terms.extend(typos.into_iter().map(|(t, _)| t));
            }
            terms.sort_unstable();
            terms.dedup();
            for term in terms {
                reach[i] += index.postings[term as usize].len();
                mark_postings(&mut scratch, &index.postings[term as usize], bit);
            }
            // Split: "megaman" over "mega" + "man", "x5" over "x" + "5".
            if word.chars.len() >= 2 {
                for k in split_points(&word.chars) {
                    let left: String = word.chars[..k].iter().collect();
                    let right: String = word.chars[k..].iter().collect();
                    if let (Some(a), Some(b)) = (index.term(&left), index.term(&right)) {
                        intersect(
                            &index.postings[a as usize],
                            &index.postings[b as usize],
                            &mut both,
                        );
                        reach[i] += both.len();
                        // A split through a single letter ("g" + "ae" in a
                        // mistyped "gae") says little about what the word
                        // means: found, but not what makes it selective.
                        let digits_meet =
                            word.chars[k - 1].is_ascii_digit() != word.chars[k].is_ascii_digit();
                        if digits_meet || (k >= 2 && word.chars.len() - k >= 2) {
                            certain[i] += both.len();
                        }
                        if let Some(t) = trace.as_mut() {
                            t.split += both.len();
                        }
                        for doc in &both {
                            scratch.mark(*doc, bit, false);
                        }
                    }
                }
            }
            // An acronym of a name: "gta" for Grand Theft Auto V, "ff7" for
            // Final Fantasy VII, and with the next word, "ff" + "7".
            // Counted in reach, not in what the word certainly means: a
            // typed word that is also some names' initials ("gae" for "a
            // gae about digging a hole") is not made the word every partial
            // match must have.
            // A numeral is a sequel, never the initials themselves ("ii" is
            // the initials of 400 titles); after an acronym it is joined to it.
            if word.numeral.is_none() && text::acronym_candidate(&word.text) {
                let found = index.acronym(&word.text);
                acronym[i] = !found.is_empty();
                if let Some(t) = trace.as_mut() {
                    t.acronym = found.len();
                }
                reach[i] += found.len();
                mark_postings(&mut scratch, found, bit);
            }
            if let Some(joined) = word
                .joined
                .as_deref()
                .filter(|j| text::acronym_candidate(j))
            {
                let found = index.acronym(joined);
                acronym_joined[i] = !found.is_empty();
                if let Some(t) = trace.as_mut() {
                    t.acronym_joined = found.len();
                }
                reach[i] += found.len();
                mark_postings(&mut scratch, found, bit | (bit << 1));
            }
            // Join: "mega man" over "megaman", "x 5" over "x5".
            if let Some(joined) = &word.joined {
                if let Some(term) = index.term(joined) {
                    reach[i] += index.postings[term as usize].len();
                    certain[i] += index.postings[term as usize].len();
                    if let Some(t) = trace.as_mut() {
                        t.joined = index.postings[term as usize].len();
                    }
                    mark_postings(
                        &mut scratch,
                        &index.postings[term as usize],
                        bit | (bit << 1),
                    );
                }
            }
            // A word that found nothing at all, in any form, within its typo
            // budget is tried with one more typo: "bayoenta" is two edits
            // from "bayonetta", one more than eight letters are allowed, and
            // lost, it left "2" to answer "bayoenta 2" with every sequel in
            // the catalogue. Only then, so a query whose words are found
            // pays nothing. A four-letter word, allowed no typo while it
            // has an answer, gets one when it has none ("mrio").
            let four = word.chars.len() == 4 && word.chars.iter().all(|c| c.is_alphabetic());
            if reach[i] == 0 && (word.budget > 0 || four) && word.budget < MAX_TYPOS {
                let wider = word.budget + 1;
                let typos = index
                    .fuzzy
                    .within(&word.chars, wider, !options.typo_first_letter);
                for (term, _) in &typos {
                    reach[i] += index.postings[*term as usize].len();
                    mark_postings(&mut scratch, &index.postings[*term as usize], bit);
                }
                if !typos.is_empty() {
                    widened[i] = Some(wider);
                }
                if let Some(t) = trace.as_mut() {
                    t.typo_terms += typos.len();
                    t.typo_budget = wider;
                }
            }
            if let Some(t) = trace {
                traces.push(t);
            }
        }

        for (t, (c, r)) in traces.iter_mut().zip(certain.iter().zip(&reach)) {
            t.certain = *c;
            t.reach = *r;
        }
        // The whole query as one key: joined, or with its numerals switched.
        let mut keyed_titles = 0;
        let mut keyed = |titles: &[u32], scratch: &mut Scratch| {
            keyed_titles += titles.len();
            for title in titles {
                scratch.mark(index.titles[*title as usize].doc, full, true);
            }
        };
        keyed(index.compact_equal(&analysis.compact), &mut scratch);
        if analysis.sequence_key != analysis.compact {
            keyed(index.compact_equal(&analysis.sequence_key), &mut scratch);
            keyed(index.sequence_equal(&analysis.sequence_key), &mut scratch);
        } else if !analysis.numbers.is_empty() {
            keyed(index.sequence_equal(&analysis.sequence_key), &mut scratch);
        }
        let mut compact_prefixed_titles = 0;
        if analysis.compact.chars().count() >= 4 {
            let prefixed = index.compact_prefixed(&analysis.compact);
            if prefixed.len() <= COMPACT_PREFIX_TITLES {
                compact_prefixed_titles = prefixed.len();
                for title in prefixed {
                    scratch.mark(index.titles[*title as usize].doc, full, false);
                }
            }
        }

        for (i, word) in words.iter_mut().enumerate() {
            word.acronym = acronym[i];
            word.acronym_joined = acronym_joined[i];
            word.known = index.term(&word.text).is_some();
            if let Some(wider) = widened[i] {
                word.budget = wider;
            }
        }
        let words = &words[..];
        let candidates = scratch.touched.len();
        let retrieved = started.elapsed();
        let allowed = |doc: DocId| {
            let record = &index.docs[doc as usize];
            record.alive && (kinds.is_empty() || kinds.contains(&record.kind))
        };

        // Every word first; one missing only when that does not fill the page,
        // and then only documents with the most selective word: for "gta v",
        // the games with "gta", not every game with a "v" or a "5" in it.
        let need = options.offset + options.limit;
        let page = options.page.map_or(need, |page| page.min(need));
        let least = |counts: &[usize]| {
            counts
                .iter()
                .enumerate()
                .filter(|(_, r)| **r > 0)
                .min_by_key(|(_, r)| **r)
                .map(|(i, _)| 1u16 << i)
        };
        // A last word of letters may still be being typed. When it is also a
        // word of its own, it stands for that and for every word it can
        // become, so it is judged by their reach, not by its own short
        // form's: "em" in "pokemon em" is a word and the start of Emerald
        // and hundreds more; taken as itself it looks rarer than "pokemon",
        // and the games lacking a word would be the ones with "em" ("... em
        // Ação"). Judged so, a short common word is never the one required,
        // and a long one ("no straight") still is. One that is not a word
        // ("emera") is not judged, as before. A number or a code ("x5",
        // "23") is whole as typed.
        //
        // A number is never the required word: it says which sequel, not
        // which game, and "bayoenta 2" with "bayoenta" found nowhere would
        // otherwise list every game with a 2 (and score twenty thousand of
        // them). With no other word to require, no partial matches.
        let judged: Vec<usize> = (0..n)
            .map(|i| {
                let open = n >= 2
                    && words[i].last
                    && certain[i] > 0
                    && words[i].chars.iter().all(|c| c.is_alphabetic());
                if words[i].numeral.is_some() {
                    0
                } else if open {
                    reach[i]
                } else {
                    certain[i]
                }
            })
            .collect();
        let reach_of_words: Vec<usize> = (0..n)
            .map(|i| {
                if words[i].numeral.is_some() {
                    0
                } else {
                    reach[i]
                }
            })
            .collect();
        let selective: u16 = least(&judged)
            .or_else(|| least(&reach_of_words))
            .unwrap_or(0);
        // Each candidate with the typed words retrieval found in it.
        let mut pool: Vec<(DocId, u16)> = Vec::new();
        let mut short: Vec<(DocId, u16)> = Vec::new();
        for &doc in &scratch.touched {
            if !allowed(doc) {
                continue;
            }
            let mask = scratch.mask[doc as usize];
            if mask == full || scratch.key[doc as usize] {
                pool.push((doc, full));
            } else if n >= 2 && mask.count_ones() as usize + 1 >= n && mask & selective != 0 {
                short.push((doc, mask));
            }
        }
        let full_normal = pool
            .iter()
            .filter(|(d, _)| index.docs[*d as usize].visibility == Visibility::Normal)
            .count();
        let (complete, partial) = (pool.len(), short.len());
        let partial_used = full_normal < page;
        if partial_used {
            pool.extend(short);
        }
        drop(scratch);

        // Score best-first (documents are numbered by descending prior) and
        // skip a document once even a perfect text match could not lift it
        // above the page's last place: the idea of WAND and MaxScore, with
        // the prior as the part known before scoring.
        pool.sort_unstable();
        let weight = options.prior_weight.clamp(0.0, 1.0);
        // The best bucket this query can reach: with an open last word no
        // match is certain (rank.rs), one level below the maximum. Exact,
        // so it never skips a document that could make the page, and the
        // difference between skipping almost all of a two-letter query's
        // candidates and none of them.
        let open = words.last().is_some_and(|w| w.pending);
        // A document cannot score a word retrieval did not find in it: every
        // way a word matches (itself, its numeral twin, a prefix, a typo, a
        // split, a join, an acronym, the compact keys) is looked up the same
        // in both stages. So its words bound its bucket, as long as the
        // lookup was whole: the last word's prefixes all looked up, typos
        // looked up on any letter.
        let exact_masks = !prefix_cut && options.typo_first_letter;
        let last_bit = 1u16 << (n - 1).min(15);
        let ceiling = |mask: u16| {
            let (matched, open) = if exact_masks {
                // Uncertain only if it has the open word at all: one lacking
                // it is certain of the words it has.
                (mask.count_ones() as usize, open && mask & last_bit != 0)
            } else {
                (n, open)
            };
            rank::ceiling(matched.min(n), n, open) as f32 + (1.0 - weight)
        };
        let mut floor: std::collections::BinaryHeap<std::cmp::Reverse<Ordered>> =
            std::collections::BinaryHeap::new();
        let mut scored: Vec<(f32, DocId, TitleScore)> = Vec::with_capacity(pool.len().min(4096));
        let mut skipped_normal = 0usize;
        let mut skipped = 0usize;
        for &(doc, mask) in &pool {
            let record = &index.docs[doc as usize];
            if floor.len() >= need.max(1) && !options.exhaustive {
                let bound = (ceiling(mask) + weight * record.prior) / rank::BUCKETS;
                // Strictly below: a document that could tie the last place may
                // still win it on the tie-break (by id).
                if bound < floor.peek().map_or(0.0, |r| r.0 .0) {
                    skipped_normal += usize::from(record.visibility == Visibility::Normal);
                    skipped += 1;
                    continue;
                }
            }
            let best = best_title(index, doc, words, &analysis);
            if !best.is_match() {
                continue;
            }
            let score = best.score(record.prior, weight);
            // Only what will certainly be shown sets the bar.
            if record.visibility == Visibility::Normal || best.class.is_exact() {
                floor.push(std::cmp::Reverse(Ordered(score)));
                if floor.len() > need.max(1) {
                    floor.pop();
                }
            }
            scored.push((score, doc, best));
        }
        let scored_count = scored.len();

        // Visibility: exact-only documents on an exact name; fallback ones
        // while the normal ones do not fill the page.
        let normal = skipped_normal
            + scored
                .iter()
                .filter(|(_, d, s)| {
                    index.docs[*d as usize].visibility == Visibility::Normal && !s.class.is_exact()
                })
                .count();
        scored.retain(|(_, d, s)| match index.docs[*d as usize].visibility {
            Visibility::Normal => true,
            Visibility::Fallback => s.class.is_exact() || normal < page,
            Visibility::ExactOnly => s.class.is_exact(),
        });

        let mut ranked = scored;
        let total = ranked.len() + skipped_normal;
        let order = |a: &(f32, DocId, TitleScore), b: &(f32, DocId, TitleScore)| {
            b.0.total_cmp(&a.0).then_with(|| {
                index.docs[a.1 as usize]
                    .id
                    .cmp(&index.docs[b.1 as usize].id)
            })
        };
        if ranked.len() > need && need > 0 {
            ranked.select_nth_unstable_by(need - 1, order);
            ranked.truncate(need);
        }
        ranked.sort_unstable_by(order);
        let hits = ranked
            .into_iter()
            .skip(options.offset)
            .take(options.limit)
            .map(|(final_score, doc, s)| {
                let record = &index.docs[doc as usize];
                Hit {
                    id: record.id.to_string(),
                    score: final_score,
                    explain: options.explain.then(|| {
                        let (found, missing): (Vec<_>, Vec<_>) = words
                            .iter()
                            .enumerate()
                            .partition(|(i, _)| s.words & (1 << (*i).min(15)) != 0);
                        Explain {
                            class: s.class.name(),
                            bucket: s.bucket,
                            levels: s.levels(n),
                            source: s.source.name(),
                            weak: s.weak,
                            prior: record.prior,
                            prior_part: weight * record.prior / rank::BUCKETS,
                            title: index.title_text(s.title).to_string(),
                            matched_words: s.matched,
                            found: found.into_iter().map(|(_, w)| w.text.clone()).collect(),
                            missing: missing.into_iter().map(|(_, w)| w.text.clone()).collect(),
                            typos: s.typos,
                            unfinished: s.uncertain.saturating_sub(s.typos),
                            sequence: s.sequence.name(),
                        }
                    }),
                }
            })
            .collect();
        let finished = started.elapsed();
        let trace = options.trace.then(|| {
            Box::new(Trace {
                truncated: truncated.is_some(),
                folded: analysis.folded.clone(),
                compact: analysis.compact.clone(),
                sequence_key: analysis.sequence_key.clone(),
                numbers: analysis.numbers.clone(),
                words: traces,
                keyed_titles,
                compact_prefixed_titles,
                candidates,
                complete,
                partial,
                partial_used,
                required: (n >= 2 && selective != 0 && selective != full)
                    .then(|| words[selective.trailing_zeros() as usize].text.clone()),
                exact_bounds: exact_masks,
                scored: scored_count,
                skipped,
            })
        });
        SearchResult {
            hits,
            candidates,
            scored: scored_count,
            total,
            retrieval_us: retrieved.as_secs_f32() * 1e6,
            ranking_us: (finished - retrieved).as_secs_f32() * 1e6,
            trace,
        }
    })
}

/// A score ordered totally (f32 is not), for the page's floor.
struct Ordered(f32);
impl PartialEq for Ordered {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}
impl Eq for Ordered {}
impl PartialOrd for Ordered {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Ordered {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.total_cmp(&other.0)
    }
}

/// The document's best title for this query.
fn best_title(
    index: &Index,
    doc: DocId,
    words: &[QueryWord],
    analysis: &text::Analysis,
) -> TitleScore {
    // The names that matched, kept on the stack: most documents have a few.
    const KEEP: usize = 24;
    let mut best = TitleScore::none();
    let mut names = [TitleScore::none(); KEEP];
    let mut count = 0;
    let titles = index.doc_titles(doc);
    // The document's own title, against which an alternative name is told
    // apart from the title qualified.
    let mut own = rank::OwnTitle::new(index.title_text(titles.start));
    for title in titles {
        let record = index.titles[title as usize];
        let score = rank::score_title(
            index.title_text(title),
            record.role,
            title,
            words,
            analysis,
            &mut own,
        );
        if score.is_match() && count < KEEP {
            names[count] = score;
            count += 1;
        }
        if score.beats(&best) {
            best = score;
        }
    }
    if best.is_match() && (best.matched as usize) < words.len() && count > 1 {
        if let Some(across) = rank::across_names(&best, &names[..count], words.len()) {
            return across;
        }
    }
    best
}

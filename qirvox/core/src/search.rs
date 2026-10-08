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

/// Typed words considered; the rest of a long query is ignored.
pub const MAX_WORDS: usize = 10;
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

/// Where a word may be split into two indexed words: both halves of two or
/// more characters, or one character where letters meet digits ("x5").
fn split_points(word: &[char]) -> impl Iterator<Item = usize> + '_ {
    (1..word.len()).filter(move |&k| {
        let boundary = word[k - 1].is_ascii_digit() != word[k].is_ascii_digit();
        boundary || (k >= 2 && word.len() - k >= 2)
    })
}

pub fn search(index: &Index, query: &str, options: &SearchOptions) -> SearchResult {
    let started = std::time::Instant::now();
    let analysis = analyze(query);
    if analysis.compact.is_empty() || index.is_empty() {
        return SearchResult::default();
    }
    let words: Vec<QueryWord> = analysis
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

        for (i, word) in words.iter().enumerate() {
            let bit = 1u16 << i;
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
            if word.last && word.chars.len() >= 2 {
                terms.extend(index.terms_with_prefix(&word.text, PREFIX_TERMS));
            }
            if word.budget > 0 {
                terms.extend(
                    index
                        .fuzzy
                        .within(&word.chars, word.budget, !options.typo_first_letter)
                        .into_iter()
                        .map(|(t, _)| t),
                );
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
                        certain[i] += both.len();
                        for doc in &both {
                            scratch.mark(*doc, bit, false);
                        }
                    }
                }
            }
            // Join: "mega man" over "megaman", "x 5" over "x5".
            if let Some(joined) = &word.joined {
                if let Some(term) = index.term(joined) {
                    reach[i] += index.postings[term as usize].len();
                    certain[i] += index.postings[term as usize].len();
                    mark_postings(
                        &mut scratch,
                        &index.postings[term as usize],
                        bit | (bit << 1),
                    );
                }
            }
        }

        // The whole query as one key: joined, or with its numerals switched.
        let keyed = |titles: &[u32], scratch: &mut Scratch| {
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
        if analysis.compact.chars().count() >= 4 {
            let prefixed = index.compact_prefixed(&analysis.compact);
            if prefixed.len() <= COMPACT_PREFIX_TITLES {
                for title in prefixed {
                    scratch.mark(index.titles[*title as usize].doc, full, false);
                }
            }
        }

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
        let judged: Vec<usize> = (0..n)
            .map(|i| {
                let open = n >= 2
                    && words[i].last
                    && certain[i] > 0
                    && words[i].chars.iter().all(|c| c.is_alphabetic());
                if open {
                    reach[i]
                } else {
                    certain[i]
                }
            })
            .collect();
        let selective: u16 = least(&judged).or_else(|| least(&reach)).unwrap_or(full);
        let mut pool: Vec<DocId> = Vec::new();
        let mut short: Vec<DocId> = Vec::new();
        for &doc in &scratch.touched {
            if !allowed(doc) {
                continue;
            }
            let mask = scratch.mask[doc as usize];
            if mask == full || scratch.key[doc as usize] {
                pool.push(doc);
            } else if n >= 2 && mask.count_ones() as usize + 1 >= n && mask & selective != 0 {
                short.push(doc);
            }
        }
        let full_normal = pool
            .iter()
            .filter(|d| index.docs[**d as usize].visibility == Visibility::Normal)
            .count();
        if full_normal < need {
            pool.extend(short);
        }
        drop(scratch);

        // Score best-first (documents are numbered by descending prior) and
        // skip a document once even a perfect text match could not lift it
        // above the page's last place: the idea of WAND and MaxScore, with
        // the prior as the part known before scoring.
        pool.sort_unstable();
        let weight = options.prior_weight.clamp(0.0, 1.0);
        let ceiling = rank::MAX_BUCKET as f32 + (1.0 - weight);
        let mut floor: std::collections::BinaryHeap<std::cmp::Reverse<Ordered>> =
            std::collections::BinaryHeap::new();
        let mut scored: Vec<(f32, DocId, TitleScore)> = Vec::with_capacity(pool.len().min(4096));
        let mut skipped_normal = 0usize;
        for &doc in &pool {
            let record = &index.docs[doc as usize];
            if floor.len() >= need.max(1) {
                let bound = (ceiling + weight * record.prior) / rank::BUCKETS;
                if bound <= floor.peek().map_or(0.0, |r| r.0 .0) {
                    skipped_normal += usize::from(record.visibility == Visibility::Normal);
                    continue;
                }
            }
            let best = best_title(index, doc, &words, &analysis);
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
            Visibility::Fallback => s.class.is_exact() || normal < need,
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
        SearchResult {
            hits,
            candidates,
            scored: scored_count,
            total,
            retrieval_us: retrieved.as_secs_f32() * 1e6,
            ranking_us: (finished - retrieved).as_secs_f32() * 1e6,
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

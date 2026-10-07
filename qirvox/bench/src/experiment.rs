//! The typo-matching experiment (docs/qirvox/fuzzy-experiment.md).
//!
//! Question: given a typed word and an edit budget (1 for 5 to 8 letters, 2
//! from 9), which structure finds the indexed words within that many edits
//! fastest, with how much memory, and does it find all of them?
//!
//! Ground truth is the exhaustive scan over the terms of possible lengths
//! (exact by construction). Every other method is measured against it on the
//! same misspelt words: a sample of real terms, each given one random edit
//! (substitution, insertion, deletion or swap) with a fixed seed.
//!
//! Methods:
//! - scan: terms grouped by length, bounded edit distance (today's core).
//! - scan+sig: the same, after a 64-bit letter-set signature rules a term
//!   out when popcount(a ^ b) > 2 x budget (an edit changes at most two
//!   letters' presence). The user's hypothesis in its plainest form: a word
//!   turned into a number that bounds how far it can be.
//! - symspell: every term's deletions up to its budget in a hash map; the
//!   typed word's deletions looked up, candidates verified.
//! - bk-tree: a metric tree on Levenshtein distance.
//! - trigram: a padded-trigram index over the terms, count filtering
//!   (|shared| >= |grams| - 3 x budget), candidates verified. What pg_trgm
//!   does over whole titles.
//! - minhash: MinHash signatures of the padded trigram sets, banded LSH;
//!   the textbook form of "similar words get the same number".

use std::collections::HashMap;
use std::path::Path;
use std::time::{Duration, Instant};

use qirvox::text::distance_within;
use qirvox::Index;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn budget(len: usize) -> u8 {
    qirvox::text::typo_budget(len)
}

fn splitmix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E3779B97F4A7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
    z ^ (z >> 31)
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = splitmix(self.0);
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}

fn signature(word: &[char]) -> u64 {
    word.iter()
        .fold(0u64, |s, c| s | 1u64 << (splitmix(*c as u64) % 64))
}

fn trigrams(word: &[char]) -> Vec<u64> {
    let mut padded = vec!['\u{2}', '\u{2}'];
    padded.extend_from_slice(word);
    padded.push('\u{3}');
    padded.push('\u{3}');
    let mut out: Vec<u64> = padded
        .windows(3)
        .map(|w| ((w[0] as u64) << 42) | ((w[1] as u64) << 21) | w[2] as u64)
        .collect();
    out.sort_unstable();
    out.dedup();
    out
}

fn levenshtein(a: &[char], b: &[char]) -> usize {
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    let mut current = vec![0; b.len() + 1];
    for i in 1..=a.len() {
        current[0] = i;
        for j in 1..=b.len() {
            current[j] = (previous[j] + 1)
                .min(current[j - 1] + 1)
                .min(previous[j - 1] + usize::from(a[i - 1] != b[j - 1]));
        }
        std::mem::swap(&mut previous, &mut current);
    }
    previous[b.len()]
}

trait Method {
    fn name(&self) -> String;
    fn find(&self, word: &[char], budget: u8) -> Vec<u32>;
    fn bytes(&self) -> usize;
}

struct Terms {
    chars: Vec<Vec<char>>,
    by_length: Vec<Vec<u32>>,
}

impl Terms {
    fn verify(&self, word: &[char], budget: u8, id: u32) -> bool {
        matches!(distance_within(word, &self.chars[id as usize], budget), Some(d) if d > 0)
    }
}

struct Scan<'a> {
    terms: &'a Terms,
    signatures: Option<Vec<u64>>,
}

impl Method for Scan<'_> {
    fn name(&self) -> String {
        if self.signatures.is_some() {
            "scan+sig".into()
        } else {
            "scan".into()
        }
    }
    fn find(&self, word: &[char], budget: u8) -> Vec<u32> {
        let sig = signature(word);
        let mut out = Vec::new();
        let low = word.len().saturating_sub(budget as usize);
        let high = (word.len() + budget as usize).min(self.terms.by_length.len() - 1);
        for length in low..=high {
            for &id in &self.terms.by_length[length] {
                if let Some(signatures) = &self.signatures {
                    if (signatures[id as usize] ^ sig).count_ones() > 2 * budget as u32 {
                        continue;
                    }
                }
                if self.terms.verify(word, budget, id) {
                    out.push(id);
                }
            }
        }
        out
    }
    fn bytes(&self) -> usize {
        self.signatures.as_ref().map_or(0, |s| s.len() * 8)
    }
}

struct SymSpell<'a> {
    terms: &'a Terms,
    deletes: HashMap<u64, Vec<u32>>,
}

fn deletions(word: &[char], depth: u8, out: &mut Vec<u64>) {
    fn key(word: &[char]) -> u64 {
        word.iter().fold(0xcbf29ce484222325u64, |h, c| {
            (h ^ *c as u64).wrapping_mul(0x100000001b3)
        })
    }
    out.push(key(word));
    if depth == 0 || word.len() <= 1 {
        return;
    }
    for i in 0..word.len() {
        let mut shorter = word.to_vec();
        shorter.remove(i);
        deletions(&shorter, depth - 1, out);
    }
}

impl<'a> SymSpell<'a> {
    fn build(terms: &'a Terms) -> Self {
        let mut deletes: HashMap<u64, Vec<u32>> = HashMap::new();
        let mut keys = Vec::new();
        for (id, word) in terms.chars.iter().enumerate() {
            // A term must be reachable from typed words of any length its
            // budget covers, so it is indexed at the largest budget a word
            // within two characters of it could have.
            let depth = budget(word.len() + 2);
            keys.clear();
            deletions(word, depth, &mut keys);
            keys.sort_unstable();
            keys.dedup();
            for k in &keys {
                deletes.entry(*k).or_default().push(id as u32);
            }
        }
        SymSpell { terms, deletes }
    }
}

impl Method for SymSpell<'_> {
    fn name(&self) -> String {
        "symspell".into()
    }
    fn find(&self, word: &[char], budget: u8) -> Vec<u32> {
        let mut keys = Vec::new();
        deletions(word, budget, &mut keys);
        keys.sort_unstable();
        keys.dedup();
        let mut out = Vec::new();
        for k in keys {
            if let Some(ids) = self.deletes.get(&k) {
                out.extend(
                    ids.iter()
                        .copied()
                        .filter(|id| self.terms.verify(word, budget, *id)),
                );
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }
    fn bytes(&self) -> usize {
        self.deletes.capacity() * (8 + 24 + 8)
            + self
                .deletes
                .values()
                .map(|v| v.capacity() * 4)
                .sum::<usize>()
    }
}

struct BkTree<'a> {
    terms: &'a Terms,
    nodes: Vec<(u32, Vec<(u8, u32)>)>,
}

impl<'a> BkTree<'a> {
    fn build(terms: &'a Terms) -> Self {
        let mut tree = BkTree {
            terms,
            nodes: Vec::with_capacity(terms.chars.len()),
        };
        for id in 0..terms.chars.len() as u32 {
            if tree.nodes.is_empty() {
                tree.nodes.push((id, Vec::new()));
                continue;
            }
            let mut at = 0usize;
            loop {
                let d = levenshtein(
                    &terms.chars[tree.nodes[at].0 as usize],
                    &terms.chars[id as usize],
                )
                .min(255) as u8;
                if d == 0 {
                    break;
                }
                match tree.nodes[at].1.iter().find(|(e, _)| *e == d) {
                    Some((_, child)) => at = *child as usize,
                    None => {
                        let child = tree.nodes.len() as u32;
                        tree.nodes.push((id, Vec::new()));
                        tree.nodes[at].1.push((d, child));
                        break;
                    }
                }
            }
        }
        tree
    }
}

impl Method for BkTree<'_> {
    fn name(&self) -> String {
        "bk-tree".into()
    }
    fn find(&self, word: &[char], budget: u8) -> Vec<u32> {
        let mut out = Vec::new();
        let mut stack = vec![0usize];
        while let Some(at) = stack.pop() {
            let (id, children) = &self.nodes[at];
            let d = levenshtein(word, &self.terms.chars[*id as usize]);
            if d >= 1 && self.terms.verify(word, budget, *id) {
                out.push(*id);
            }
            for (edge, child) in children {
                if (*edge as usize).abs_diff(d) <= budget as usize {
                    stack.push(*child as usize);
                }
            }
        }
        out.sort_unstable();
        out
    }
    fn bytes(&self) -> usize {
        self.nodes.capacity() * 32 + self.nodes.iter().map(|n| n.1.capacity() * 8).sum::<usize>()
    }
}

struct Trigram<'a> {
    terms: &'a Terms,
    grams: HashMap<u64, Vec<u32>>,
    counts: Vec<u16>,
}

impl<'a> Trigram<'a> {
    fn build(terms: &'a Terms) -> Self {
        let mut grams: HashMap<u64, Vec<u32>> = HashMap::new();
        let mut counts = Vec::with_capacity(terms.chars.len());
        for (id, word) in terms.chars.iter().enumerate() {
            let g = trigrams(word);
            counts.push(g.len() as u16);
            for k in g {
                grams.entry(k).or_default().push(id as u32);
            }
        }
        Trigram {
            terms,
            grams,
            counts,
        }
    }
}

impl Method for Trigram<'_> {
    fn name(&self) -> String {
        "trigram".into()
    }
    fn find(&self, word: &[char], budget: u8) -> Vec<u32> {
        let grams = trigrams(word);
        let need = grams.len().saturating_sub(3 * budget as usize).max(1);
        let mut shared: HashMap<u32, u16> = HashMap::new();
        for g in &grams {
            if let Some(ids) = self.grams.get(g) {
                for id in ids {
                    *shared.entry(*id).or_default() += 1;
                }
            }
        }
        let mut out: Vec<u32> = shared
            .into_iter()
            .filter(|(id, n)| {
                let theirs = self.counts[*id as usize] as usize;
                *n as usize >= need.min(theirs.saturating_sub(3 * budget as usize).max(1))
            })
            .map(|(id, _)| id)
            .filter(|id| self.terms.verify(word, budget, *id))
            .collect();
        out.sort_unstable();
        out
    }
    fn bytes(&self) -> usize {
        self.grams.capacity() * (8 + 24 + 8)
            + self.grams.values().map(|v| v.capacity() * 4).sum::<usize>()
            + self.counts.len() * 2
    }
}

struct MinHash<'a> {
    terms: &'a Terms,
    bands: usize,
    rows: usize,
    tables: Vec<HashMap<u64, Vec<u32>>>,
}

impl<'a> MinHash<'a> {
    fn signature(&self, word: &[char]) -> Vec<u64> {
        let grams = trigrams(word);
        (0..self.bands * self.rows)
            .map(|seed| {
                grams
                    .iter()
                    .map(|g| splitmix(*g ^ splitmix(seed as u64 + 1)))
                    .min()
                    .unwrap_or(0)
            })
            .collect()
    }
    fn band_keys(&self, signature: &[u64]) -> Vec<u64> {
        signature
            .chunks(self.rows)
            .enumerate()
            .map(|(b, rows)| rows.iter().fold(b as u64, |h, r| splitmix(h ^ r)))
            .collect()
    }
    fn build(terms: &'a Terms, bands: usize, rows: usize) -> Self {
        let mut method = MinHash {
            terms,
            bands,
            rows,
            tables: vec![HashMap::new(); bands],
        };
        for (id, word) in terms.chars.iter().enumerate() {
            let keys = method.band_keys(&method.signature(word));
            for (b, k) in keys.into_iter().enumerate() {
                method.tables[b].entry(k).or_default().push(id as u32);
            }
        }
        method
    }
}

impl Method for MinHash<'_> {
    fn name(&self) -> String {
        format!("minhash b{}r{}", self.bands, self.rows)
    }
    fn find(&self, word: &[char], budget: u8) -> Vec<u32> {
        let keys = self.band_keys(&self.signature(word));
        let mut out = Vec::new();
        for (b, k) in keys.iter().enumerate() {
            if let Some(ids) = self.tables[b].get(k) {
                out.extend(
                    ids.iter()
                        .copied()
                        .filter(|id| self.terms.verify(word, budget, *id)),
                );
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }
    fn bytes(&self) -> usize {
        self.tables
            .iter()
            .map(|t| t.capacity() * 40 + t.values().map(|v| v.capacity() * 4).sum::<usize>())
            .sum()
    }
}

fn misspell(word: &[char], rng: &mut Rng) -> Vec<char> {
    let mut out = word.to_vec();
    let letters: Vec<char> = "abcdefghijklmnopqrstuvwxyz".chars().collect();
    match rng.below(4) {
        0 => {
            let i = rng.below(out.len());
            out[i] = letters[rng.below(26)];
        }
        1 => {
            let i = rng.below(out.len() + 1);
            out.insert(i, letters[rng.below(26)]);
        }
        2 => {
            let i = rng.below(out.len());
            out.remove(i);
        }
        _ => {
            let i = rng.below(out.len() - 1);
            out.swap(i, i + 1);
        }
    }
    out
}

pub fn run(path: &str) -> Result<()> {
    let index = Index::load(Path::new(path))?;
    let mut chars: Vec<Vec<char>> = Vec::new();
    let mut frequent = Vec::new();
    for (term, df) in index.vocabulary() {
        let c: Vec<char> = term.chars().collect();
        if df >= 3 && c.len() >= 5 && c.iter().all(|x| x.is_ascii_lowercase()) {
            frequent.push(chars.len());
        }
        chars.push(c);
    }
    let mut by_length: Vec<Vec<u32>> = Vec::new();
    for (id, c) in chars.iter().enumerate() {
        if by_length.len() <= c.len() {
            by_length.resize_with(c.len() + 1, Vec::new);
        }
        by_length[c.len()].push(id as u32);
    }
    let terms = Terms { chars, by_length };

    let mut rng = Rng(20261007);
    let mut queries = Vec::new();
    while queries.len() < 2000 {
        let source = frequent[rng.below(frequent.len())];
        let typed = misspell(&terms.chars[source], &mut rng);
        let b = budget(typed.len());
        if b > 0 && typed != terms.chars[source] {
            queries.push((typed, b, source as u32));
        }
    }

    let started = Instant::now();
    let signatures: Vec<u64> = terms.chars.iter().map(|c| signature(c)).collect();
    let signature_build = started.elapsed();
    let mut methods: Vec<(Box<dyn Method>, Duration)> = Vec::new();
    methods.push((
        Box::new(Scan {
            terms: &terms,
            signatures: None,
        }),
        Duration::ZERO,
    ));
    let started = Instant::now();
    let with_signatures: Box<dyn Method> = Box::new(Scan {
        terms: &terms,
        signatures: Some(signatures),
    });
    methods.push((with_signatures, signature_build + started.elapsed()));
    let started = Instant::now();
    let symspell: Box<dyn Method> = Box::new(SymSpell::build(&terms));
    methods.push((symspell, started.elapsed()));
    let started = Instant::now();
    let bk: Box<dyn Method> = Box::new(BkTree::build(&terms));
    methods.push((bk, started.elapsed()));
    let started = Instant::now();
    let trigram: Box<dyn Method> = Box::new(Trigram::build(&terms));
    methods.push((trigram, started.elapsed()));
    for (bands, rows) in [(8, 2), (16, 2), (32, 1)] {
        let started = Instant::now();
        let minhash: Box<dyn Method> = Box::new(MinHash::build(&terms, bands, rows));
        methods.push((minhash, started.elapsed()));
    }

    let truth: Vec<Vec<u32>> = queries
        .iter()
        .map(|(w, b, _)| methods[0].0.find(w, *b))
        .collect();
    let mut report = Vec::new();
    for (method, build) in &methods {
        let mut times = Vec::with_capacity(queries.len());
        let mut found = 0usize;
        let mut expected = 0usize;
        let mut original = 0usize;
        let mut returned = 0usize;
        for ((word, b, source), truth) in queries.iter().zip(&truth) {
            let started = Instant::now();
            let got = method.find(word, *b);
            times.push(started.elapsed());
            returned += got.len();
            expected += truth.len();
            found += truth.iter().filter(|t| got.contains(t)).count();
            if got.contains(source) {
                original += 1;
            }
        }
        times.sort();
        let at = |p: f64| {
            times[((times.len() as f64 * p) as usize).min(times.len() - 1)].as_secs_f64() * 1e3
        };
        report.push(serde_json::json!({
            "method": method.name(),
            "recall": found as f64 / expected.max(1) as f64,
            "original_found": original as f64 / queries.len() as f64,
            "results_per_query": returned as f64 / queries.len() as f64,
            "p50_ms": at(0.5),
            "p99_ms": at(0.99),
            "memory_mb": method.bytes() as f64 / 1048576.0,
            "build_ms": build.as_secs_f64() * 1e3,
        }));
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&serde_json::json!({
            "terms": terms.chars.len(),
            "queries": queries.len(),
            "seed": 20261007,
            "methods": report,
        }))?
    );
    Ok(())
}

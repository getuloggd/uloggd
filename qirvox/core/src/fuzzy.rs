//! Typo matching: which indexed words are within a few edits of a typed one.
//!
//! Terms are grouped by length in characters, and a typed word is compared
//! only with the lengths its edit budget can reach. Each term carries a
//! 64-bit signature, the set of its letters hashed into 64 bits: an edit
//! changes whether at most two letters are present, so two words more than
//! `budget` edits apart differ in more than 2 x budget bits, and most terms
//! are ruled out by one XOR and a popcount before the bounded edit distance
//! runs. The bound never rules out a true match.
//!
//! Chosen by the experiment in docs/qirvox/fuzzy-experiment.md, against the
//! plain scan, a deletion dictionary (SymSpell), a BK-tree, a trigram index
//! and MinHash LSH, over the catalogue's 160k terms and 2,000 misspellings:
//! the same exact recall as the scan in 1/16 to 1/19 of its time (two runs),
//! for 1.2 MB.
//! SymSpell was faster still but needed 341 MB; MinHash lost matches at
//! every setting cheaper than the scan. Incremental: a new term is appended
//! to its length's list.

use crate::index::TermId;
use crate::text::distance_within;

#[derive(Default)]
pub struct TermsByLength {
    /// (signature, term) by length in characters.
    lengths: Vec<Vec<(u64, TermId)>>,
    /// Every term's characters, one after another.
    chars: Vec<char>,
    /// Where each term's characters start in `chars` (indexed by term id).
    starts: Vec<u32>,
}

/// The letters of a word as a 64-bit set.
#[inline]
pub fn signature(word: &[char]) -> u64 {
    word.iter()
        .fold(0u64, |set, c| set | 1u64 << (mix(*c as u64) % 64))
}

#[inline]
fn mix(x: u64) -> u64 {
    let mut z = x.wrapping_add(0x9E3779B97F4A7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
    z ^ (z >> 31)
}

impl TermsByLength {
    /// Adds a term; ids arrive in order (0, 1, 2...).
    pub fn insert(&mut self, id: TermId, term: &str) {
        debug_assert_eq!(id as usize, self.starts.len());
        let start = self.chars.len();
        self.chars.extend(term.chars());
        let length = self.chars.len() - start;
        self.starts.push(start as u32);
        let sig = signature(&self.chars[start..]);
        if self.lengths.len() <= length {
            self.lengths.resize_with(length + 1, Vec::new);
        }
        self.lengths[length].push((sig, id));
    }

    pub fn chars(&self, id: TermId) -> &[char] {
        let start = self.starts[id as usize] as usize;
        let end = self
            .starts
            .get(id as usize + 1)
            .map_or(self.chars.len(), |s| *s as usize);
        &self.chars[start..end]
    }

    /// Terms within `budget` edits of `word`, other than the word itself,
    /// with their distance. `first_letter` keeps only terms that start with
    /// the same character (cheaper, misses a typo in the first letter).
    pub fn within(&self, word: &[char], budget: u8, first_letter: bool) -> Vec<(TermId, u8)> {
        let mut found = Vec::new();
        if budget == 0 || word.is_empty() || self.lengths.is_empty() {
            return found;
        }
        let sig = signature(word);
        let limit = 2 * budget as u32;
        let low = word.len().saturating_sub(budget as usize);
        let high = (word.len() + budget as usize).min(self.lengths.len() - 1);
        for length in low..=high {
            for &(term_sig, id) in &self.lengths[length] {
                if (term_sig ^ sig).count_ones() > limit {
                    continue;
                }
                let term = self.chars(id);
                if first_letter && term[0] != word[0] {
                    continue;
                }
                if let Some(distance) = distance_within(word, term, budget) {
                    if distance > 0 {
                        found.push((id, distance));
                    }
                }
            }
        }
        found
    }

    pub fn shrink(&mut self) {
        self.chars.shrink_to_fit();
        self.starts.shrink_to_fit();
        for list in &mut self.lengths {
            list.shrink_to_fit();
        }
    }

    pub fn heap_bytes(&self) -> usize {
        self.chars.capacity() * 4
            + self.starts.capacity() * 4
            + self
                .lengths
                .iter()
                .map(|l| l.capacity() * 16 + 24)
                .sum::<usize>()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chars(s: &str) -> Vec<char> {
        s.chars().collect()
    }

    #[test]
    fn signature_bound_never_rules_out_a_true_match() {
        // One edit of each kind changes at most two letters' presence.
        for (a, b) in [
            ("witcher", "witchr"),
            ("fantasy", "fantasi"),
            ("zelda", "zeldaa"),
            ("final", "fnial"),
        ] {
            let d = (signature(&chars(a)) ^ signature(&chars(b))).count_ones();
            assert!(d <= 2, "{a}/{b}: {d}");
        }
    }

    #[test]
    fn finds_terms_within_budget() {
        let mut terms = TermsByLength::default();
        for (i, t) in ["witcher", "witch", "pitcher", "zelda", "halo"]
            .iter()
            .enumerate()
        {
            terms.insert(i as TermId, t);
        }
        let mut found: Vec<TermId> = terms
            .within(&chars("witchr"), 1, false)
            .into_iter()
            .map(|(t, _)| t)
            .collect();
        found.sort();
        assert_eq!(found, [0, 1]);
        assert!(terms.within(&chars("zelda"), 1, false).is_empty());
        assert_eq!(terms.within(&chars("pitchr"), 1, true).len(), 1);
    }
}

//! Relevance: how well one title answers a query.
//!
//! Lexicographic, like Meilisearch's ranking rules (docs/qirvox/research.md):
//! strong evidence first, in buckets the prior can never cross, then weak
//! evidence blended with the prior inside a bucket.
//!
//! Bucket, compared in this order:
//!
//! 1. words: the share of typed words the document has (in any spelling:
//!    joined, split, numerals either way, a prefix for the last word, a typo).
//! 2. sequence: a typed number the title has, or no number typed; none in the
//!    title; a different one (Mega Man X4 for "mega man x5").
//! 3. unity: the words all in one name of the document (its title or an
//!    alternative name); gathered across names; or only in what qualifies a
//!    name rather than names it (another field, a series written before the
//!    title). "Pokémon" in Go Catch 'Em's alternative name and "em" in its
//!    title is not a name that reads "pokemon em"; "Pokémon Emerald" is.
//! 4. certainty: words typed in full and right, or one or two that are not
//!    (a typo, or a last word still being typed: "witchr" is as likely the
//!    start of WitchRider as The Witcher misspelt, so neither wins on it).
//!
//! Unity sits above certainty because gathering is not a spelling question:
//! a name the query reads as, its last word still being typed, is better
//! evidence than words found in different places.
//!
//! An alternative name is a name: "GTA V", "FFX" and "CS:GO" are what people
//! type, and they rank like titles (a little below, in the weak signals).
//! One that holds the whole title and more is the title qualified, not
//! another name: "Shin Megami Tensei: Persona 5" is "Persona 5" with its
//! series in front. Its extra words say what the game is related to, so a
//! match on them is a qualifier's, and "shin megami" finds the games titled
//! so before Persona 5 (qualifier_positions).
//!
//! Inside a bucket, the weak signals (exactly the title, how much of the
//! title the query accounts for, starting with it, words in order, words
//! typed in full) are blended with the prior. Weak in the sense Meilisearch
//! gives exactness, which it ranks after a custom sort: "zelda" is all of the
//! game "Zelda" and part of "The Legend of Zelda: A Link to the Past", but
//! both have the word, and the series is what is meant. A missing word, a
//! wrong sequel or a typo are strong: no prior passes them.
//!
//! The score is (bucket + blend) / BUCKETS, between 0 and 1, in the same
//! order as the ranking.

use crate::index::{TitleId, TitleRole};
use crate::text::{self, distance_within, numeral_value, same_word, typo_budget, Analysis};

/// The prior's share of the order inside a bucket; the rest is the weak
/// textual signals.
pub const PRIOR_WEIGHT: f32 = 0.6;

/// Buckets: 11 word shares x 3 sequence levels x 3 unity levels x 3
/// certainty levels.
pub const BUCKETS: f32 = 297.0;
/// The best bucket: every word, the right number, in one name, typed in full.
pub const MAX_BUCKET: u16 = 296;

/// Words of a document's own title kept to tell its other names apart
/// (qualifier_positions); titles are rarely longer.
const OWN_WORDS: usize = 32;

/// A document's own title as words, read only when an alternative name
/// matched (most never do) and then once, on the stack.
pub struct OwnTitle<'a> {
    text: &'a str,
    words: [&'a str; OWN_WORDS],
    len: usize,
    read: bool,
}

impl<'a> OwnTitle<'a> {
    pub fn new(text: &'a str) -> Self {
        OwnTitle {
            text,
            words: [""; OWN_WORDS],
            len: 0,
            read: false,
        }
    }

    fn words(&mut self) -> &[&'a str] {
        if !self.read {
            self.read = true;
            for word in text::words(self.text).take(OWN_WORDS) {
                self.words[self.len] = word;
                self.len += 1;
            }
        }
        &self.words[..self.len]
    }
}

/// An alias or another field is weaker evidence of exactness than the title.
const ALIAS_FACTOR: f32 = 0.85;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Class {
    None,
    Partial,
    AllWords,
    /// The query is the whole name's acronym ("ffx" for Final Fantasy X).
    /// As exact as the name typed joined, but not an exact name for
    /// visibility: initials can fit a title by chance.
    ExactAcronym,
    ExactSequence,
    ExactCompact,
    ExactName,
}

impl Class {
    pub fn is_exact(self) -> bool {
        matches!(
            self,
            Class::ExactName | Class::ExactCompact | Class::ExactSequence
        )
    }
    pub fn name(self) -> &'static str {
        match self {
            Class::None => "none",
            Class::Partial => "partial",
            Class::AllWords => "all words",
            Class::ExactAcronym => "exact acronym",
            Class::ExactSequence => "exact sequence",
            Class::ExactCompact => "exact compact",
            Class::ExactName => "exact name",
        }
    }
}

/// Where a document's best evidence was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// The document's own title.
    Title,
    /// One of its alternative names.
    Alias,
    /// Another searchable field (a description, a series): related, not a
    /// name of the document.
    Field,
    /// The words an alternative name adds to the whole title ("Shin Megami
    /// Tensei" in "Shin Megami Tensei: Persona 5"): what the game is related
    /// to, as a field would say.
    Qualifier,
    /// Words gathered from several names, or from a name and a qualifier.
    Across,
}

impl Source {
    pub fn of(role: TitleRole) -> Self {
        match role {
            TitleRole::Primary => Source::Title,
            TitleRole::Alias => Source::Alias,
            TitleRole::Field => Source::Field,
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Source::Title => "title",
            Source::Alias => "alias",
            Source::Field => "field",
            Source::Qualifier => "alias qualifier",
            Source::Across => "across names",
        }
    }
    /// Unity: one name; gathered; or only what qualifies a name.
    fn unity(self) -> u16 {
        match self {
            Source::Title | Source::Alias => 2,
            Source::Across => 1,
            Source::Field | Source::Qualifier => 0,
        }
    }
}

/// The positions of an alternative name that qualify the document's title
/// rather than name it, in the two shapes catalogues write a series in:
///
/// - the name holds every word of the title, in order, and more: the more
///   ("shin megami tensei" in "shin megami tensei persona 5", for the title
///   "persona 5");
/// - the name ends with the start of the title, with words before it: those
///   words ("shin megami tensei: persona 5", for the edition titled "persona
///   5: ultimate edition"). The start is two words of the title at least, or
///   all of a one-word title, so a shared first word is not a series.
///
/// None otherwise: "gta v" is another name for "grand theft auto v", and
/// "pokemon emerald" a shorter one for "pokemon emerald version".
fn qualifier_positions(name: &[&str], own: &[&str]) -> Option<u64> {
    if own.is_empty() || name.len() < 2 {
        return None;
    }
    // Positions past the mask's 64 count as the name's.
    let bit = |j: usize| if j < 64 { 1u64 << j } else { 0 };
    let span = |n: usize| (0..n).fold(0u64, |m, j| m | bit(j));
    if own.len() < name.len() {
        let mut title = 0u64;
        let mut at = 0;
        let mut whole = true;
        for word in own {
            match name[at..].iter().position(|w| w == word) {
                Some(found) => {
                    title |= bit(at + found);
                    at += found + 1;
                }
                None => {
                    whole = false;
                    break;
                }
            }
        }
        if whole {
            return Some(span(name.len()) & !title);
        }
    }
    let least = own.len().min(2);
    let start = (least..name.len())
        .rev()
        .find(|&k| k <= own.len() && name[name.len() - k..] == own[..k])?;
    Some(span(name.len() - start))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sequence {
    /// The query has no number.
    Unasked,
    Match,
    Missing,
    Conflict,
}

impl Sequence {
    pub fn name(self) -> &'static str {
        match self {
            Sequence::Unasked => "",
            Sequence::Match => "match",
            Sequence::Missing => "missing",
            Sequence::Conflict => "conflict",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TitleScore {
    /// The strong evidence, 0 to MAX_BUCKET (higher is better).
    pub bucket: u16,
    /// The weak evidence, 0 to 1.
    pub weak: f32,
    pub class: Class,
    pub title: TitleId,
    pub matched: u8,
    pub typos: u8,
    pub sequence: Sequence,
    /// Which typed words this title has (bit i for word i).
    pub words: u16,
    /// Words matched uncertainly (a typo or an unfinished prefix).
    pub uncertain: u8,
    pub source: Source,
}

impl TitleScore {
    pub fn none() -> Self {
        TitleScore {
            bucket: 0,
            weak: 0.0,
            class: Class::None,
            title: 0,
            matched: 0,
            typos: 0,
            sequence: Sequence::Unasked,
            words: 0,
            uncertain: 0,
            source: Source::Field,
        }
    }

    pub fn is_match(&self) -> bool {
        self.class != Class::None
    }

    /// Better evidence: the bucket, then the weak signals.
    pub fn beats(&self, other: &TitleScore) -> bool {
        (self.bucket, self.weak) > (other.bucket, other.weak)
    }

    /// The final score: the bucket, then weak signals and prior blended.
    pub fn score(&self, prior: f32, prior_weight: f32) -> f32 {
        let w = prior_weight.clamp(0.0, 1.0);
        let blend = (1.0 - w) * self.weak + w * prior.clamp(0.0, 1.0);
        // Kept under 1 so a blend never reaches the next bucket.
        (self.bucket as f32 + blend.min(0.999)) / BUCKETS
    }
}

/// The strong evidence as one number, compared lexicographically: word
/// share, then sequence, unity and certainty (see the top of the file).
fn bucket(matched: usize, words: usize, sequence: Sequence, uncertain: u8, source: Source) -> u16 {
    let l = Levels::of(matched, words, sequence, uncertain, source);
    ((l.share * 3 + l.sequence) * 3 + l.unity) * 3 + l.certainty
}

/// The best bucket a document can reach with `matched` of `words` typed
/// words: the right number, one name, as certain as the query allows.
pub fn ceiling(matched: usize, words: usize, open: bool) -> u16 {
    bucket(
        matched,
        words,
        Sequence::Unasked,
        u8::from(open),
        Source::Title,
    )
}

/// The bucket's parts, for the bucket and for explaining it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Levels {
    /// Tenths of the typed words found, 0 to 10.
    pub share: u16,
    /// 2: the typed number, or none typed; 1: none in the title; 0: another.
    pub sequence: u16,
    /// 2: one name; 1: gathered across names; 0: only what qualifies one.
    pub unity: u16,
    /// 2: every word typed in full and right; 1: one is not; 0: more.
    pub certainty: u16,
}

impl Levels {
    fn of(matched: usize, words: usize, sequence: Sequence, uncertain: u8, source: Source) -> Self {
        Levels {
            share: ((10 * matched.min(words)) as f32 / words.max(1) as f32).round() as u16,
            sequence: match sequence {
                Sequence::Unasked | Sequence::Match => 2,
                Sequence::Missing => 1,
                Sequence::Conflict => 0,
            },
            unity: source.unity(),
            certainty: 2 - u16::from(uncertain.min(2)),
        }
    }
}

impl TitleScore {
    /// The parts of this score's bucket, for a query of `words` words.
    pub fn levels(&self, words: usize) -> Levels {
        Levels::of(
            self.matched as usize,
            words,
            self.sequence,
            self.uncertain,
            self.source,
        )
    }
}

/// A typed word, analysed once per query.
#[derive(Debug, Clone)]
pub struct QueryWord {
    pub text: String,
    pub chars: Vec<char>,
    pub numeral: Option<u32>,
    pub last: bool,
    /// This word and the next written together ("x" + "5").
    pub joined: Option<String>,
    /// Typos allowed (0 for a word with digits).
    pub budget: u8,
    /// The last word, letters and not a numeral, may still be being typed,
    /// at any length: "night" is as likely the start of "Nights" (Five
    /// Nights at Freddy's) as the word itself (Ultimate Custom Night), "map"
    /// the start of MapleStory as Map. A match on it, whole, as a prefix or
    /// with a typo, is uncertain alike, and trust decides between them;
    /// exactness still counts, in the weak signals. A sequel number or a
    /// code ("x5") is whole as typed.
    pub pending: bool,
    /// Pending and short (under five letters): no typo is guessed at, and
    /// two letters read as initials cost one level more.
    pub open: bool,
    /// Some name is abbreviated to this word (set by the search, from the
    /// index); only then is the word tried as an acronym.
    pub acronym: bool,
    /// The same, for this word and the next written together ("ff" + "7").
    pub acronym_joined: bool,
    /// The index has the word as typed (set by the search). Read as a typo
    /// of another, a pending word that is a word of its own is a weaker
    /// guess than read as typed or as the start of a longer one: "emerald"
    /// is not "Emeralt", while "witchr", no word, is "Witcher" misspelt as
    /// much as the start of "WitchRider".
    pub known: bool,
}

impl QueryWord {
    pub fn new(text: &str, last: bool, next: Option<&str>) -> Self {
        let chars: Vec<char> = text.chars().collect();
        // A word typed in full and followed by another may carry a typo
        // from four letters ("bloo strike"); the last word, still being
        // typed, only from five, as its prefixes already answer it. Measured
        // on the evaluation set: one typo at four letters everywhere fixed
        // as many queries as it broke, all broken ones a last word.
        let budget = if !chars.iter().all(|c| c.is_alphabetic()) {
            0
        } else if !last && chars.len() == 4 {
            1
        } else {
            typo_budget(chars.len())
        };
        let numeral = numeral_value(text);
        let pending = last && numeral.is_none() && chars.iter().all(|c| c.is_alphabetic());
        let open = pending && typo_budget(chars.len()) == 0;
        QueryWord {
            text: text.to_string(),
            numeral,
            pending,
            open,
            acronym: false,
            acronym_joined: false,
            known: false,
            last,
            joined: next.map(|n| format!("{text}{n}")),
            budget,
            chars,
        }
    }
}

/// How a typed word met the title.
#[derive(Clone, Copy)]
struct WordMatch {
    /// 1 for the word itself; less for a prefix or a typo.
    quality: f32,
    typos: u8,
    /// A strict prefix: the word may still be being typed.
    unfinished: bool,
    /// Title words it used (two for a split).
    first: usize,
    used: usize,
    /// Query words it used (two for a join).
    consumed: usize,
    /// Matched as an acronym of the name's words.
    acronym: bool,
}

fn match_word(
    query: &[crate::rank::QueryWord],
    i: usize,
    title: &[&str],
    used: &[bool],
) -> Option<WordMatch> {
    let word = &query[i];
    let mut best: Option<WordMatch> = None;
    let mut offer = |m: WordMatch| {
        if best.is_none_or(|b| m.quality > b.quality) {
            best = Some(m);
        }
    };
    let budget = word.budget;
    let joined = word.joined.as_deref();
    let mut buffer = ['\0'; 64];
    for (j, candidate) in title.iter().enumerate() {
        if used[j] {
            continue;
        }
        if same_word(&word.text, candidate) {
            offer(WordMatch {
                quality: 1.0,
                typos: 0,
                unfinished: false,
                first: j,
                used: 1,
                consumed: 1,
                acronym: false,
            });
            break;
        }
        // The same word in the other number ("night" for "Nights"): certain,
        // a little less exact than the word itself.
        if text::same_but_number(&word.text, candidate) {
            offer(WordMatch {
                quality: NUMBER_QUALITY,
                typos: 0,
                unfinished: false,
                first: j,
                used: 1,
                consumed: 1,
                acronym: false,
            });
            continue;
        }
        if let Some(joined) = joined {
            if joined == *candidate {
                offer(WordMatch {
                    quality: 1.0,
                    typos: 0,
                    unfinished: false,
                    first: j,
                    used: 1,
                    consumed: 2,
                    acronym: false,
                });
                continue;
            }
        }
        if let Some(next) = title.get(j + 1) {
            if !used[j + 1]
                && word.text.len() == candidate.len() + next.len()
                && word.text.starts_with(candidate)
                && word.text.ends_with(next)
            {
                offer(WordMatch {
                    quality: 1.0,
                    typos: 0,
                    unfinished: false,
                    first: j,
                    used: 2,
                    consumed: 1,
                    acronym: false,
                });
                continue;
            }
        }
        // A last word may be a prefix, but not one digit: a sequel number
        // typed is whole ("2" is not "2077"), as retrieval reads it.
        let one_digit = word.chars.len() == 1 && word.chars[0].is_ascii_digit();
        if word.last && !one_digit && candidate.starts_with(word.text.as_str()) {
            let ratio = word.chars.len() as f32 / candidate.chars().count() as f32;
            offer(WordMatch {
                quality: 0.85 + 0.12 * ratio,
                typos: 0,
                unfinished: true,
                first: j,
                used: 1,
                consumed: 1,
                acronym: false,
            });
            continue;
        }
        if budget > 0 && candidate.len() <= 4 * buffer.len() {
            let mut length = 0;
            for c in candidate.chars() {
                if length == buffer.len() {
                    break;
                }
                buffer[length] = c;
                length += 1;
            }
            if length.abs_diff(word.chars.len()) > budget as usize {
                continue;
            }
            if let Some(d) = distance_within(&word.chars, &buffer[..length], budget) {
                offer(WordMatch {
                    quality: 1.0 - 0.12 * d as f32,
                    typos: d,
                    unfinished: false,
                    first: j,
                    used: 1,
                    consumed: 1,
                    acronym: false,
                });
            }
        }
    }
    best
}

/// A typed word as an acronym of a run of the name's words ("gta" for
/// "grand theft auto"), when no word of the name answers it otherwise and
/// the index has the acronym at all. Certain, as a word typed in full is:
/// an abbreviation is how the game is named, not a guess; a little less
/// exact than the words themselves.
fn acronym_word(query: &[QueryWord], i: usize, folded: &str, used: &[bool]) -> Option<WordMatch> {
    let word = &query[i];
    if !word.acronym && !word.acronym_joined {
        return None;
    }
    if !word
        .chars
        .first()
        .is_some_and(|c| text::acronym_may_start(folded, *c))
    {
        return None;
    }
    let mut best: Option<WordMatch> = None;
    for (first, end, key) in text::acronyms(folded) {
        if end > used.len() || used[first..end].iter().any(|u| *u) {
            continue;
        }
        let consumed = if word.acronym_joined && word.joined.as_deref() == Some(key.as_str()) {
            2
        } else if word.acronym && key == word.text {
            1
        } else {
            continue;
        };
        if best.is_none_or(|b| {
            consumed > b.consumed || (consumed == b.consumed && end - first > b.used)
        }) {
            best = Some(WordMatch {
                quality: ACRONYM_QUALITY,
                typos: 0,
                unfinished: false,
                first,
                used: end - first,
                consumed,
                acronym: true,
            });
        }
    }
    best
}

/// How exact an acronym is against the words it stands for: below the
/// words typed (1.0), above a prefix (from 0.85).
const ACRONYM_QUALITY: f32 = 0.95;
/// How exact a word is in the other number ("night" for "nights"): just
/// below the word itself, above an acronym, a prefix or a typo.
const NUMBER_QUALITY: f32 = 0.97;

/// Scores one title. `folded` is the title as indexed; `own` is the
/// document's own title, to tell an alternative name from the title
/// qualified (qualifier_positions).
pub fn score_title(
    folded: &str,
    role: TitleRole,
    title: TitleId,
    query: &[QueryWord],
    analysis: &Analysis,
    own: &mut OwnTitle,
) -> TitleScore {
    let words: Vec<&str> = text::words(folded).collect();
    let source = Source::of(role);
    let factor = if role == TitleRole::Primary {
        1.0
    } else {
        ALIAS_FACTOR
    };
    let sequence = if analysis.numbers.is_empty() {
        Sequence::Unasked
    } else {
        let title_numbers = text::numbers(words.iter().copied());
        if analysis.numbers.iter().all(|n| title_numbers.contains(n)) {
            Sequence::Match
        } else if title_numbers.is_empty() {
            Sequence::Missing
        } else {
            Sequence::Conflict
        }
    };
    // Exactly the title: every word, nothing else, all the weak evidence.
    // A whole name typed is certain, unless its last word may still be
    // being typed.
    let open = u8::from(query.last().is_some_and(|w| w.pending));
    let exact = |class: Class, weak: f32| TitleScore {
        bucket: bucket(query.len(), query.len(), sequence, open, source),
        weak: weak * factor,
        class,
        title,
        matched: query.len() as u8,
        typos: 0,
        sequence,
        words: all_words(query.len()),
        uncertain: open,
        source,
    };

    if words.len() == analysis.words.len()
        && words
            .iter()
            .zip(&analysis.words)
            .all(|(t, q)| same_word(q, t))
    {
        return exact(Class::ExactName, 1.0);
    }
    if text::compact_chars(folded).eq(analysis.compact.chars()) {
        return exact(Class::ExactCompact, 0.97);
    }
    if text::sequence_chars(folded).eq(analysis.sequence_key.chars()) {
        return exact(Class::ExactSequence, 0.95);
    }
    // The whole name abbreviated: "ffx" is Final Fantasy X, while Final
    // Fantasy XV only starts with it; "ff7" is Final Fantasy VII, and only
    // the start of Final Fantasy VII Remake's "ff7r". Looked at only when the
    // whole query could be one acronym (a word that is some name's acronym,
    // and at most a numeral after it) with no fewer characters than this
    // name has words, and the name could start with it.
    let typed = analysis.compact.chars().count();
    if query.len() <= 2
        && typed <= text::ACRONYM_MAX
        && (query[0].acronym || query[0].acronym_joined)
        && words.len() >= 2
        && words.iter().filter(|w| **w != "s").count() <= typed
        && analysis
            .compact
            .chars()
            .next()
            .is_some_and(|c| text::acronym_may_start(folded, c))
        && text::acronyms(folded).iter().any(|(first, end, key)| {
            *first == 0
                && *end == words.len()
                && (*key == analysis.compact || *key == analysis.sequence_key)
        })
    {
        let mut score = exact(Class::ExactAcronym, 0.97);
        // Two letters as initials are a second guess (see the alignment).
        if query.last().is_some_and(|w| w.open) && typed == 2 {
            score.uncertain += 1;
            score.bucket -= 1;
        }
        return score;
    }

    // Align the typed words with the title's, left to right.
    let mut used = vec![false; words.len()];
    let mut matched = 0usize;
    let mut quality = 0.0f32;
    let mut typos = 0u8;
    let mut unfinished = 0u8;
    let mut in_order = true;
    let mut last_position: Option<usize> = None;
    let mut starts = false;
    let mut mask = 0u16;
    let mut positions = 0u64;
    let mut i = 0;
    while i < query.len() {
        let found =
            match_word(query, i, &words, &used).or_else(|| acronym_word(query, i, folded, &used));
        match found {
            Some(m) => {
                for flag in used.iter_mut().skip(m.first).take(m.used) {
                    *flag = true;
                }
                // Which of the name's words matched, for qualifier_positions.
                for j in m.first..(m.first + m.used).min(64) {
                    positions |= 1 << j;
                }
                if i == 0 && m.first == 0 {
                    starts = true;
                }
                if last_position.is_some_and(|p| m.first < p) {
                    in_order = false;
                }
                last_position = Some(m.first + m.used);
                matched += m.consumed;
                for k in i..i + m.consumed {
                    mask |= 1 << k.min(15);
                }
                quality += m.quality * m.consumed as f32;
                typos += m.typos;
                // A pending last word is uncertain however it matched. Two
                // letters read as an acronym are a second guess as well:
                // every word typed passes through two letters, and two
                // initials fit thousands of names, so "no" is first the start
                // of a word and then the initials of two. From three letters
                // an acronym is evidence ("gta", "cod"): measured on the
                // evaluation set, costing it there lost far more acronyms
                // than it gained prefixes (docs/qirvox/evaluation.md).
                let last = &query[i + m.consumed - 1];
                let pending_match = m.typos == 0 && last.pending;
                unfinished += u8::from(m.unfinished || pending_match)
                    + u8::from(pending_match && m.acronym && last.open && last.chars.len() == 2)
                    + u8::from(m.typos > 0 && last.pending && last.known);
                i += m.consumed;
            }
            None => i += 1,
        }
    }

    let total_chars: usize = words.iter().map(|w| w.chars().count()).sum();
    let used_chars: usize = words
        .iter()
        .zip(&used)
        .filter(|(_, u)| **u)
        .map(|(w, _)| w.chars().count())
        .sum();
    let mut coverage = used_chars as f32 / total_chars.max(1) as f32;
    let mut all = matched >= query.len();

    // Typed joined and cut short: "megaman" for "Mega Man X5", ending where
    // a title word ends, so "witchr" does not stand for "witch r...".
    let typed = &analysis.compact;
    let typed_chars = typed.chars().count();
    if !all
        && typed_chars >= 4
        && text::compact_chars(folded)
            .take(typed_chars)
            .eq(typed.chars())
    {
        let mut boundary = 0;
        let mut at_boundary = false;
        let mut covered = 0;
        for word in &words {
            boundary += word.len();
            covered += 1;
            if boundary == typed.len() {
                at_boundary = true;
                break;
            }
            if boundary > typed.len() {
                break;
            }
        }
        if at_boundary {
            // Typed joined, the last word may still be being typed too.
            if query.last().is_some_and(|w| w.pending) {
                unfinished = unfinished.max(1);
            }
            positions = (0..covered.min(64)).fold(0u64, |m, j| m | 1 << j);
            all = true;
            matched = query.len();
            mask = all_words(query.len());
            quality = query.len() as f32;
            starts = true;
            coverage = typed_chars as f32 / text::compact_chars(folded).count().max(1) as f32;
        }
    }

    if matched == 0 {
        return TitleScore::none();
    }
    // A qualifier's words say what the game relates to, not what it is
    // called: only them, a qualifier's evidence; with the title's words,
    // gathered from two places.
    // Worked out only for an alternative name that matched.
    let source = match (role == TitleRole::Alias)
        .then(|| qualifier_positions(&words, own.words()))
        .flatten()
    {
        Some(q) if positions & q != 0 && positions & !q == 0 => Source::Qualifier,
        Some(q) if positions & q != 0 => Source::Across,
        _ => source,
    };
    // How completely the matched words were typed (a prefix, a typo).
    let completeness = (quality / matched as f32).clamp(0.0, 1.0);
    let weak = 0.45 * coverage
        + if starts { 0.12 } else { 0.0 }
        + if in_order { 0.08 } else { 0.0 }
        + 0.25 * completeness;
    TitleScore {
        bucket: bucket(
            matched,
            query.len(),
            sequence,
            typos.saturating_add(unfinished),
            source,
        ),
        // Below an exact title's.
        weak: (weak * factor).clamp(0.0, 0.94),
        class: if all { Class::AllWords } else { Class::Partial },
        title,
        matched: matched.min(255) as u8,
        typos,
        sequence,
        words: mask,
        uncertain: typos.saturating_add(unfinished),
        source,
    }
}

fn all_words(n: usize) -> u16 {
    if n >= 16 {
        u16::MAX
    } else {
        (1u16 << n) - 1
    }
}

/// A document whose names each have some typed words but together have more
/// ("gta" in the alias "GTA SA", "san" in "Grand Theft Auto: San Andreas"):
/// the words count across names, as a search over all of a document's fields
/// does (Elasticsearch's cross_fields, the catalogue's search_vector), with
/// the exactness signals of the best name, discounted, since no one name
/// reads like the query. Second-class evidence (Source::Across): below any
/// one name with as many words, however it was typed.
pub fn across_names(best: &TitleScore, names: &[TitleScore], words: usize) -> Option<TitleScore> {
    let union = names.iter().fold(0u16, |m, s| m | s.words);
    let matched = union.count_ones() as usize;
    if matched <= best.matched as usize {
        return None;
    }
    let uncertain = names
        .iter()
        .filter(|s| s.words & !best.words != 0)
        .map(|s| s.uncertain)
        .max()
        .unwrap_or(0);
    let uncertain = uncertain.max(best.uncertain);
    let sequence = names.iter().map(|s| s.sequence).max_by_key(|s| match s {
        Sequence::Unasked | Sequence::Match => 2,
        Sequence::Missing => 1,
        Sequence::Conflict => 0,
    })?;
    Some(TitleScore {
        bucket: bucket(matched, words, sequence, uncertain, Source::Across),
        weak: best.weak * CROSS_FACTOR,
        class: if matched >= words {
            Class::AllWords
        } else {
            Class::Partial
        },
        title: best.title,
        matched: matched as u8,
        typos: best.typos,
        sequence,
        words: union,
        uncertain,
        source: Source::Across,
    })
}

/// Words gathered across names are weaker evidence than one name with them.
const CROSS_FACTOR: f32 = 0.7;

#[cfg(test)]
mod tests {
    use super::qualifier_positions;

    fn words(text: &str) -> Vec<&str> {
        text.split(' ').collect()
    }

    fn qualifier(name: &str, own: &str) -> Option<u64> {
        qualifier_positions(&words(name), &words(own))
    }

    #[test]
    fn a_series_before_the_whole_title_qualifies_it() {
        assert_eq!(
            qualifier("shin megami tensei persona 5", "persona 5"),
            Some(0b00111)
        );
    }

    #[test]
    fn a_series_before_the_start_of_an_edition_s_title_qualifies_it() {
        assert_eq!(
            qualifier("shin megami tensei persona 5", "persona 5 ultimate edition"),
            Some(0b00111)
        );
    }

    #[test]
    fn words_after_the_whole_title_qualify_it() {
        assert_eq!(
            qualifier("minecraft bedrock edition", "minecraft"),
            Some(0b110)
        );
    }

    #[test]
    fn another_name_is_a_name() {
        // Not the title's words: an abbreviation, a translation.
        assert_eq!(qualifier("gta v", "grand theft auto v"), None);
        assert_eq!(
            qualifier("pocket monsters emerald", "pokemon emerald version"),
            None
        );
        // Shorter than the title: the title with less.
        assert_eq!(
            qualifier("pokemon emerald", "pokemon emerald version"),
            None
        );
        // Only the first word shared: a series is not one word in common.
        assert_eq!(qualifier("ultra pokemon", "pokemon emerald version"), None);
        // The title itself.
        assert_eq!(qualifier("persona 5", "persona 5"), None);
    }
}

//! Text analysis: the one place that decides what a word is.
//!
//! The rules are the catalogue's (db/catalog/0000 and 0005), so a title
//! analysed here and the same title in PostgreSQL agree:
//!
//! - fold: compatibility decomposition, combining marks dropped, lower case
//!   ("Pokémon" -> "pokemon", full-width letters -> ASCII, "Ⅲ" -> "iii").
//! - words: runs of letters or digits in any script. Everything else
//!   separates, so "Counter-Strike" is two words and "我的世界" is one.
//! - compact: the words joined ("Mega Man X5" -> "megamanx5"), for a title
//!   typed joined, split or hyphenated.
//! - sequence: roman numerals II to XX, and a lone V or X, as digits ("Dark
//!   Souls III" -> "dark souls 3"); a lone I stays, it is usually a pronoun.
//! - numbers: what identifies a sequel ("Mega Man X5" -> {5}).

use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Lower case, no accents, compatibility forms flattened.
pub fn fold(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for c in input.nfkd() {
        if is_combining_mark(c) {
            continue;
        }
        // Letters NFKD keeps whole, which PostgreSQL's unaccent still folds.
        match c {
            'ß' => out.push_str("ss"),
            'æ' | 'Æ' => out.push_str("ae"),
            'œ' | 'Œ' => out.push_str("oe"),
            'ø' | 'Ø' => out.push('o'),
            'đ' | 'Đ' => out.push('d'),
            'ł' | 'Ł' => out.push('l'),
            'þ' | 'Þ' => out.push_str("th"),
            'ı' => out.push('i'),
            _ => out.extend(c.to_lowercase()),
        }
    }
    out
}

/// Whether a character belongs to a word.
#[inline]
pub fn is_word_char(c: char) -> bool {
    c.is_alphanumeric()
}

/// The words of folded text, in order.
pub fn words(folded: &str) -> impl Iterator<Item = &str> + Clone {
    folded
        .split(|c: char| !is_word_char(c))
        .filter(|w| !w.is_empty())
}

const ROMAN: [&str; 21] = [
    "", "", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv",
    "xv", "xvi", "xvii", "xviii", "xix", "xx",
];

/// The value of a whole word that is a roman sequence numeral (II to XX, V, X).
pub fn roman_value(word: &str) -> Option<u32> {
    if word.len() > 5 || !word.bytes().all(|b| matches!(b, b'i' | b'v' | b'x')) {
        return None;
    }
    ROMAN.iter().position(|r| *r == word).map(|n| n as u32)
}

/// The roman spelling of a sequence number, for 2 to 20.
pub fn roman_of(value: u32) -> Option<&'static str> {
    ROMAN.get(value as usize).copied().filter(|r| !r.is_empty())
}

const DIGITS: [&str; 21] = [
    "", "", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17",
    "18", "19", "20",
];

/// A word as it reads in a sequence: a roman numeral as its digits.
pub fn sequence_word(word: &str) -> &str {
    match roman_value(word) {
        Some(value) => DIGITS[value as usize],
        None => word,
    }
}

/// The sequence key of folded text as characters, without allocating.
pub fn sequence_chars(folded: &str) -> impl Iterator<Item = char> + '_ {
    words(folded).flat_map(|w| sequence_word(w).chars())
}

/// Whether two words name the same thing: equal, or the same sequence number
/// written in digits and in roman numerals ("3" and "iii").
pub fn same_word(a: &str, b: &str) -> bool {
    a == b || (numeral_value(a).is_some() && numeral_value(a) == numeral_value(b))
}

/// The number a whole word stands for, in digits or roman numerals.
pub fn numeral_value(word: &str) -> Option<u32> {
    if !word.is_empty() && word.len() <= 6 && word.bytes().all(|b| b.is_ascii_digit()) {
        return word.parse().ok();
    }
    roman_value(word)
}

/// The sequence numbers of a title: roman numerals and every run of digits,
/// including those attached to letters ("x5", "ff7"). Sorted, distinct.
pub fn numbers<'a>(words: impl Iterator<Item = &'a str>) -> Vec<u32> {
    let mut out = Vec::new();
    for word in words {
        if let Some(value) = roman_value(word) {
            out.push(value);
            continue;
        }
        let mut digits = 0u32;
        let mut length = 0;
        for c in word.chars().chain(std::iter::once(' ')) {
            if c.is_ascii_digit() {
                if length < 6 {
                    digits = digits * 10 + (c as u32 - '0' as u32);
                }
                length += 1;
            } else if length > 0 {
                if length <= 6 {
                    out.push(digits);
                }
                digits = 0;
                length = 0;
            }
        }
    }
    out.sort_unstable();
    out.dedup();
    out
}

/// The compact form of folded text, as characters (no allocation).
pub fn compact_chars(folded: &str) -> impl Iterator<Item = char> + '_ {
    folded.chars().filter(|c| is_word_char(*c))
}

/// The compact form of folded text.
pub fn compact(folded: &str) -> String {
    compact_chars(folded).collect()
}

/// The compact sequence key of folded text: words joined, numerals as digits.
pub fn sequence_key(folded: &str) -> String {
    let mut out = String::with_capacity(folded.len());
    for word in words(folded) {
        out.push_str(sequence_word(word));
    }
    out
}

/// Text analysed once, for a query or a title.
#[derive(Debug, Clone, Default)]
pub struct Analysis {
    pub folded: String,
    pub words: Vec<String>,
    pub compact: String,
    pub sequence_key: String,
    pub numbers: Vec<u32>,
}

pub fn analyze(text: &str) -> Analysis {
    let folded = fold(text);
    let words: Vec<String> = words(&folded).map(str::to_owned).collect();
    let compact = words.concat();
    let sequence_key = words.iter().map(|w| sequence_word(w)).collect();
    let numbers = numbers(words.iter().map(String::as_str));
    Analysis {
        folded,
        words,
        compact,
        sequence_key,
        numbers,
    }
}

/// Edit distance between two short words, counting a swap of neighbours as
/// one edit (optimal string alignment), or None when it exceeds `max`.
pub fn distance_within(a: &[char], b: &[char], max: u8) -> Option<u8> {
    let max = max as usize;
    if a.len().abs_diff(b.len()) > max {
        return None;
    }
    if a.len() > 63 || b.len() > 63 {
        return (a == b).then_some(0);
    }
    // Three rows of the dynamic programme, enough for transpositions.
    let width = b.len() + 1;
    let mut before = [0usize; 64];
    let mut previous = [0usize; 64];
    let mut current = [0usize; 64];
    for (j, cell) in previous.iter_mut().enumerate().take(width) {
        *cell = j;
    }
    for i in 1..=a.len() {
        current[0] = i;
        let mut row_min = current[0];
        for j in 1..width {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut value = (previous[j] + 1)
                .min(current[j - 1] + 1)
                .min(previous[j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                value = value.min(before[j - 2] + 1);
            }
            current[j] = value;
            row_min = row_min.min(value);
        }
        if row_min > max {
            return None;
        }
        before[..width].copy_from_slice(&previous[..width]);
        previous[..width].copy_from_slice(&current[..width]);
    }
    let distance = previous[b.len()];
    (distance <= max).then_some(distance as u8)
}

/// How many typos a typed word may carry: none under five characters, one
/// from five, two from nine (the thresholds Meilisearch and Typesense default
/// to; below five, one edit reaches too many other words).
pub fn typo_budget(chars: usize) -> u8 {
    match chars {
        0..=4 => 0,
        5..=8 => 1,
        _ => 2,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_accents_case_and_width() {
        assert_eq!(fold("Pokémon"), "pokemon");
        assert_eq!(fold("ＦＩＮＡＬ　Ｆａｎｔａｓｙ"), "final fantasy");
        assert_eq!(fold("Straße"), "strasse");
        assert_eq!(fold("Ⅲ"), "iii");
        assert_eq!(fold("Æon Flux"), "aeon flux");
    }

    #[test]
    fn words_split_on_any_separator_and_keep_other_scripts() {
        assert_eq!(
            words("counter-strike: 2").collect::<Vec<_>>(),
            ["counter", "strike", "2"]
        );
        assert_eq!(words("zelda无双").collect::<Vec<_>>(), ["zelda无双"]);
        assert_eq!(words("  ").count(), 0);
    }

    #[test]
    fn compact_and_sequence_keys() {
        let a = analyze("Mega Man X5");
        assert_eq!(a.compact, "megamanx5");
        assert_eq!(a.sequence_key, "megamanx5");
        assert_eq!(a.numbers, [5]);
        let b = analyze("Dark Souls III");
        assert_eq!(b.compact, "darksoulsiii");
        assert_eq!(b.sequence_key, "darksouls3");
        assert_eq!(b.numbers, [3]);
        assert_eq!(analyze("Grand Theft Auto V").numbers, [5]);
        assert_eq!(analyze("Mega Man X").numbers, [10]);
        assert_eq!(analyze("I Am Bread").numbers, Vec::<u32>::new());
        assert_eq!(analyze("Cyberpunk 2077").numbers, [2077]);
        assert_eq!(analyze("FF7 & FFX-2").numbers, [2, 7]);
    }

    #[test]
    fn numerals_compare_across_spellings() {
        assert!(same_word("3", "iii"));
        assert!(same_word("v", "5"));
        assert!(!same_word("x", "5"));
        assert!(!same_word("i", "1"));
        assert_eq!(roman_of(7), Some("vii"));
        assert_eq!(roman_of(1), None);
    }

    #[test]
    fn distance_counts_swaps_as_one() {
        let w = |s: &str| s.chars().collect::<Vec<_>>();
        assert_eq!(distance_within(&w("witchr"), &w("witcher"), 1), Some(1));
        assert_eq!(distance_within(&w("fnial"), &w("final"), 1), Some(1));
        assert_eq!(distance_within(&w("fantasi"), &w("fantasy"), 1), Some(1));
        assert_eq!(distance_within(&w("zelda"), &w("halo"), 2), None);
        assert_eq!(distance_within(&w("pokemon"), &w("pokemon"), 0), Some(0));
    }
}

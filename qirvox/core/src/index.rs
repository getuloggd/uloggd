//! The index: every structure a search reads, all in memory.
//!
//! Sized for the domain (hundreds of thousands of short titles, not billions
//! of documents), so it keeps what Lucene and Tantivy would put in segments
//! and compressed files in plain arrays:
//!
//! - documents and their titles (own title, other fields, aliases), the
//!   folded text of every title in one string arena;
//! - a term dictionary (sorted, for exact and prefix lookups) with a postings
//!   list per term: the documents that have the word in any title;
//! - the terms grouped by length, for typo matching (see `fuzzy`);
//! - the titles sorted by compact key ("megamanx5") and, where it differs,
//!   by sequence key ("darksouls3"), for a title typed joined or with its
//!   numeral spelt the other way;
//! - the acronyms the titles are abbreviated to ("gta5", "botw"; see
//!   `text::acronyms`), each with the documents it stands for: apart from
//!   the term dictionary, so a derived acronym never passes for a word a
//!   title has.
//!
//! Updates are append-and-tombstone, like a Lucene segment: a changed
//! document is marked dead and added again at the end, so postings stay
//! sorted without moving. `rebuild` drops the dead (see `Engine`).

use std::collections::BTreeMap;

use std::hash::BuildHasher;

use rustc_hash::FxBuildHasher;

use crate::document::{Document, Visibility};
use crate::text::{self, compact_chars, fold, is_word_char, sequence_chars, words};

pub type DocId = u32;
pub type TermId = u32;
pub type TitleId = u32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TitleRole {
    /// The document's own title (its first field).
    Primary,
    /// Another searchable field.
    Field,
    Alias,
}

impl TitleRole {
    pub(crate) fn code(self) -> u8 {
        match self {
            TitleRole::Primary => 0,
            TitleRole::Field => 1,
            TitleRole::Alias => 2,
        }
    }
    pub(crate) fn from_code(code: u8) -> Option<Self> {
        [TitleRole::Primary, TitleRole::Field, TitleRole::Alias]
            .get(code as usize)
            .copied()
    }
}

#[derive(Debug, Clone)]
pub(crate) struct DocRecord {
    pub id: Box<str>,
    pub kind: u16,
    pub prior: f32,
    pub visibility: Visibility,
    pub first_title: TitleId,
    pub title_count: u16,
    pub alive: bool,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct TitleRecord {
    pub doc: DocId,
    pub start: u32,
    pub len: u32,
    pub role: TitleRole,
}

#[derive(Default)]
pub struct Index {
    pub(crate) docs: Vec<DocRecord>,
    pub(crate) ids: IdMap,
    pub(crate) kinds: Vec<Box<str>>,
    pub(crate) live: usize,

    pub(crate) text: String,
    pub(crate) titles: Vec<TitleRecord>,

    pub(crate) terms: BTreeMap<Box<str>, TermId>,
    pub(crate) term_text: Vec<Box<str>>,
    pub(crate) postings: Vec<Vec<DocId>>,
    pub(crate) fuzzy: crate::fuzzy::TermsByLength,

    pub(crate) by_compact: Vec<TitleId>,
    pub(crate) by_sequence: Vec<TitleId>,

    pub(crate) acronyms: rustc_hash::FxHashMap<Box<str>, Vec<DocId>>,
}

/// Why a document could not be added.
#[derive(Debug, Clone, PartialEq)]
pub struct IndexError(pub String);

impl std::fmt::Display for IndexError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for IndexError {}

/// Whether folded text has a sequence key different from its compact key.
fn has_numeral(folded: &str) -> bool {
    words(folded).any(|w| text::roman_value(w).is_some())
}

impl Index {
    pub fn new() -> Self {
        Self::default()
    }

    /// Builds an index from documents. Later documents with an id already
    /// seen replace earlier ones.
    ///
    /// Documents are numbered in descending prior (Lucene's index sorting),
    /// so postings and candidate lists come out roughly best-first and a
    /// search can stop scoring once nothing left could make the page.
    pub fn build(documents: impl IntoIterator<Item = Document>) -> Result<Self, IndexError> {
        let mut documents: Vec<Document> = documents.into_iter().collect();
        let mut seen = rustc_hash::FxHashSet::default();
        let mut keep = vec![false; documents.len()];
        for (i, document) in documents.iter().enumerate().rev() {
            keep[i] = seen.insert(document.id.clone());
        }
        let mut flags = keep.into_iter();
        documents.retain(|_| flags.next().unwrap_or(false));
        documents.sort_by(|a, b| b.rank.prior.total_cmp(&a.rank.prior));
        let mut index = Index::new();
        for document in &documents {
            index.add(document, false)?;
        }
        index.sort_keys();
        index.shrink();
        Ok(index)
    }

    /// Starts a build that takes documents one at a time (see `Builder`).
    pub fn builder() -> Builder {
        Builder {
            index: Index::new(),
        }
    }

    /// Renumbers the live documents by descending prior (ties keep their
    /// order) and drops the dead: what `build` gets by sorting its input,
    /// for an index filled in another order.
    fn renumber_by_prior(&mut self) {
        let mut order: Vec<DocId> = self.live_docs().collect();
        order.sort_by(|a, b| {
            self.docs[*b as usize]
                .prior
                .total_cmp(&self.docs[*a as usize].prior)
        });
        let mut renumber = vec![DocId::MAX; self.docs.len()];
        for (new, old) in order.iter().enumerate() {
            renumber[*old as usize] = new as DocId;
        }
        let mut docs = Vec::with_capacity(order.len());
        for old in &order {
            docs.push(self.docs[*old as usize].clone());
        }
        // Titles stay where they are in the arena; only their owner changes.
        // A dead document's titles keep DocId::MAX and leave the keys.
        for title in &mut self.titles {
            title.doc = renumber[title.doc as usize];
        }
        for list in self.postings.iter_mut().chain(self.acronyms.values_mut()) {
            list.retain_mut(|doc| {
                *doc = renumber[*doc as usize];
                *doc != DocId::MAX
            });
            list.sort_unstable();
        }
        self.acronyms.retain(|_, list| !list.is_empty());
        self.docs = docs;
        self.ids = IdMap::default();
        for doc in 0..self.docs.len() as DocId {
            self.ids.insert(&self.docs, doc);
        }
    }

    /// Gives back the room arrays kept for growth (up to half of each).
    fn shrink(&mut self) {
        self.docs.shrink_to_fit();
        self.ids.shrink(&self.docs);
        self.kinds.shrink_to_fit();
        self.text.shrink_to_fit();
        self.titles.shrink_to_fit();
        self.term_text.shrink_to_fit();
        for list in self.postings.iter_mut().chain(self.acronyms.values_mut()) {
            list.shrink_to_fit();
        }
        self.postings.shrink_to_fit();
        self.acronyms.shrink_to_fit();
        self.fuzzy.shrink();
        self.by_compact.shrink_to_fit();
        self.by_sequence.shrink_to_fit();
    }

    /// Documents that can be found.
    pub fn len(&self) -> usize {
        self.live
    }

    pub fn is_empty(&self) -> bool {
        self.live == 0
    }

    /// Share of stored documents that are dead (replaced or removed).
    pub fn dead_ratio(&self) -> f64 {
        if self.docs.is_empty() {
            0.0
        } else {
            1.0 - self.live as f64 / self.docs.len() as f64
        }
    }

    pub fn terms(&self) -> usize {
        self.term_text.len()
    }

    /// Every indexed word with the number of documents that have it.
    pub fn vocabulary(&self) -> impl Iterator<Item = (&str, usize)> {
        self.term_text
            .iter()
            .zip(&self.postings)
            .map(|(t, p)| (&**t, p.len()))
    }

    pub fn contains(&self, id: &str) -> bool {
        self.ids.get(&self.docs, id).is_some()
    }

    /// Adds or replaces a document, keeping every structure searchable.
    pub fn upsert(&mut self, document: &Document) -> Result<(), IndexError> {
        self.add(document, true)
    }

    /// Removes a document. Returns whether it was there.
    pub fn remove(&mut self, id: &str) -> bool {
        match self.ids.remove(&self.docs, id) {
            Some(doc) => {
                self.docs[doc as usize].alive = false;
                self.live -= 1;
                true
            }
            None => false,
        }
    }

    pub(crate) fn title_text(&self, title: TitleId) -> &str {
        let record = self.titles[title as usize];
        &self.text[record.start as usize..(record.start + record.len) as usize]
    }

    pub(crate) fn doc_titles(&self, doc: DocId) -> std::ops::Range<TitleId> {
        let record = &self.docs[doc as usize];
        record.first_title..record.first_title + record.title_count as u32
    }

    pub(crate) fn term(&self, word: &str) -> Option<TermId> {
        self.terms.get(word).copied()
    }

    /// The documents a name of which is abbreviated to `key`.
    pub(crate) fn acronym(&self, key: &str) -> &[DocId] {
        self.acronyms.get(key).map_or(&[], Vec::as_slice)
    }

    /// Terms starting with `prefix`, longest postings first, at most
    /// `limit`; and whether there were more.
    pub(crate) fn terms_with_prefix(&self, prefix: &str, limit: usize) -> (Vec<TermId>, bool) {
        let mut found: Vec<TermId> = self
            .terms
            .range::<str, _>((
                std::ops::Bound::Included(prefix),
                std::ops::Bound::Unbounded,
            ))
            .take_while(|(term, _)| term.starts_with(prefix))
            .map(|(_, id)| *id)
            .collect();
        let cut = found.len() > limit;
        if cut {
            found.sort_unstable_by_key(|id| std::cmp::Reverse(self.postings[*id as usize].len()));
            found.truncate(limit);
        }
        (found, cut)
    }

    fn intern_kind(&mut self, kind: &str) -> Result<u16, IndexError> {
        if let Some(found) = self.kinds.iter().position(|k| &**k == kind) {
            return Ok(found as u16);
        }
        if self.kinds.len() >= u16::MAX as usize {
            return Err(IndexError("too many document kinds".into()));
        }
        self.kinds.push(kind.into());
        Ok((self.kinds.len() - 1) as u16)
    }

    fn intern_term(&mut self, word: &str) -> TermId {
        if let Some(id) = self.terms.get(word) {
            return *id;
        }
        let id = self.term_text.len() as TermId;
        self.terms.insert(word.into(), id);
        self.term_text.push(word.into());
        self.postings.push(Vec::new());
        self.fuzzy.insert(id, word);
        id
    }

    fn add(&mut self, document: &Document, keep_sorted: bool) -> Result<(), IndexError> {
        document.validate().map_err(IndexError)?;
        if self.docs.len() >= DocId::MAX as usize - 1 {
            return Err(IndexError("the index is full".into()));
        }
        if let Some(previous) = self.ids.remove(&self.docs, document.id.as_str()) {
            self.docs[previous as usize].alive = false;
            self.live -= 1;
        }
        let kind = self.intern_kind(&document.kind)?;
        let doc = self.docs.len() as DocId;
        let first_title = self.titles.len() as TitleId;

        let mut count = 0u16;
        let mut seen: Vec<String> = Vec::new();
        let roles = document
            .fields
            .iter()
            .enumerate()
            .map(|(i, f)| {
                (
                    if i == 0 {
                        TitleRole::Primary
                    } else {
                        TitleRole::Field
                    },
                    f.text.as_str(),
                )
            })
            .chain(
                document
                    .aliases
                    .iter()
                    .map(|a| (TitleRole::Alias, a.as_str())),
            );
        for (role, raw) in roles {
            let folded = fold(raw);
            // A title of symbols only cannot be matched; the first name that
            // can stands in for it, so every document keeps a title.
            let role = if count == 0 {
                TitleRole::Primary
            } else if role == TitleRole::Primary {
                TitleRole::Field
            } else {
                role
            };
            // A title without a word cannot be matched; a repeated one adds
            // nothing (IGDB often lists the title again as an alias).
            if !folded.chars().any(is_word_char) || seen.contains(&folded) {
                continue;
            }
            if count == u16::MAX || folded.len() > 1024 {
                continue;
            }
            let title = self.titles.len() as TitleId;
            let start = self.text.len() as u32;
            self.text.push_str(&folded);
            self.titles.push(TitleRecord {
                doc,
                start,
                len: folded.len() as u32,
                role,
            });
            for word in words(&folded) {
                let term = self.intern_term(word);
                let list = &mut self.postings[term as usize];
                if list.last() != Some(&doc) {
                    list.push(doc);
                }
            }
            for (_, _, key) in text::acronyms(&folded) {
                let list = self.acronyms.entry(key.into_boxed_str()).or_default();
                if list.last() != Some(&doc) {
                    list.push(doc);
                }
            }
            if keep_sorted {
                self.insert_keys(title);
            }
            seen.push(folded);
            count += 1;
        }
        if count == 0 {
            // Nothing searchable: the document is replaced by nothing.
            return Ok(());
        }
        self.docs.push(DocRecord {
            id: document.id.as_str().into(),
            kind,
            prior: document.rank.prior,
            visibility: document.rank.visibility,
            first_title,
            title_count: count,
            alive: true,
        });
        self.ids.insert(&self.docs, doc);
        self.live += 1;
        Ok(())
    }

    fn compact_order(&self, a: TitleId, b: TitleId) -> std::cmp::Ordering {
        compact_chars(self.title_text(a)).cmp(compact_chars(self.title_text(b)))
    }

    fn sequence_order(&self, a: TitleId, b: TitleId) -> std::cmp::Ordering {
        sequence_chars(self.title_text(a)).cmp(sequence_chars(self.title_text(b)))
    }

    pub(crate) fn sort_keys(&mut self) {
        let owned = |t: &TitleId| self.titles[*t as usize].doc != DocId::MAX;
        let mut by_compact: Vec<TitleId> =
            (0..self.titles.len() as TitleId).filter(owned).collect();
        by_compact.sort_unstable_by(|a, b| self.compact_order(*a, *b));
        let mut by_sequence: Vec<TitleId> = (0..self.titles.len() as TitleId)
            .filter(owned)
            .filter(|t| has_numeral(self.title_text(*t)))
            .collect();
        by_sequence.sort_unstable_by(|a, b| self.sequence_order(*a, *b));
        self.by_compact = by_compact;
        self.by_sequence = by_sequence;
    }

    fn insert_keys(&mut self, title: TitleId) {
        let at = self
            .by_compact
            .partition_point(|t| self.compact_order(*t, title).is_lt());
        self.by_compact.insert(at, title);
        if has_numeral(self.title_text(title)) {
            let at = self
                .by_sequence
                .partition_point(|t| self.sequence_order(*t, title).is_lt());
            self.by_sequence.insert(at, title);
        }
    }

    /// Titles whose compact key starts with `prefix` (equal included).
    pub(crate) fn compact_prefixed(&self, prefix: &str) -> &[TitleId] {
        range_prefixed(&self.by_compact, prefix, |t| {
            compact_chars(self.title_text(t))
        })
    }

    /// Titles whose compact key is `key`.
    pub(crate) fn compact_equal(&self, key: &str) -> &[TitleId] {
        range_equal(&self.by_compact, key, |t| compact_chars(self.title_text(t)))
    }

    /// Titles with a numeral whose sequence key is `key`.
    pub(crate) fn sequence_equal(&self, key: &str) -> &[TitleId] {
        range_equal(&self.by_sequence, key, |t| {
            sequence_chars(self.title_text(t))
        })
    }

    /// Every live document, as the engine stores it, for a snapshot.
    pub(crate) fn live_docs(&self) -> impl Iterator<Item = DocId> + '_ {
        (0..self.docs.len() as DocId).filter(|d| self.docs[*d as usize].alive)
    }

    /// Bytes held by the index's own structures, approximately: what a
    /// process pays for it, short of allocator overhead.
    pub fn heap_bytes(&self) -> usize {
        self.memory().iter().map(|(_, bytes)| bytes).sum()
    }

    /// `heap_bytes` by structure.
    pub fn memory(&self) -> Vec<(&'static str, usize)> {
        use std::mem::size_of;
        let docs = self.docs.capacity() * size_of::<DocRecord>()
            + self.docs.iter().map(|d| d.id.len()).sum::<usize>();
        let ids = self.ids.heap_bytes();
        let titles = self.text.capacity() + self.titles.capacity() * size_of::<TitleRecord>();
        // A B-tree node holds up to 11 entries; count each entry with its
        // share of node overhead.
        let terms = self.terms.len() * (size_of::<(Box<str>, TermId)>() + 8)
            + self
                .term_text
                .iter()
                .map(|t| 2 * t.len() + size_of::<Box<str>>())
                .sum::<usize>();
        let postings = self
            .postings
            .iter()
            .map(|p| p.capacity() * 4 + size_of::<Vec<DocId>>())
            .sum::<usize>();
        let keys = (self.by_compact.capacity() + self.by_sequence.capacity()) * 4;
        // Each entry: the key's bytes and box, its list, and the table slot.
        let acronyms = self
            .acronyms
            .iter()
            .map(|(k, v)| {
                k.len() + v.capacity() * 4 + std::mem::size_of::<(Box<str>, Vec<DocId>)>() + 1
            })
            .sum::<usize>();
        vec![
            ("documents", docs),
            ("id map", ids),
            ("titles", titles),
            ("terms", terms),
            ("postings", postings),
            ("keys", keys),
            ("acronyms", acronyms),
            ("typo index", self.fuzzy.heap_bytes()),
        ]
    }
}

/// A build fed one document at a time, for sources too large to hold as
/// documents and an index at once (the indexer streams the catalogue).
///
/// Documents may arrive in any order (the indexer reads by id, the cheapest
/// scan): `finish` renumbers them by descending prior, as `Index::build`
/// does, so a search can stop scoring early either way. A later document
/// with an id already added replaces it; `finish` drops the replaced.
pub struct Builder {
    index: Index,
}

impl Builder {
    pub fn add(&mut self, document: &Document) -> Result<(), IndexError> {
        self.index.add(document, false)
    }

    /// Documents added so far, replacements counted once.
    pub fn len(&self) -> usize {
        self.index.len()
    }

    pub fn is_empty(&self) -> bool {
        self.index.is_empty()
    }

    pub fn finish(mut self) -> Index {
        self.index.renumber_by_prior();
        self.index.sort_keys();
        self.index.shrink();
        self.index
    }
}

/// External id to document, holding only document numbers: the ids
/// themselves stay in the document records, which the table hashes through.
#[derive(Default)]
pub(crate) struct IdMap {
    table: hashbrown::HashTable<DocId>,
}

fn hash_id(id: &str) -> u64 {
    FxBuildHasher.hash_one(id)
}

impl IdMap {
    pub(crate) fn get(&self, docs: &[DocRecord], id: &str) -> Option<DocId> {
        self.table
            .find(hash_id(id), |d| &*docs[*d as usize].id == id)
            .copied()
    }

    pub(crate) fn insert(&mut self, docs: &[DocRecord], doc: DocId) {
        let hash = hash_id(&docs[doc as usize].id);
        self.table
            .insert_unique(hash, doc, |d| hash_id(&docs[*d as usize].id));
    }

    pub(crate) fn remove(&mut self, docs: &[DocRecord], id: &str) -> Option<DocId> {
        match self
            .table
            .find_entry(hash_id(id), |d| &*docs[*d as usize].id == id)
        {
            Ok(entry) => Some(entry.remove().0),
            Err(_) => None,
        }
    }

    fn shrink(&mut self, docs: &[DocRecord]) {
        self.table.shrink_to_fit(|d| hash_id(&docs[*d as usize].id));
    }

    fn heap_bytes(&self) -> usize {
        self.table.capacity() * (std::mem::size_of::<DocId>() + 1)
    }
}

fn range_equal<'a, I: Iterator<Item = char>>(
    sorted: &'a [TitleId],
    key: &str,
    chars: impl Fn(TitleId) -> I,
) -> &'a [TitleId] {
    let start = sorted.partition_point(|t| chars(*t).cmp(key.chars()).is_lt());
    let end = start + sorted[start..].partition_point(|t| chars(*t).cmp(key.chars()).is_eq());
    &sorted[start..end]
}

fn range_prefixed<'a, I: Iterator<Item = char>>(
    sorted: &'a [TitleId],
    prefix: &str,
    chars: impl Fn(TitleId) -> I,
) -> &'a [TitleId] {
    let start = sorted.partition_point(|t| chars(*t).cmp(prefix.chars()).is_lt());
    let length = prefix.chars().count();
    let end =
        start + sorted[start..].partition_point(|t| chars(*t).take(length).eq(prefix.chars()));
    &sorted[start..end]
}

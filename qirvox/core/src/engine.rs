//! The engine: one index, searched concurrently, updated in place.
//!
//! Readers share a read lock and never wait for each other. Writers are
//! serialised by a separate mutex, so a rebuild (after a full reindex, or to
//! drop the dead documents updates leave behind) is built beside the live
//! index while searches go on, and swapped in under a write lock held only
//! for the swap.

use std::path::Path;
use std::sync::{Mutex, RwLock};

use crate::document::Document;
use crate::index::{Index, IndexError};
use crate::search::{search, SearchOptions, SearchResult};
use crate::storage::StorageError;

/// Rebuild once this share of stored documents is dead.
pub const COMPACT_AT: f64 = 0.25;

#[derive(Default)]
pub struct Engine {
    index: RwLock<Index>,
    writer: Mutex<()>,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Stats {
    pub documents: usize,
    pub terms: usize,
    pub dead_ratio: f64,
    pub heap_bytes: usize,
}

impl Engine {
    pub fn new(index: Index) -> Self {
        Engine {
            index: RwLock::new(index),
            writer: Mutex::new(()),
        }
    }

    pub fn build(documents: impl IntoIterator<Item = Document>) -> Result<Self, IndexError> {
        Ok(Engine::new(Index::build(documents)?))
    }

    pub fn open(path: &Path) -> Result<Self, StorageError> {
        Ok(Engine::new(Index::load(path)?))
    }

    pub fn search(&self, query: &str, options: &SearchOptions) -> SearchResult {
        let index = self.index.read().unwrap_or_else(|e| e.into_inner());
        search(&index, query, options)
    }

    /// Adds or replaces documents. Rebuilds when updates have left too many
    /// dead documents behind.
    pub fn upsert(&self, documents: &[Document]) -> Result<(), IndexError> {
        let _writer = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        {
            let mut index = self.index.write().unwrap_or_else(|e| e.into_inner());
            for document in documents {
                index.upsert(document)?;
            }
        }
        self.compact_if_needed()
    }

    /// Removes documents by id. Returns how many were there.
    pub fn remove(&self, ids: &[&str]) -> Result<usize, IndexError> {
        let _writer = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        let removed = {
            let mut index = self.index.write().unwrap_or_else(|e| e.into_inner());
            ids.iter().filter(|id| index.remove(id)).count()
        };
        self.compact_if_needed()?;
        Ok(removed)
    }

    /// Replaces every document: builds a new index beside the live one and
    /// swaps it in.
    pub fn replace_all(
        &self,
        documents: impl IntoIterator<Item = Document>,
    ) -> Result<(), IndexError> {
        let _writer = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        let fresh = Index::build(documents)?;
        *self.index.write().unwrap_or_else(|e| e.into_inner()) = fresh;
        Ok(())
    }

    /// Swaps in another index (a rebuild, a newer snapshot); searches running
    /// meanwhile finish on the old one, which is freed after them.
    pub fn replace_index(&self, index: Index) {
        let _writer = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        *self.index.write().unwrap_or_else(|e| e.into_inner()) = index;
    }

    /// Loads a snapshot beside the live index and swaps it in. On any error
    /// the live index stays as it was.
    pub fn reload(&self, path: &Path) -> Result<(), StorageError> {
        let fresh = Index::load(path)?;
        self.replace_index(fresh);
        Ok(())
    }

    /// Rebuilds without the dead documents. Call with the writer lock held.
    fn compact_if_needed(&self) -> Result<(), IndexError> {
        let fresh = {
            let index = self.index.read().unwrap_or_else(|e| e.into_inner());
            if index.dead_ratio() < COMPACT_AT {
                return Ok(());
            }
            Index::build(index.documents())?
        };
        *self.index.write().unwrap_or_else(|e| e.into_inner()) = fresh;
        Ok(())
    }

    pub fn save(&self, path: &Path) -> Result<u64, StorageError> {
        let _writer = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        self.index
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .save(path)
    }

    pub fn document(&self, id: &str) -> Option<Document> {
        self.index
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .document(id)
    }

    pub fn stats(&self) -> Stats {
        let index = self.index.read().unwrap_or_else(|e| e.into_inner());
        Stats {
            documents: index.len(),
            terms: index.terms(),
            dead_ratio: index.dead_ratio(),
            heap_bytes: index.heap_bytes(),
        }
    }
}

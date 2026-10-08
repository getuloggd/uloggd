//! Qirvox core: uloggd's search engine, without Node, HTTP or a database.
//!
//! Documents in (`Document`), ids and scores out (`Hit`). The source of
//! truth stays PostgreSQL: this is a projection of it, rebuildable at any
//! time, that answers a search without asking the database anything.
//! Adapters (Node-API, a server) wrap `Engine`; nothing here knows them.
//!
//! See docs/qirvox/ for the design and the measurements behind it.

pub mod document;
pub mod engine;
pub mod fuzzy;
pub mod index;
pub mod rank;
pub mod search;
pub mod storage;
pub mod text;

pub use document::{Document, Field, Rank, Visibility};
pub use engine::{Engine, Stats};
pub use index::{Builder, Index, IndexError};
pub use search::{search, Explain, Hit, SearchOptions, SearchResult};
pub use storage::StorageError;

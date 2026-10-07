//! Qirvox for Node.js: the core's Engine through Node-API.
//!
//! An adapter only. It converts between JavaScript values and the core's
//! types and decides on which thread a call runs; the search itself is
//! qirvox-core's, which knows nothing about Node. A server adapter would wrap
//! the same Engine the same way.
//!
//! `search` runs on the calling thread: a search takes well under a
//! millisecond, less than handing it to another thread costs. `searchAsync`
//! runs it on libuv's thread pool, for callers that would rather not block
//! the event loop at all. Writes (upsert, remove, save) take the engine's
//! writer lock; searches keep running meanwhile.
//!
//! Every export catches panics (`catch_unwind`, opt-in in napi-rs): a bug in
//! the engine becomes a JavaScript exception, not an abort of the worker.

use std::path::Path;
use std::sync::Arc;

use napi::bindgen_prelude::*;
use napi_derive::napi;
use qirvox::{Document, SearchOptions};

#[napi(object)]
pub struct SearchInput {
    pub limit: Option<u32>,
    pub offset: Option<u32>,
    pub kinds: Option<Vec<String>>,
    pub explain: Option<bool>,
}

#[napi(object)]
pub struct HitOutput {
    pub id: String,
    pub score: f64,
    /// The reasons for the score, as JSON, when asked for.
    pub explain: Option<String>,
}

#[napi(object)]
pub struct SearchOutput {
    pub hits: Vec<HitOutput>,
    pub total: u32,
    pub candidates: u32,
}

#[napi(object)]
pub struct StatsOutput {
    pub documents: u32,
    pub terms: u32,
    pub dead_ratio: f64,
    pub heap_bytes: f64,
}

fn options(input: Option<SearchInput>) -> SearchOptions {
    let mut options = SearchOptions::default();
    if let Some(input) = input {
        options.limit = input.limit.unwrap_or(12).clamp(1, 100) as usize;
        options.offset = input.offset.unwrap_or(0).min(10_000) as usize;
        options.kinds = input.kinds.unwrap_or_default();
        options.explain = input.explain.unwrap_or(false);
    }
    options
}

fn output(result: qirvox::SearchResult) -> SearchOutput {
    SearchOutput {
        hits: result
            .hits
            .into_iter()
            .map(|hit| HitOutput {
                id: hit.id,
                score: hit.score as f64,
                explain: hit
                    .explain
                    .map(|e| serde_json::to_string(&e).unwrap_or_default()),
            })
            .collect(),
        total: result.total as u32,
        candidates: result.candidates as u32,
    }
}

fn failure(error: impl std::fmt::Display) -> Error {
    Error::new(Status::GenericFailure, error.to_string())
}

#[napi]
pub struct Engine {
    inner: Arc<qirvox::Engine>,
}

#[napi]
impl Engine {
    /// Opens a snapshot written by `save` (or `qirvox build`).
    #[napi(factory, catch_unwind)]
    pub fn open(path: String) -> Result<Engine> {
        let inner = qirvox::Engine::open(Path::new(&path)).map_err(failure)?;
        Ok(Engine {
            inner: Arc::new(inner),
        })
    }

    /// Builds an engine from documents, one JSON object per line.
    #[napi(factory, catch_unwind)]
    pub fn from_documents_file(path: String) -> Result<Engine> {
        let text = std::fs::read_to_string(&path).map_err(failure)?;
        let mut documents = Vec::new();
        for line in text.lines().filter(|l| !l.trim().is_empty()) {
            documents.push(serde_json::from_str::<Document>(line).map_err(failure)?);
        }
        let inner = qirvox::Engine::build(documents).map_err(failure)?;
        Ok(Engine {
            inner: Arc::new(inner),
        })
    }

    #[napi(catch_unwind)]
    pub fn search(&self, query: String, input: Option<SearchInput>) -> SearchOutput {
        output(self.inner.search(&query, &options(input)))
    }

    /// The same search on libuv's thread pool.
    #[napi(catch_unwind, ts_return_type = "Promise<SearchOutput>")]
    pub fn search_async(&self, query: String, input: Option<SearchInput>) -> AsyncTask<SearchTask> {
        AsyncTask::new(SearchTask {
            engine: self.inner.clone(),
            query,
            options: options(input),
        })
    }

    /// Adds or replaces documents (plain objects in the document shape).
    #[napi(catch_unwind, ts_args_type = "documents: QirvoxDocument[]")]
    pub fn upsert(&self, documents: Vec<serde_json::Value>) -> Result<()> {
        let documents: Vec<Document> = documents
            .into_iter()
            .map(serde_json::from_value)
            .collect::<std::result::Result<_, _>>()
            .map_err(failure)?;
        self.inner.upsert(&documents).map_err(failure)
    }

    /// Removes documents by id; returns how many were there.
    #[napi(catch_unwind)]
    pub fn remove(&self, ids: Vec<String>) -> Result<u32> {
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        Ok(self.inner.remove(&ids).map_err(failure)? as u32)
    }

    /// Writes a snapshot; returns its size in bytes.
    #[napi(catch_unwind)]
    pub fn save(&self, path: String) -> Result<f64> {
        Ok(self.inner.save(Path::new(&path)).map_err(failure)? as f64)
    }

    #[napi(catch_unwind)]
    pub fn stats(&self) -> StatsOutput {
        let stats = self.inner.stats();
        StatsOutput {
            documents: stats.documents as u32,
            terms: stats.terms as u32,
            dead_ratio: stats.dead_ratio,
            heap_bytes: stats.heap_bytes as f64,
        }
    }
}

pub struct SearchTask {
    engine: Arc<qirvox::Engine>,
    query: String,
    options: SearchOptions,
}

impl Task for SearchTask {
    type Output = qirvox::SearchResult;
    type JsValue = SearchOutput;

    fn compute(&mut self) -> Result<Self::Output> {
        // On a libuv thread: a panic here becomes a rejected promise.
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            self.engine.search(&self.query, &self.options)
        }))
        .map_err(|_| Error::new(Status::GenericFailure, "qirvox: search panicked"))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(self::output(output))
    }
}

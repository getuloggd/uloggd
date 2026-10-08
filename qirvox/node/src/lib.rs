//! Qirvox for Node.js: the core's Engine through Node-API (napi-rs).
//!
//! An adapter only: it converts between JavaScript values and the core's
//! types and decides on which thread a call runs. Indexing, matching and
//! ranking are qirvox-core's, which knows nothing about Node; the HTTP
//! adapter (qirvox/server) wraps the same Engine.
//!
//! `search` runs on the calling thread: a search takes well under a
//! millisecond typically, less than handing it to another thread costs.
//! `searchAsync` runs it on libuv's thread pool. Writes (upsert, remove,
//! reload) take the engine's writer lock; searches keep running meanwhile.
//!
//! Every export catches panics (`catch_unwind` is opt-in in napi-rs): a bug
//! in the engine becomes a JavaScript exception, not an abort of the worker.
//! Error messages carry the core's text only: no paths, no backtraces.

use std::path::Path;
use std::sync::{Arc, RwLock};

use napi::bindgen_prelude::*;
use napi_derive::napi;
use qirvox::{Document, SearchOptions};

/// The most results one call may ask for: a catalogue page deep enough to
/// filter and paginate (100 pages of 24) with room to spare.
const MAX_LIMIT: u32 = 5000;

#[napi(object)]
pub struct SearchInput {
    pub limit: Option<u32>,
    pub offset: Option<u32>,
    pub kinds: Option<Vec<String>>,
    pub explain: Option<bool>,
    /// The page a person sees, when more results are asked for (core
    /// SearchOptions::page).
    pub page: Option<u32>,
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
    /// Matches that could be shown (approximate when scoring stopped early).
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

/// A searchable document (qirvox-core document.rs).
#[napi(object)]
pub struct QirvoxDocument {
    pub id: String,
    pub kind: String,
    /// Searchable text; the first is the document's own title.
    pub fields: Vec<QirvoxField>,
    pub aliases: Option<Vec<String>>,
    pub rank: Option<QirvoxRank>,
}

#[napi(object)]
pub struct QirvoxField {
    pub name: String,
    pub text: String,
}

#[napi(object)]
pub struct QirvoxRank {
    /// Trust before any text matches, 0 to 1.
    pub prior: Option<f64>,
    /// "normal", "fallback" or "exact_only".
    pub visibility: Option<String>,
}

fn options(input: Option<SearchInput>) -> SearchOptions {
    let mut options = SearchOptions::default();
    if let Some(input) = input {
        options.limit = input.limit.unwrap_or(12).clamp(1, MAX_LIMIT) as usize;
        options.offset = input.offset.unwrap_or(0).min(MAX_LIMIT) as usize;
        options.kinds = input.kinds.unwrap_or_default();
        options.explain = input.explain.unwrap_or(false);
        options.page = input.page.map(|page| page.clamp(1, MAX_LIMIT) as usize);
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
    Error::new(Status::GenericFailure, format!("qirvox: {error}"))
}

fn document(input: QirvoxDocument) -> Result<Document> {
    let visibility = match input
        .rank
        .as_ref()
        .and_then(|r| r.visibility.as_deref())
        .unwrap_or("normal")
    {
        "normal" => qirvox::Visibility::Normal,
        "fallback" => qirvox::Visibility::Fallback,
        "exact_only" => qirvox::Visibility::ExactOnly,
        other => return Err(failure(format!("unknown visibility {other:?}"))),
    };
    Ok(Document {
        id: input.id,
        kind: input.kind,
        fields: input
            .fields
            .into_iter()
            .map(|f| qirvox::Field {
                name: f.name,
                text: f.text,
            })
            .collect(),
        aliases: input.aliases.unwrap_or_default(),
        rank: qirvox::Rank {
            prior: input.rank.and_then(|r| r.prior).unwrap_or(0.0) as f32,
            visibility,
        },
    })
}

/// Builds an index from documents streamed in as NDJSON chunks.
#[napi]
pub struct IndexBuilder {
    inner: Option<qirvox::Builder>,
}

impl Default for IndexBuilder {
    fn default() -> Self {
        Self::new()
    }
}

#[napi]
impl IndexBuilder {
    #[napi(constructor)]
    pub fn new() -> Self {
        IndexBuilder {
            inner: Some(qirvox::Index::builder()),
        }
    }

    /// Adds the documents in `chunk`: whole lines of NDJSON, one document
    /// each, best first. Returns how many documents the builder holds.
    #[napi(catch_unwind)]
    pub fn push_ndjson(&mut self, chunk: Buffer) -> Result<u32> {
        let builder = self
            .inner
            .as_mut()
            .ok_or_else(|| failure("the builder is finished"))?;
        let text = std::str::from_utf8(&chunk).map_err(failure)?;
        for line in text.lines().filter(|l| !l.trim().is_empty()) {
            let document: Document = serde_json::from_str(line).map_err(failure)?;
            builder.add(&document).map_err(failure)?;
        }
        Ok(builder.len() as u32)
    }

    /// `finish` on libuv's thread pool: sorting the keys of a large index
    /// takes about a second, too long to hold the event loop.
    #[napi(catch_unwind, ts_return_type = "Promise<Engine>")]
    pub fn finish_async(&mut self) -> Result<AsyncTask<FinishTask>> {
        let builder = self
            .inner
            .take()
            .ok_or_else(|| failure("the builder is finished"))?;
        Ok(AsyncTask::new(FinishTask {
            builder: Some(builder),
        }))
    }

    /// The finished index, as an engine. The builder cannot be used after.
    #[napi(catch_unwind)]
    pub fn finish(&mut self) -> Result<Engine> {
        let builder = self
            .inner
            .take()
            .ok_or_else(|| failure("the builder is finished"))?;
        Ok(Engine::wrap(qirvox::Engine::new(builder.finish())))
    }
}

#[napi]
pub struct Engine {
    inner: RwLock<Option<Arc<qirvox::Engine>>>,
}

impl Engine {
    fn wrap(engine: qirvox::Engine) -> Self {
        Engine {
            inner: RwLock::new(Some(Arc::new(engine))),
        }
    }

    fn engine(&self) -> Result<Arc<qirvox::Engine>> {
        self.inner
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
            .ok_or_else(|| failure("the engine is closed"))
    }
}

#[napi]
impl Engine {
    /// Opens a snapshot written by `save` (or `qirvox build`). The snapshot
    /// is checked (format, version, checksum) before anything is built.
    #[napi(factory, catch_unwind)]
    pub fn open(path: String) -> Result<Engine> {
        Ok(Engine::wrap(
            qirvox::Engine::open(Path::new(&path)).map_err(failure)?,
        ))
    }

    /// `open` on libuv's thread pool: loading rebuilds the index, about a
    /// second for the catalogue, too long to hold the event loop.
    #[napi(catch_unwind, ts_return_type = "Promise<Engine>")]
    pub fn open_async(path: String) -> AsyncTask<OpenTask> {
        AsyncTask::new(OpenTask { path })
    }

    #[napi(catch_unwind)]
    pub fn search(&self, query: String, input: Option<SearchInput>) -> Result<SearchOutput> {
        Ok(output(self.engine()?.search(&query, &options(input))))
    }

    /// The same search on libuv's thread pool.
    #[napi(catch_unwind, ts_return_type = "Promise<SearchOutput>")]
    pub fn search_async(
        &self,
        query: String,
        input: Option<SearchInput>,
    ) -> Result<AsyncTask<SearchTask>> {
        Ok(AsyncTask::new(SearchTask {
            engine: self.engine()?,
            query,
            options: options(input),
        }))
    }

    /// Adds or replaces documents.
    #[napi(catch_unwind)]
    pub fn upsert(&self, documents: Vec<QirvoxDocument>) -> Result<()> {
        let documents = documents
            .into_iter()
            .map(document)
            .collect::<Result<Vec<_>>>()?;
        self.engine()?.upsert(&documents).map_err(failure)
    }

    /// Removes documents by id; returns how many were there.
    #[napi(catch_unwind)]
    pub fn remove(&self, ids: Vec<String>) -> Result<u32> {
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        Ok(self.engine()?.remove(&ids).map_err(failure)? as u32)
    }

    /// Writes a snapshot, atomically; returns its size in bytes.
    #[napi(catch_unwind)]
    pub fn save(&self, path: String) -> Result<f64> {
        Ok(self.engine()?.save(Path::new(&path)).map_err(failure)? as f64)
    }

    /// Replaces the index with a snapshot's. On any error the index stays.
    #[napi(catch_unwind)]
    pub fn reload(&self, path: String) -> Result<()> {
        self.engine()?.reload(Path::new(&path)).map_err(failure)
    }

    #[napi(catch_unwind)]
    pub fn stats(&self) -> Result<StatsOutput> {
        let stats = self.engine()?.stats();
        Ok(StatsOutput {
            documents: stats.documents as u32,
            terms: stats.terms as u32,
            dead_ratio: stats.dead_ratio,
            heap_bytes: stats.heap_bytes as f64,
        })
    }

    /// Frees the index now rather than when JavaScript collects this object.
    /// Searches already running finish first; later calls throw.
    #[napi(catch_unwind)]
    pub fn close(&self) {
        self.inner.write().unwrap_or_else(|e| e.into_inner()).take();
    }
}

pub struct OpenTask {
    path: String,
}

impl Task for OpenTask {
    type Output = qirvox::Engine;
    type JsValue = Engine;

    fn compute(&mut self) -> Result<Self::Output> {
        let path = self.path.clone();
        std::panic::catch_unwind(move || qirvox::Engine::open(Path::new(&path)))
            .map_err(|_| failure("open panicked"))?
            .map_err(failure)
    }

    fn resolve(&mut self, _env: Env, engine: Self::Output) -> Result<Self::JsValue> {
        Ok(Engine::wrap(engine))
    }
}

pub struct FinishTask {
    builder: Option<qirvox::Builder>,
}

impl Task for FinishTask {
    type Output = qirvox::Index;
    type JsValue = Engine;

    fn compute(&mut self) -> Result<Self::Output> {
        let builder = self
            .builder
            .take()
            .ok_or_else(|| failure("the builder is finished"))?;
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || builder.finish()))
            .map_err(|_| failure("finish panicked"))
    }

    fn resolve(&mut self, _env: Env, index: Self::Output) -> Result<Self::JsValue> {
        Ok(Engine::wrap(qirvox::Engine::new(index)))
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
        .map_err(|_| failure("search panicked"))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(self::output(output))
    }
}

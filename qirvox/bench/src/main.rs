//! qirvox: build, search and measure an index from the command line.
//!
//!   qirvox build <documents.ndjson> <index.qvx>
//!   qirvox search <index.qvx> <query> [--explain] [--limit N]
//!   qirvox explain <index.qvx> <query> [--limit N]             the whole pipeline
//!   qirvox topn <index.qvx> <queries.json> [--limit N]       JSON to stdout
//!   qirvox latency <index.qvx> <queries.json> [--runs N] [--threads T]
//!   qirvox update <index.qvx> <documents.ndjson> [--count N]
//!   qirvox fuzzy-experiment <index.qvx>
//!   qirvox eval <index.qvx> <cases.json> [--label L] [--out report.json]
//!   qirvox eval-compare <before.json> <after.json>
//!   qirvox verify-bound <index.qvx> <queries.json> [--limit N]
//!
//! Every number this prints is measured on the machine it runs on; nothing
//! here is a target or an estimate.

mod eval;
mod experiment;
mod explain;

use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::time::{Duration, Instant};

use qirvox::{Document, Engine, Index, SearchOptions};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let flag = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let result = match args.first().map(String::as_str) {
        Some("build") => build(&args[1], &args[2]),
        Some("search") => search(
            &args[1],
            &args[2],
            args.contains(&"--explain".into()),
            flag("--limit"),
            flag("--page"),
        ),
        Some("topn") => topn(&args[1], &args[2], flag("--limit")),
        Some("latency") => latency(&args[1], &args[2], flag("--runs"), flag("--threads")),
        Some("update") => update(&args[1], &args[2], flag("--count")),
        Some("fuzzy-experiment") => experiment::run(&args[1]),
        Some("explain") => explain::run(&args[1], &args[2], flag("--limit")),
        Some("eval") => eval::run(&args[1], &args[2], flag("--label"), flag("--out")),
        Some("eval-compare") => eval::compare(&args[1], &args[2]),
        Some("verify-bound") => verify_bound(&args[1], &args[2], flag("--limit")),
        _ => Err("usage: see the top of bench/src/main.rs".into()),
    };
    if let Err(error) = result {
        eprintln!("qirvox: {error}");
        std::process::exit(1);
    }
}

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub fn read_documents(path: &str) -> Result<Vec<Document>> {
    let mut documents = Vec::new();
    for line in BufReader::new(File::open(path)?).lines() {
        let line = line?;
        if !line.is_empty() {
            documents.push(serde_json::from_str(&line)?);
        }
    }
    Ok(documents)
}

fn rss_mb() -> f64 {
    memory_stats::memory_stats().map_or(0.0, |m| m.physical_mem as f64 / 1048576.0)
}

fn mb(bytes: usize) -> f64 {
    bytes as f64 / 1048576.0
}

fn build(input: &str, output: &str) -> Result<()> {
    let before = rss_mb();
    let started = Instant::now();
    let documents = read_documents(input)?;
    let parsed = started.elapsed();
    let count = documents.len();
    let started = Instant::now();
    let index = Index::build(documents)?;
    let built = started.elapsed();
    let rss_built = rss_mb();
    let started = Instant::now();
    let bytes = index.save(Path::new(output))?;
    let saved = started.elapsed();
    let heap = index.heap_bytes();
    let breakdown: serde_json::Map<String, serde_json::Value> = index
        .memory()
        .into_iter()
        .map(|(k, v)| (k.to_string(), serde_json::json!(mb(v))))
        .collect();
    drop(index);
    let started = Instant::now();
    let loaded = Index::load(Path::new(output))?;
    let load = started.elapsed();
    println!(
        "{}",
        serde_json::json!({
            "documents": count,
            "live": loaded.len(),
            "terms": loaded.terms(),
            "parse_json_ms": parsed.as_millis(),
            "build_ms": built.as_millis(),
            "save_ms": saved.as_millis(),
            "load_ms": load.as_millis(),
            "snapshot_mb": mb(bytes as usize),
            "index_heap_mb": mb(heap),
            "index_heap_by_structure_mb": breakdown,
            "rss_before_mb": before,
            "rss_after_build_mb": rss_built,
        })
    );
    Ok(())
}

fn open(path: &str) -> Result<Engine> {
    Ok(Engine::open(Path::new(path))?)
}

fn search(
    path: &str,
    query: &str,
    explain: bool,
    limit: Option<String>,
    page: Option<String>,
) -> Result<()> {
    let engine = open(path)?;
    let options = SearchOptions {
        limit: limit.map_or(Ok(10), |l| l.parse())?,
        page: page.map(|p| p.parse()).transpose()?,
        explain,
        ..SearchOptions::default()
    };
    let started = Instant::now();
    let result = engine.search(query, &options);
    let took = started.elapsed();
    for hit in &result.hits {
        let title = engine
            .document(&hit.id)
            .map(|d| d.fields[0].text.clone())
            .unwrap_or_default();
        match &hit.explain {
            Some(e) => println!(
                "{:>8} {:.4}  {}  [{} | bucket {} = share {} seq {} unity {} certainty {} | {} \"{}\" | found {:?} missing {:?} typos {} unfinished {} {} | weak {:.3} prior {:.3}]",
                hit.id,
                hit.score,
                title,
                e.class,
                e.bucket,
                e.levels.share,
                e.levels.sequence,
                e.levels.unity,
                e.levels.certainty,
                e.source,
                e.title,
                e.found,
                e.missing,
                e.typos,
                e.unfinished,
                e.sequence,
                e.weak,
                e.prior
            ),
            None => println!("{:>8} {:.3}  {}", hit.id, hit.score, title),
        }
    }
    println!(
        "{} candidates, {} scored, {} matches, {:.3} ms",
        result.candidates,
        result.scored,
        result.total,
        took.as_secs_f64() * 1e3
    );
    Ok(())
}

fn read_queries(path: &str) -> Result<Vec<String>> {
    Ok(serde_json::from_reader(File::open(path)?)?)
}

fn topn(path: &str, queries: &str, limit: Option<String>) -> Result<()> {
    let engine = open(path)?;
    let options = SearchOptions {
        limit: limit.map_or(Ok(12), |l| l.parse())?,
        explain: true,
        ..SearchOptions::default()
    };
    let mut out = serde_json::Map::new();
    for query in read_queries(queries)? {
        let result = engine.search(&query, &options);
        out.insert(query, serde_json::to_value(&result)?);
    }
    println!("{}", serde_json::Value::Object(out));
    Ok(())
}

/// Searches every query twice, skipping as in production and scoring every
/// candidate, and fails on any page that differs: the skipping must be exact.
fn verify_bound(path: &str, queries: &str, limit: Option<String>) -> Result<()> {
    let engine = open(path)?;
    let limit = limit.map_or(Ok(10), |l| l.parse())?;
    let (mut differ, mut quick, mut full) = (0usize, 0usize, 0usize);
    let queries = read_queries(queries)?;
    for query in &queries {
        let options = SearchOptions {
            limit,
            ..SearchOptions::default()
        };
        let a = engine.search(query, &options);
        let b = engine.search(
            query,
            &SearchOptions {
                exhaustive: true,
                ..options
            },
        );
        quick += a.scored;
        full += b.scored;
        if a.hits != b.hits {
            differ += 1;
            println!("differs: {query:?}");
            let page = |r: &qirvox::SearchResult| {
                r.hits
                    .iter()
                    .map(|h| format!("{}:{:.6}", h.id, h.score))
                    .collect::<Vec<_>>()
                    .join(" ")
            };
            println!(
                "  skipping: {}
  scoring every one: {}",
                page(&a),
                page(&b)
            );
        }
    }
    println!(
        "{} queries, {differ} pages differ; documents scored {quick} skipping, {full} without",
        queries.len()
    );
    if differ > 0 {
        return Err("the skipping changed a page".into());
    }
    Ok(())
}

fn percentile(sorted: &[Duration], p: f64) -> f64 {
    let i = ((sorted.len() as f64 * p) as usize).min(sorted.len() - 1);
    sorted[i].as_secs_f64() * 1e3
}

fn latency(path: &str, queries: &str, runs: Option<String>, threads: Option<String>) -> Result<()> {
    let engine = open(path)?;
    let queries = read_queries(queries)?;
    let runs: usize = runs.map_or(Ok(200), |r| r.parse())?;
    let threads: usize = threads.map_or(Ok(1), |t| t.parse())?;
    let options = SearchOptions::default();
    // Warm the per-thread scratch and the caches once.
    for query in &queries {
        engine.search(query, &options);
    }
    let mut per_query = Vec::new();
    let mut all = Vec::new();
    for query in &queries {
        let mut times = Vec::with_capacity(runs);
        let mut retrieval = Vec::with_capacity(runs);
        let mut ranking = Vec::with_capacity(runs);
        let mut candidates = 0;
        let mut scored = 0;
        for _ in 0..runs {
            let started = Instant::now();
            let result = engine.search(query, &options);
            times.push(started.elapsed());
            retrieval.push(result.retrieval_us);
            ranking.push(result.ranking_us);
            candidates = result.candidates;
            scored = result.scored;
        }
        times.sort();
        retrieval.sort_by(f32::total_cmp);
        ranking.sort_by(f32::total_cmp);
        all.extend_from_slice(&times);
        per_query.push(serde_json::json!({
            "query": query,
            "p50_ms": percentile(&times, 0.5),
            "p95_ms": percentile(&times, 0.95),
            "p99_ms": percentile(&times, 0.99),
            "candidates": candidates,
            "scored": scored,
            "retrieval_p50_ms": retrieval[retrieval.len() / 2] / 1e3,
            "ranking_p50_ms": ranking[ranking.len() / 2] / 1e3,
        }));
    }
    all.sort();
    // Throughput: every thread runs the whole query list `runs / 10` times.
    let rounds = (runs / 10).max(1);
    let started = Instant::now();
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| {
                for _ in 0..rounds {
                    for query in &queries {
                        std::hint::black_box(engine.search(query, &options));
                    }
                }
            });
        }
    });
    let elapsed = started.elapsed().as_secs_f64();
    let searches = (threads * rounds * queries.len()) as f64;
    println!(
        "{}",
        serde_json::json!({
            "queries": queries.len(),
            "runs": runs,
            "p50_ms": percentile(&all, 0.5),
            "p95_ms": percentile(&all, 0.95),
            "p99_ms": percentile(&all, 0.99),
            "max_ms": all.last().map_or(0.0, |d| d.as_secs_f64() * 1e3),
            "threads": threads,
            "throughput_qps": searches / elapsed,
            "rss_mb": rss_mb(),
            "per_query": per_query,
        })
    );
    Ok(())
}

/// Updates: `count` documents changed one by one (each upsert is visible to
/// the next search), then the same as one batch.
fn update(path: &str, documents: &str, count: Option<String>) -> Result<()> {
    let engine = open(path)?;
    let count: usize = count.map_or(Ok(1000), |c| c.parse())?;
    let mut documents = read_documents(documents)?;
    documents.truncate(count);
    for document in &mut documents {
        document
            .aliases
            .push(format!("{} qirvox update", document.fields[0].text));
    }
    let mut times = Vec::with_capacity(count);
    for document in &documents {
        let started = Instant::now();
        engine.upsert(std::slice::from_ref(document))?;
        times.push(started.elapsed());
    }
    times.sort();
    let started = Instant::now();
    engine.upsert(&documents)?;
    let batch = started.elapsed();
    let stats = engine.stats();
    let started = Instant::now();
    let fresh = Index::build(engine_documents(&engine))?;
    let rebuild = started.elapsed();
    println!(
        "{}",
        serde_json::json!({
            "upserts": count,
            "single_p50_ms": percentile(&times, 0.5),
            "single_p99_ms": percentile(&times, 0.99),
            "single_max_ms": times.last().map_or(0.0, |d| d.as_secs_f64() * 1e3),
            "batch_ms": batch.as_secs_f64() * 1e3,
            "dead_ratio_after": stats.dead_ratio,
            "full_rebuild_ms": rebuild.as_secs_f64() * 1e3,
            "rebuilt_documents": fresh.len(),
        })
    );
    Ok(())
}

fn engine_documents(engine: &Engine) -> Vec<Document> {
    let path = std::env::temp_dir().join("qirvox-update-check.qvx");
    engine.save(&path).expect("snapshot");
    let index = Index::load(&path).expect("reload");
    let _ = std::fs::remove_file(&path);
    index.documents().collect()
}

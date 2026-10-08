//! Quality and speed on a set of judged queries, so two versions of the
//! engine can be compared with numbers (docs/qirvox/evaluation.md).
//!
//!   qirvox eval <index.qvx> <cases.json> [--label L] [--out report.json]
//!   qirvox eval-compare <before.json> <after.json>
//!
//! A case is a query, the document expected first, and graded relevance
//! (3: the expected game or one with its title; 1: another game the query
//! fits). Metrics, per family and overall:
//!
//! - top-1: the expected document is first;
//! - recall@k: a document of gain 3 is in the first k;
//! - MRR: the mean of 1/rank of the first document of gain 3 (0 past 10);
//! - NDCG@10: graded, against the ideal order of the case's gains.
//!
//! Each query runs three times and its median time is kept, so one slow run
//! (a page fault, the scheduler) does not move a percentile.

use std::collections::BTreeMap;
use std::fs::File;
use std::path::Path;
use std::time::Instant;

use qirvox::{Engine, SearchOptions};
use serde::{Deserialize, Serialize};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
struct Case {
    family: String,
    query: String,
    expected: String,
    relevant: BTreeMap<String, u8>,
}

#[derive(Default, Serialize, Deserialize, Clone)]
pub struct Metrics {
    pub cases: usize,
    pub top1: f64,
    pub recall1: f64,
    pub recall5: f64,
    pub recall10: f64,
    pub mrr: f64,
    pub ndcg10: f64,
    pub p50_ms: f64,
    pub p95_ms: f64,
    pub p99_ms: f64,
    pub max_ms: f64,
    pub candidates_mean: f64,
    pub scored_mean: f64,
    pub retrieval_p50_us: f64,
    pub ranking_p50_us: f64,
}

#[derive(Serialize, Deserialize)]
struct Miss {
    family: String,
    query: String,
    expected: String,
    /// Where the first document of gain 3 came, if in the first 10.
    rank: Option<usize>,
    first: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct Report {
    label: String,
    overall: Metrics,
    families: BTreeMap<String, Metrics>,
    misses: Vec<Miss>,
}

struct Row {
    top1: bool,
    rank: Option<usize>,
    ndcg: f64,
    ms: f64,
    candidates: usize,
    scored: usize,
    retrieval_us: f64,
    ranking_us: f64,
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    sorted[((sorted.len() as f64 * p) as usize).min(sorted.len() - 1)]
}

fn summarise(rows: &[&Row]) -> Metrics {
    let n = rows.len().max(1) as f64;
    let share = |f: &dyn Fn(&Row) -> bool| rows.iter().filter(|r| f(r)).count() as f64 / n;
    let mut ms: Vec<f64> = rows.iter().map(|r| r.ms).collect();
    ms.sort_by(f64::total_cmp);
    let mut retrieval: Vec<f64> = rows.iter().map(|r| r.retrieval_us).collect();
    retrieval.sort_by(f64::total_cmp);
    let mut ranking: Vec<f64> = rows.iter().map(|r| r.ranking_us).collect();
    ranking.sort_by(f64::total_cmp);
    Metrics {
        cases: rows.len(),
        top1: share(&|r| r.top1),
        recall1: share(&|r| r.rank == Some(1)),
        recall5: share(&|r| r.rank.is_some_and(|k| k <= 5)),
        recall10: share(&|r| r.rank.is_some()),
        mrr: rows
            .iter()
            .map(|r| r.rank.map_or(0.0, |k| 1.0 / k as f64))
            .sum::<f64>()
            / n,
        ndcg10: rows.iter().map(|r| r.ndcg).sum::<f64>() / n,
        p50_ms: percentile(&ms, 0.5),
        p95_ms: percentile(&ms, 0.95),
        p99_ms: percentile(&ms, 0.99),
        max_ms: ms.last().copied().unwrap_or(0.0),
        candidates_mean: rows.iter().map(|r| r.candidates as f64).sum::<f64>() / n,
        scored_mean: rows.iter().map(|r| r.scored as f64).sum::<f64>() / n,
        retrieval_p50_us: percentile(&retrieval, 0.5),
        ranking_p50_us: percentile(&ranking, 0.5),
    }
}

pub fn run(index: &str, cases: &str, label: Option<String>, out: Option<String>) -> Result<()> {
    let engine = Engine::open(Path::new(index))?;
    let cases: Vec<Case> = serde_json::from_reader(File::open(cases)?)?;
    let options = SearchOptions {
        limit: 10,
        ..SearchOptions::default()
    };
    // Warm the per-thread scratch and the caches once.
    for case in cases.iter().take(200) {
        engine.search(&case.query, &options);
    }
    let mut rows = Vec::with_capacity(cases.len());
    let mut misses = Vec::new();
    for case in &cases {
        let mut times = [0f64; 3];
        let mut result = None;
        for time in &mut times {
            let started = Instant::now();
            let r = engine.search(&case.query, &options);
            *time = started.elapsed().as_secs_f64() * 1e3;
            result = Some(r);
        }
        times.sort_by(f64::total_cmp);
        let result = result.unwrap();
        let ids: Vec<&str> = result.hits.iter().map(|h| h.id.as_str()).collect();
        let gain = |id: &str| case.relevant.get(id).copied().unwrap_or(0) as f64;
        let rank = ids.iter().position(|id| gain(id) >= 3.0).map(|p| p + 1);
        let dcg: f64 = ids
            .iter()
            .enumerate()
            .map(|(i, id)| (2f64.powf(gain(id)) - 1.0) / (i as f64 + 2.0).log2())
            .sum();
        let mut ideal: Vec<f64> = case.relevant.values().map(|g| *g as f64).collect();
        ideal.sort_by(|a, b| b.total_cmp(a));
        let idcg: f64 = ideal
            .iter()
            .take(10)
            .enumerate()
            .map(|(i, g)| (2f64.powf(*g) - 1.0) / (i as f64 + 2.0).log2())
            .sum();
        let top1 = ids.first() == Some(&case.expected.as_str());
        if !top1 {
            misses.push(Miss {
                family: case.family.clone(),
                query: case.query.clone(),
                expected: case.expected.clone(),
                rank,
                first: ids.iter().take(3).map(|s| s.to_string()).collect(),
            });
        }
        rows.push((
            case.family.clone(),
            Row {
                top1,
                rank,
                ndcg: if idcg > 0.0 { dcg / idcg } else { 0.0 },
                ms: times[1],
                candidates: result.candidates,
                scored: result.scored,
                retrieval_us: result.retrieval_us as f64,
                ranking_us: result.ranking_us as f64,
            },
        ));
    }
    let mut families: BTreeMap<String, Vec<&Row>> = BTreeMap::new();
    for (family, row) in &rows {
        families.entry(family.clone()).or_default().push(row);
    }
    let report = Report {
        label: label.unwrap_or_else(|| "run".into()),
        overall: summarise(&rows.iter().map(|(_, r)| r).collect::<Vec<_>>()),
        families: families
            .iter()
            .map(|(name, rows)| (name.clone(), summarise(rows)))
            .collect(),
        misses,
    };
    print_table(&report);
    if let Some(out) = out {
        serde_json::to_writer(File::create(out)?, &report)?;
    }
    Ok(())
}

fn print_table(report: &Report) {
    println!(
        "{:<20} {:>5} {:>6} {:>6} {:>6} {:>6} {:>6} {:>7} {:>7} {:>7} {:>8} {:>7}",
        report.label,
        "n",
        "top1",
        "R@1",
        "R@5",
        "R@10",
        "MRR",
        "NDCG10",
        "p50ms",
        "p95ms",
        "cand",
        "scored"
    );
    let line = |name: &str, m: &Metrics| {
        println!(
            "{:<20} {:>5} {:>6.3} {:>6.3} {:>6.3} {:>6.3} {:>6.3} {:>7.3} {:>7.3} {:>7.2} {:>8.0} {:>7.0}",
            name, m.cases, m.top1, m.recall1, m.recall5, m.recall10, m.mrr, m.ndcg10, m.p50_ms, m.p95_ms,
            m.candidates_mean, m.scored_mean
        )
    };
    for (name, m) in &report.families {
        line(name, m);
    }
    line("OVERALL", &report.overall);
    println!(
        "overall latency p99 {:.2} ms, max {:.2} ms; retrieval p50 {:.0} us, ranking p50 {:.0} us",
        report.overall.p99_ms,
        report.overall.max_ms,
        report.overall.retrieval_p50_us,
        report.overall.ranking_p50_us
    );
}

pub fn compare(before: &str, after: &str) -> Result<()> {
    let a: Report = serde_json::from_reader(File::open(before)?)?;
    let b: Report = serde_json::from_reader(File::open(after)?)?;
    println!(
        "{:<20} {:>15} {:>15} {:>15} {:>15} {:>17}",
        format!("{} -> {}", a.label, b.label),
        "top1",
        "R@10",
        "MRR",
        "NDCG10",
        "p95 ms"
    );
    let line = |name: &str, x: &Metrics, y: &Metrics| {
        println!(
            "{:<20} {:>6.3}->{:<6.3}  {:>6.3}->{:<6.3}  {:>6.3}->{:<6.3}  {:>6.3}->{:<6.3}  {:>7.2}->{:<7.2}",
            name, x.top1, y.top1, x.recall10, y.recall10, x.mrr, y.mrr, x.ndcg10, y.ndcg10, x.p95_ms, y.p95_ms
        )
    };
    for (name, x) in &a.families {
        if let Some(y) = b.families.get(name) {
            line(name, x, y);
        }
    }
    line("OVERALL", &a.overall, &b.overall);
    // Cases that changed outcome, either way.
    let key = |m: &Miss| (m.family.clone(), m.query.clone());
    let missed_a: BTreeMap<_, _> = a.misses.iter().map(|m| (key(m), m)).collect();
    let missed_b: BTreeMap<_, _> = b.misses.iter().map(|m| (key(m), m)).collect();
    let fixed: Vec<_> = missed_a
        .keys()
        .filter(|k| !missed_b.contains_key(*k))
        .collect();
    let broken: Vec<_> = missed_b
        .keys()
        .filter(|k| !missed_a.contains_key(*k))
        .collect();
    println!(
        "top-1 fixed: {}, top-1 broken: {}",
        fixed.len(),
        broken.len()
    );
    for (family, query) in broken.iter().take(40) {
        let m = missed_b[&(family.clone(), query.clone())];
        println!(
            "  broken [{family}] {query:?}: expected {} got {:?}",
            m.expected, m.first
        );
    }
    Ok(())
}

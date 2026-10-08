//! qirvox explain <index.qvx> <query> [--limit N]
//!
//! One query through the whole pipeline, stage by stage: how it was read,
//! what each word found in the index, which candidates were scored, and why
//! each result scored what it did. For debugging relevance on the real
//! catalogue (docs/qirvox/pipeline.md).

use std::path::Path;

use qirvox::{Engine, SearchOptions};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub fn run(index: &str, query: &str, limit: Option<String>) -> Result<()> {
    let engine = Engine::open(Path::new(index))?;
    let limit: usize = limit.map_or(Ok(10), |l| l.parse())?;
    let result = engine.search(
        query,
        &SearchOptions {
            limit,
            explain: true,
            trace: true,
            ..SearchOptions::default()
        },
    );
    let trace = result.trace.as_ref().ok_or("no trace")?;

    println!(
        "QUERY          {query:?}{}",
        if trace.truncated {
            " (cut at 256 characters)"
        } else {
            ""
        }
    );
    println!(
        "NORMALIZATION  folded {:?}, compact {:?}, sequence {:?}, numbers {:?}",
        trace.folded, trace.compact, trace.sequence_key, trace.numbers
    );
    println!("TOKENS");
    for (i, w) in trace.words.iter().enumerate() {
        let mut notes = Vec::new();
        if w.last {
            notes.push("last");
        }
        if w.open {
            notes.push("open: too short to know finished");
        }
        println!(
            "  {}. {:<14} {:<7} typo budget {}{}",
            i + 1,
            w.text,
            w.kind,
            w.typo_budget,
            if notes.is_empty() {
                String::new()
            } else {
                format!("  ({})", notes.join(", "))
            }
        );
    }
    println!("RETRIEVAL      documents per way of matching each word");
    for w in &trace.words {
        let mut parts = vec![format!("itself {}", w.exact)];
        if w.numeral_twin > 0 {
            parts.push(format!("numeral twin {}", w.numeral_twin));
        }
        if w.last {
            parts.push(format!(
                "prefix of {} words{}",
                w.prefix_terms,
                if w.prefix_cut {
                    " (more not looked up)"
                } else {
                    ""
                }
            ));
        }
        if w.typo_budget > 0 {
            parts.push(format!(
                "{} words within {} typo(s)",
                w.typo_terms, w.typo_budget
            ));
        }
        for (label, count) in [
            ("split", w.split),
            ("joined with next", w.joined),
            ("acronym", w.acronym),
            ("acronym with next", w.acronym_joined),
        ] {
            if count > 0 {
                parts.push(format!("{label} {count}"));
            }
        }
        println!(
            "  {:<14} {} | certain {}, any form {}",
            w.text,
            parts.join(", "),
            w.certain,
            w.reach
        );
    }
    println!(
        "  whole query   {} titles by its compact or sequence key, {} starting with it typed joined",
        trace.keyed_titles, trace.compact_prefixed_titles
    );
    println!(
        "CANDIDATES     {} found: {} with every word, {} lacking one{}",
        trace.candidates,
        trace.complete,
        trace.partial,
        match (&trace.required, trace.partial_used) {
            (Some(word), true) => format!(" (scored, all with {word:?})"),
            (_, false) => " (not scored: the complete fill the page)".into(),
            (None, true) => " (scored)".into(),
        }
    );
    println!(
        "  scored {}, skipped {} (could not make the page{})",
        trace.scored,
        trace.skipped,
        if trace.exact_bounds {
            "; bounded by each one's words"
        } else {
            ""
        }
    );
    println!(
        "RANKING        score = (bucket + blend) / 297; blend = 0.4 x text + 0.6 x prior, under 1"
    );
    for (rank, hit) in result.hits.iter().enumerate() {
        let title = engine
            .document(&hit.id)
            .map(|d| d.fields[0].text.clone())
            .unwrap_or_default();
        let Some(e) = &hit.explain else { continue };
        println!(
            "  #{:<2} {:>8}  {:.4}  {}",
            rank + 1,
            hit.id,
            hit.score,
            title
        );
        println!(
            "       bucket {} = words {}/10, sequence {}, unity {}, certainty {}  ({})",
            e.bucket,
            e.levels.share,
            e.levels.sequence,
            e.levels.unity,
            e.levels.certainty,
            e.class
        );
        println!("       matched in the {} {:?}", e.source, e.title);
        println!(
            "       found {:?}{}{}{}{}",
            e.found,
            if e.missing.is_empty() {
                String::new()
            } else {
                format!(", missing {:?}", e.missing)
            },
            if e.typos > 0 {
                format!(", {} typo(s)", e.typos)
            } else {
                String::new()
            },
            if e.unfinished > 0 {
                format!(", {} unfinished", e.unfinished)
            } else {
                String::new()
            },
            if e.sequence.is_empty() {
                String::new()
            } else {
                format!(", sequence {}", e.sequence)
            },
        );
        println!(
            "       text {:.3}, prior {:.3} (its part of the score {:.5})",
            e.weak, e.prior, e.prior_part
        );
    }
    println!(
        "TIME           retrieval {:.0} us, ranking {:.0} us; {} matches",
        result.retrieval_us, result.ranking_us, result.total
    );
    Ok(())
}

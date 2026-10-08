//! Snapshots, reloads and updates: an index saved and loaded answers exactly
//! as before, a damaged snapshot is refused, and updates are visible to the
//! next search without a rebuild.

mod common;

use common::{catalogue, documents, game, top, top_n};
use qirvox::{Engine, Index, SearchOptions, Visibility};

const QUERIES: [&str; 8] = [
    "megaman x5",
    "witcher 3",
    "gta v",
    "zelda",
    "the",
    "pokemon emerld",
    "re4",
    "dark souls 3",
];

fn temp(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("qirvox-test-{}-{name}.qvx", std::process::id()))
}

fn answers(engine: &Engine) -> Vec<Vec<(String, u32)>> {
    let options = SearchOptions {
        limit: 20,
        ..SearchOptions::default()
    };
    QUERIES
        .iter()
        .map(|q| {
            engine
                .search(q, &options)
                .hits
                .into_iter()
                .map(|h| (h.id, (h.score * 1e6) as u32))
                .collect()
        })
        .collect()
}

#[test]
fn a_reloaded_snapshot_answers_exactly_as_before() {
    let engine = catalogue();
    let path = temp("roundtrip");
    let bytes = engine.save(&path).unwrap();
    assert!(bytes > 0);
    assert!(
        !path.with_extension("tmp").exists(),
        "the temporary file is renamed away"
    );
    let reloaded = Engine::open(&path).unwrap();
    assert_eq!(answers(&engine), answers(&reloaded));
    assert_eq!(engine.stats().documents, reloaded.stats().documents);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn a_damaged_snapshot_is_refused() {
    let engine = catalogue();
    let path = temp("damaged");
    engine.save(&path).unwrap();
    let mut bytes = std::fs::read(&path).unwrap();
    std::fs::remove_file(&path).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle] ^= 0x40;
    let error = Index::from_snapshot(&bytes).err().expect("flipped bit");
    assert!(error.to_string().contains("checksum"), "{error}");
    bytes[middle] ^= 0x40;
    assert!(
        Index::from_snapshot(&bytes[..bytes.len() - 9]).is_err(),
        "truncated"
    );
    assert!(Index::from_snapshot(b"not a snapshot at all").is_err());
    assert!(Index::from_snapshot(&bytes).is_ok(), "the original is fine");
}

#[test]
fn a_rebuild_from_the_documents_answers_the_same() {
    // What `rebuild from PostgreSQL` means here: the same documents in, the
    // same answers out, whatever order they arrive in.
    let engine = catalogue();
    let mut shuffled = documents();
    shuffled.reverse();
    let rebuilt = Engine::build(shuffled).unwrap();
    assert_eq!(answers(&engine), answers(&rebuilt));
}

#[test]
fn an_upsert_is_searchable_at_once() {
    let engine = catalogue();
    // Portal Knights matches "knight" as a prefix; Hollow Knight is not there yet.
    assert!(!top_n(&engine, "hollow knight", 5).contains(&"Hollow knight".to_string()));
    engine
        .upsert(&[game(
            "hk",
            "Hollow Knight",
            &["HK"],
            0.9,
            Visibility::Normal,
        )])
        .unwrap();
    assert_eq!(top(&engine, "hollow knight"), "Hollow knight");
    assert_eq!(top(&engine, "hollow kn"), "Hollow knight");
    assert_eq!(top(&engine, "holow knight"), "Hollow knight");
}

#[test]
fn an_upsert_replaces_the_previous_version() {
    let engine = catalogue();
    engine
        .upsert(&[game(
            "mmx5",
            "Mega Man X5",
            &["Rockman X5", "Megaman Xtreme Five"],
            0.67,
            Visibility::Normal,
        )])
        .unwrap();
    assert_eq!(top(&engine, "megaman xtreme five"), "Mega Man X5");
    // Renamed: the old name no longer finds it.
    engine
        .upsert(&[game("mmx5", "Rockman X5", &[], 0.67, Visibility::Normal)])
        .unwrap();
    let hits = engine
        .search("megaman xtreme five", &SearchOptions::default())
        .hits;
    assert!(hits.iter().all(|h| h.id != "mmx5"), "{hits:?}");
    assert_eq!(engine.stats().documents, documents().len());
}

#[test]
fn a_removed_document_is_gone() {
    let engine = catalogue();
    assert_eq!(engine.remove(&["mmx5", "missing"]).unwrap(), 1);
    assert!(engine
        .search("mega man x5", &SearchOptions::default())
        .hits
        .iter()
        .all(|h| h.id != "mmx5"));
    assert!(engine.document("mmx5").is_none());
    assert_eq!(engine.stats().documents, documents().len() - 1);
}

#[test]
fn many_updates_compact_without_changing_answers() {
    let engine = catalogue();
    let before = answers(&engine);
    // Replace every document with itself, twice: half the stored ones are
    // dead after the first pass, and the engine rebuilds without them.
    for _ in 0..2 {
        engine.upsert(&documents()).unwrap();
    }
    let stats = engine.stats();
    assert!(stats.dead_ratio < qirvox::engine::COMPACT_AT, "{stats:?}");
    assert_eq!(stats.documents, documents().len());
    assert_eq!(answers(&engine), before);
}

#[test]
fn replace_all_swaps_the_whole_index() {
    let engine = catalogue();
    engine
        .replace_all(vec![game(
            "only",
            "Only Game",
            &[],
            0.5,
            Visibility::Normal,
        )])
        .unwrap();
    assert_eq!(engine.stats().documents, 1);
    assert!(engine
        .search("megaman x5", &SearchOptions::default())
        .hits
        .is_empty());
    assert_eq!(
        engine.search("only game", &SearchOptions::default()).hits[0].id,
        "only"
    );
}

#[test]
fn a_snapshot_keeps_kinds_priors_visibility_and_aliases() {
    let engine = catalogue();
    let path = temp("fields");
    engine.save(&path).unwrap();
    let reloaded = Engine::open(&path).unwrap();
    std::fs::remove_file(path).unwrap();
    let original = engine.document("mariomod").unwrap();
    let restored = reloaded.document("mariomod").unwrap();
    assert_eq!(original, restored);
    assert_eq!(restored.rank.visibility, Visibility::Fallback);
    assert_eq!(
        reloaded.document("gta5").unwrap().aliases,
        ["gta v", "gta 5", "grand theft auto 5"]
    );
}

#[test]
fn a_streamed_build_answers_like_a_whole_one() {
    let mut builder = Index::builder();
    for document in documents() {
        builder.add(&document).unwrap();
    }
    assert_eq!(builder.len(), documents().len());
    let streamed = Engine::new(builder.finish());
    assert_eq!(answers(&streamed), answers(&catalogue()));
}

#[test]
fn reload_swaps_in_a_snapshot_and_keeps_the_index_on_failure() {
    let engine = catalogue();
    let path = temp("reload");
    Engine::build(vec![game(
        "only",
        "Only Game",
        &[],
        0.5,
        Visibility::Normal,
    )])
    .unwrap()
    .save(&path)
    .unwrap();
    engine.reload(&path).unwrap();
    assert_eq!(engine.stats().documents, 1);
    std::fs::write(&path, b"broken").unwrap();
    assert!(engine.reload(&path).is_err());
    assert_eq!(
        engine.stats().documents,
        1,
        "a failed reload leaves the index"
    );
    assert!(engine.reload(&temp("missing")).is_err());
    std::fs::remove_file(path).unwrap();
}

#[test]
fn a_streamed_build_in_any_order_with_replacements_answers_like_a_whole_one() {
    // Ids ascending (the indexer's order), every document twice: the second
    // copy replaces the first, and finish drops the replaced ones.
    let mut sorted = documents();
    sorted.sort_by(|a, b| a.id.cmp(&b.id));
    let mut builder = Index::builder();
    for document in sorted.iter().chain(sorted.iter()) {
        builder.add(document).unwrap();
    }
    let index = builder.finish();
    assert_eq!(index.dead_ratio(), 0.0);
    let streamed = Engine::new(index);
    assert_eq!(answers(&streamed), answers(&catalogue()));
    assert_eq!(top(&streamed, "megaman x5"), "Mega Man X5");
}

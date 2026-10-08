//! Search behaviour on a small catalogue built for it: each hard query's
//! answer sits among the distractors that make it hard (Mega Man X and X4
//! beside X5, WitchRider beside The Witcher, a mod named "Mario").
//!
//! Priors are on the catalogue's scale (catalogue relevance, 0 to 1); the
//! distractors are often the more popular games on purpose.

mod common;

use common::{catalogue, top, top_n};
use qirvox::{Document, Engine, Field, Rank, SearchOptions, Visibility};

#[test]
fn mega_man_x5_wins_however_it_is_typed() {
    let engine = catalogue();
    for query in [
        "megaman x5",
        "mega man x5",
        "Mega Man X5",
        "megamanx5",
        "mega man x 5",
        "Mega-Man X5",
        "MEGA MAN X5",
    ] {
        assert_eq!(top(&engine, query), "Mega Man X5", "{query}");
    }
}

#[test]
fn a_typo_in_a_long_word_still_finds_mega_man_x5() {
    let engine = catalogue();
    assert_eq!(top(&engine, "megamn x5"), "Mega Man X5");
    assert_eq!(top(&engine, "mega mann x5"), "Mega Man X5");
}

#[test]
fn popularity_never_beats_the_typed_sequel() {
    // Mega Man X and X4 have higher priors than X5 in the fixture.
    let engine = catalogue();
    let results = top_n(&engine, "megaman x5", 5);
    let x5 = results.iter().position(|t| t == "Mega Man X5").unwrap();
    for sibling in ["Mega Man X", "Mega Man X4", "Mega Man 5"] {
        if let Some(at) = results.iter().position(|t| t == sibling) {
            assert!(at > x5, "{sibling} at {at} above X5 at {x5}: {results:?}");
        }
    }
}

#[test]
fn hard_queries_from_the_brief() {
    let engine = catalogue();
    for (query, expected) in [
        ("witcher 3", "The Witcher 3: Wild Hunt"),
        ("the witcher 3", "The Witcher 3: Wild Hunt"),
        ("witcher3", "The Witcher 3: Wild Hunt"),
        ("ff7", "Final Fantasy VII"),
        ("final fantasy vii", "Final Fantasy VII"),
        ("final fantasy 7", "Final Fantasy VII"),
        ("gta 5", "Grand Theft Auto V"),
        ("gta v", "Grand Theft Auto V"),
        ("gta5", "Grand Theft Auto V"),
        ("resident evil 4", "Resident Evil 4"),
        ("residentevil4", "Resident Evil 4"),
        ("re4", "Resident Evil 4"),
        ("dark souls 3", "Dark Souls III"),
        ("dark souls iii", "Dark Souls III"),
        ("darksouls3", "Dark Souls III"),
        ("minecraft", "Minecraft"),
        ("counter strike 2", "Counter-Strike 2"),
        ("counter-strike 2", "Counter-Strike 2"),
        ("cs2", "Counter-Strike 2"),
        ("pokemon emerald", "Pokémon Emerald Version"),
        ("pokémon emerald", "Pokémon Emerald Version"),
    ] {
        assert_eq!(top(&engine, query), expected, "{query}");
    }
}

#[test]
fn pokemon_lists_pokemon_games() {
    let engine = catalogue();
    let results = top_n(&engine, "pokemon", 3);
    assert!(
        results.iter().all(|t| t.starts_with("Pokémon")),
        "{results:?}"
    );
}

#[test]
fn typos_are_tolerated_by_word_length() {
    let engine = catalogue();
    assert_eq!(top(&engine, "witchr 3"), "The Witcher 3: Wild Hunt");
    assert_eq!(top(&engine, "resdent evil 4"), "Resident Evil 4");
    assert_eq!(top(&engine, "pokemon emerld"), "Pokémon Emerald Version");
    assert_eq!(top(&engine, "final fantasi vii"), "Final Fantasy VII");
    // Under five letters a typo is guessed at only when the word, as typed,
    // matches nothing: "mrio" has no answer of its own, so it is Mario.
    assert!(top_n(&engine, "mrio", 5)
        .iter()
        .any(|t| t.contains("Mario")));
    // A four-letter word that is a word keeps its own matches: "zeld" is the
    // start of Zelda, not a typo of anything else.
    let zeld = top_n(&engine, "zeld", 3);
    assert!(zeld.iter().all(|t| t.contains("Zelda")), "{zeld:?}");
}

#[test]
fn a_misspelt_word_does_not_beat_the_word_itself() {
    // "Jelda" is one edit from "zelda" and has a better prior than Zelda.
    let engine = catalogue();
    let results = top_n(&engine, "zelda", 10);
    let jelda = results
        .iter()
        .position(|t| t == "Jelda")
        .unwrap_or(usize::MAX);
    let zelda = results.iter().position(|t| t.contains("Zelda")).unwrap();
    assert!(zelda < jelda, "{results:?}");
}

#[test]
fn a_half_typed_last_word_is_a_prefix() {
    let engine = catalogue();
    assert_eq!(top(&engine, "chrono trig"), "Chrono Trigger");
    assert_eq!(
        top(&engine, "zelda ocar"),
        "The Legend of Zelda: Ocarina of Time"
    );
    assert_eq!(top(&engine, "gta san"), "Grand Theft Auto: San Andreas");
}

#[test]
fn a_typo_or_a_prefix_leaves_the_choice_to_the_prior() {
    // "witchr" is the start of WitchRider and The Witcher misspelt.
    let engine = catalogue();
    let results = top_n(&engine, "witchr", 3);
    assert!(
        results.iter().any(|t| t.starts_with("The Witcher")),
        "{results:?}"
    );
    assert_ne!(results[0], "WitchRider");
}

#[test]
fn exactness_is_weak_against_a_series_word() {
    // A mod named exactly "Mario" does not lead the Mario games.
    let engine = catalogue();
    let results = top_n(&engine, "mario", 3);
    assert!(!results.contains(&"Mario".to_string()), "{results:?}");
    assert!(results.iter().all(|t| t.contains("Mario")), "{results:?}");
}

#[test]
fn an_exact_title_wins_among_equally_trusted_games() {
    let engine = catalogue();
    assert_eq!(top(&engine, "portal"), "Portal");
    assert_eq!(top_n(&engine, "portal", 2)[1], "Portal 2");
    assert_eq!(top(&engine, "dark souls"), "Dark Souls");
}

#[test]
fn aliases_answer_like_titles() {
    let engine = catalogue();
    assert_eq!(
        top(&engine, "botw"),
        "The Legend of Zelda: Breath of the Wild"
    );
    assert_eq!(top(&engine, "rockman x5"), "Mega Man X5");
}

#[test]
fn multiple_words_in_any_order() {
    let engine = catalogue();
    assert_eq!(
        top(&engine, "zelda breath"),
        "The Legend of Zelda: Breath of the Wild"
    );
    assert_eq!(
        top(&engine, "breath wild zelda"),
        "The Legend of Zelda: Breath of the Wild"
    );
}

#[test]
fn numbers_and_roman_numerals_are_the_same_sequel() {
    let engine = catalogue();
    assert_eq!(top(&engine, "final fantasy 6"), "Final Fantasy VI");
    assert_eq!(top(&engine, "final fantasy vi"), "Final Fantasy VI");
    assert_eq!(top(&engine, "dark souls 2"), "Dark Souls II");
    // A different number sinks a title below the right one, not out.
    let results = top_n(&engine, "dark souls 3", 5);
    assert_eq!(results[0], "Dark Souls III");
}

#[test]
fn visibility_rules() {
    let engine = catalogue();
    // An exact-only game appears on its exact name, never on a part of it.
    assert_eq!(top(&engine, "obscure prototype"), "Obscure Prototype");
    assert!(!top_n(&engine, "prototype", 10).contains(&"Obscure Prototype".to_string()));
    // A fallback game fills in when the normal ones do not fill the page.
    assert!(top_n(&engine, "improvement project", 10)
        .contains(&"Mega Man X5 Improvement Project".to_string()));
}

#[test]
fn kinds_limit_a_search() {
    let engine = catalogue();
    engine
        .upsert(&[Document {
            id: "user-1".into(),
            kind: "user".into(),
            fields: vec![Field {
                name: "name".into(),
                text: "megaman fan".into(),
            }],
            aliases: vec![],
            rank: Rank {
                prior: 1.0,
                visibility: Visibility::Normal,
            },
        }])
        .unwrap();
    let options = SearchOptions {
        kinds: vec!["user".into()],
        ..SearchOptions::default()
    };
    let result = engine.search("megaman", &options);
    assert_eq!(
        result
            .hits
            .iter()
            .map(|h| h.id.as_str())
            .collect::<Vec<_>>(),
        ["user-1"]
    );
    let options = SearchOptions {
        kinds: vec!["list".into()],
        ..SearchOptions::default()
    };
    assert!(engine.search("megaman", &options).hits.is_empty());
}

#[test]
fn scores_are_between_zero_and_one_and_in_rank_order() {
    let engine = catalogue();
    for query in ["mega man", "zelda", "witcher 3", "the", "gta"] {
        let hits = engine
            .search(
                query,
                &SearchOptions {
                    limit: 20,
                    ..SearchOptions::default()
                },
            )
            .hits;
        for pair in hits.windows(2) {
            assert!(pair[0].score >= pair[1].score, "{query}: {:?}", hits);
        }
        assert!(
            hits.iter().all(|h| (0.0..=1.0).contains(&h.score)),
            "{query}"
        );
    }
}

#[test]
fn empty_and_punctuation_queries_return_nothing() {
    let engine = catalogue();
    for query in ["", "   ", "!!!", "-:-"] {
        assert!(
            engine
                .search(query, &SearchOptions::default())
                .hits
                .is_empty(),
            "{query:?}"
        );
    }
}

#[test]
fn offset_pages_through_the_same_order() {
    let engine = catalogue();
    let all = engine
        .search(
            "mega man",
            &SearchOptions {
                limit: 6,
                ..SearchOptions::default()
            },
        )
        .hits;
    let second = engine
        .search(
            "mega man",
            &SearchOptions {
                limit: 3,
                offset: 3,
                ..SearchOptions::default()
            },
        )
        .hits;
    assert_eq!(all[3..], second[..]);
}

#[test]
fn every_query_is_safe_to_run_concurrently() {
    let engine = std::sync::Arc::new(catalogue());
    std::thread::scope(|scope| {
        for _ in 0..8 {
            let engine = engine.clone();
            scope.spawn(move || {
                for _ in 0..50 {
                    assert_eq!(top(&engine, "megaman x5"), "Mega Man X5");
                }
            });
        }
        let writer = engine.clone();
        scope.spawn(move || {
            for i in 0..50 {
                writer
                    .upsert(&[Document {
                        id: format!("noise-{i}"),
                        kind: "game".into(),
                        fields: vec![Field {
                            name: "name".into(),
                            text: format!("Noise {i}"),
                        }],
                        aliases: vec![],
                        rank: Rank::default(),
                    }])
                    .unwrap();
            }
        });
    });
    assert_eq!(top(&engine, "noise 49"), "Noise 49");
}

#[test]
fn build_rejects_invalid_documents() {
    let invalid = Document {
        id: String::new(),
        kind: "game".into(),
        fields: vec![Field {
            name: "name".into(),
            text: "x".into(),
        }],
        aliases: vec![],
        rank: Rank::default(),
    };
    assert!(Engine::build(vec![invalid]).is_err());
}

#[test]
fn every_typed_word_beats_a_more_popular_title_with_some() {
    // The Witcher has the better prior; only the expansion has both words.
    let engine = catalogue();
    assert_eq!(
        top(&engine, "witcher blood"),
        "The Witcher 3: Wild Hunt - Blood and Wine"
    );
    assert_eq!(
        top(&engine, "grand theft auto san"),
        "Grand Theft Auto: San Andreas"
    );
}

#[test]
fn a_typed_word_beats_a_misspelt_one_however_popular() {
    // "Chrono Trip" is a prefix of nothing typed; "trigger" is typed in full.
    let engine = catalogue();
    assert_eq!(top(&engine, "chrono trigger"), "Chrono Trigger");
    assert_eq!(top(&engine, "chrono trip"), "Chrono Trip");
}

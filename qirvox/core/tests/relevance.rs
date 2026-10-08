//! Relevance against the distractors that broke it in production.
//!
//! The documents are real catalogue records (names, alternative names and
//! priors as the game adapter builds them), so each test is a query people
//! typed, answered among the games that answered it wrongly:
//!
//! - "shin megami tensei v" ranked Persona 5 first: its alternative name
//!   "Shin Megami Tensei: Persona 5" has every typed word ("5" for "v"), and
//!   its prior is the catalogue's highest.
//! - "pokemon em" ranked Go Catch 'Em first: "pokémon" from its alternative
//!   name and "em" from its title, both typed in full, outranked every title
//!   reading "Pokémon Em..." with "em" still being typed.
//!
//! Positions are asserted, not just presence. Priors are left as they are,
//! and pushed to the extremes where a test says so.

use qirvox::{Document, Engine, Field, Hit, Rank, SearchOptions, Visibility};

fn game(id: &str, name: &str, aliases: &[&str], prior: f32) -> Document {
    Document {
        id: id.into(),
        kind: "game".into(),
        fields: vec![Field {
            name: "name".into(),
            text: name.into(),
        }],
        aliases: aliases.iter().map(|a| a.to_string()).collect(),
        rank: Rank {
            prior,
            visibility: Visibility::Normal,
        },
    }
}

fn catalogue() -> Vec<Document> {
    vec![
        // Shin Megami Tensei, and Persona: the same series written before
        // Persona's titles in their alternative names.
        game(
            "9927",
            "Persona 5",
            &["P5", "Shin Megami Tensei: Persona 5"],
            1.0,
        ),
        game(
            "74879",
            "Persona 5: Ultimate Edition",
            &["P5", "Shin Megami Tensei: Persona 5"],
            0.28,
        ),
        game(
            "114283",
            "Persona 5 Royal",
            &["P5R", "Persona 5 The Royal"],
            0.9,
        ),
        game(
            "9600",
            "Persona 4",
            &["Shin Megami Tensei: Persona 4"],
            0.775,
        ),
        game(
            "26775",
            "Shin Megami Tensei V",
            &[
                "SMT5",
                "SMTV",
                "Shin Megami Tensei: Brand New Title",
                "Shin Megami Tensei 5",
            ],
            0.6732,
        ),
        game(
            "287850",
            "Shin Megami Tensei V: Vengeance",
            &["SMT5V"],
            0.703,
        ),
        game(
            "153639",
            "Shin Megami Tensei V: Steelbook Launch Edition",
            &[],
            0.28,
        ),
        game(
            "6886",
            "Shin Megami Tensei IV",
            &["SMT4", "SMTIV", "Shin Megami Tensei 4"],
            0.6643,
        ),
        game(
            "21074",
            "Shin Megami Tensei",
            &["New Reincarnation of the Goddess", "SMT"],
            0.6367,
        ),
        // Pokémon, and what "em" also is.
        game("348523", "Go Catch 'Em", &["Pokémon Go Game Boy"], 0.24),
        game(
            "1517",
            "Pokémon Emerald Version",
            &[
                "Pokémon Smaragd",
                "Pocket Monsters Emerald",
                "Pokemon Emerald",
            ],
            0.8051,
        ),
        game("221394", "Pokémon Empyrean", &[], 0.2),
        game("12515", "Pokémon Go", &["Pokémon GO", "PoGo"], 0.9458),
        game("2287", "Pokémon Y", &[], 0.839),
        game(
            "3619",
            "Toy Story 2: Buzz Lightyear to the Rescue!",
            &["Toy Story 2: Buzz Lightyear em ação!"],
            0.6953,
        ),
        game("ems", "Em", &[], 1.0),
        // Alternative names that are what people type.
        game(
            "1020",
            "Grand Theft Auto V",
            &["GTA 5", "GTA V", "Grand Theft Auto 5", "GTAV"],
            1.0,
        ),
        game(
            "277872",
            "GTA Turk City",
            &["GTA Türk", "GTA Türk City"],
            0.1842,
        ),
        game(
            "732",
            "Grand Theft Auto: San Andreas",
            &[
                "GTA: SA",
                "GTA: San Andreas",
                "San Andreas",
                "GTA San Andreas",
            ],
            1.0,
        ),
        game("294562", "Super Mario 64 in GTA San Andreas", &[], 0.0355),
        game(
            "418",
            "Final Fantasy X",
            &["FF10", "Final Fantasy 10", "FFX"],
            0.887,
        ),
        game("8776", "FFX Runner", &["Alias Runner"], 0.27),
        game(
            "1372",
            "Counter-Strike: Global Offensive",
            &["CSGO", "CS:GO", "CS: Global Offensive"],
            0.9192,
        ),
        game("404337", "CS Manager", &[], 0.23),
        game("242408", "Counter-Strike 2", &["CS2"], 0.9),
        // A sequel named in another name of the first game.
        game(
            "375",
            "Metal Gear Solid",
            &["MGS", "MGS1", "Metal Gear 3"],
            0.9175,
        ),
        game(
            "379",
            "Metal Gear Solid 3: Snake Eater",
            &["MGS3", "MGS3: SE"],
            0.8746,
        ),
        // Autocomplete and typos.
        game("persona5u", "Super Smash Bros. Ultimate", &[], 0.95),
        game(
            "zeldaoot",
            "The Legend of Zelda: Ocarina of Time",
            &["OoT"],
            0.95,
        ),
        game(
            "zeldatotk",
            "The Legend of Zelda: Tears of the Kingdom",
            &["TotK"],
            0.95,
        ),
        game("tears", "Tears of Avia", &[], 0.6),
        game("w3", "The Witcher 3: Wild Hunt", &["Witcher III"], 1.0),
        game("witcher", "The Witcher", &[], 0.9),
        game("ds3", "Dark Souls III", &["Dark Souls 3"], 0.95),
        game("ds1", "Dark Souls", &[], 0.97),
        game("ff7", "Final Fantasy VII", &["FF7", "FFVII"], 0.95),
        game("ff8", "Final Fantasy VIII", &["FF8"], 0.9),
        game("re4", "Resident Evil 4", &["Biohazard 4", "RE4"], 0.95),
        game("re", "Resident Evil", &["Biohazard"], 0.9),
        game("re2", "Resident Evil 2", &["Biohazard 2"], 0.97),
        game("mmx5", "Mega Man X5", &["Rockman X5"], 0.67),
        game("mmx4", "Mega Man X4", &["Rockman X4"], 0.75),
        game("mm5", "Mega Man 5", &["Rockman 5"], 0.67),
        game("ct", "Chrono Trigger", &[], 0.9),
    ]
}

fn engine() -> Engine {
    Engine::build(catalogue()).expect("relevance catalogue")
}

fn hits(engine: &Engine, query: &str, limit: usize) -> Vec<Hit> {
    engine
        .search(
            query,
            &SearchOptions {
                limit,
                explain: true,
                ..SearchOptions::default()
            },
        )
        .hits
}

fn ids(engine: &Engine, query: &str, limit: usize) -> Vec<String> {
    hits(engine, query, limit)
        .into_iter()
        .map(|h| h.id)
        .collect()
}

fn at(results: &[String], id: &str) -> usize {
    results
        .iter()
        .position(|r| r == id)
        .unwrap_or_else(|| panic!("{id} not in {results:?}"))
}

/// `first` is above every one of `below` that appears.
fn above(results: &[String], first: &str, below: &[&str]) {
    let first_at = at(results, first);
    for other in below {
        if let Some(other_at) = results.iter().position(|r| r == other) {
            assert!(
                first_at < other_at,
                "{first} at {first_at}, {other} at {other_at}: {results:?}"
            );
        }
    }
}

#[test]
fn shin_megami_tensei_v_is_the_game_titled_so() {
    let engine = engine();
    let results = ids(&engine, "shin megami tensei v", 10);
    assert_eq!(results[0], "26775", "{results:?}");
    assert_eq!(results[1], "287850", "{results:?}");
    // Every title with the words, before any game that has them only as its
    // series and a number that reads the same.
    for persona in ["9927", "74879"] {
        above(&results, "153639", &[persona]);
    }
}

#[test]
fn shin_megami_finds_the_games_titled_so_first() {
    let engine = engine();
    let results = ids(&engine, "shin megami", 12);
    let titled = ["26775", "287850", "153639", "6886", "21074"];
    for (position, id) in results.iter().take(titled.len()).enumerate() {
        assert!(titled.contains(&id.as_str()), "{position}: {results:?}");
    }
    for persona in ["9927", "74879", "9600"] {
        for title in titled {
            above(&results, title, &[persona]);
        }
    }
}

#[test]
fn pokemon_em_is_pokemon_emerald() {
    let engine = engine();
    let results = ids(&engine, "pokemon em", 12);
    assert_eq!(results[0], "1517", "{results:?}");
    assert_eq!(results[1], "221394", "{results:?}");
    // A name split between two names, and a short word alone, come after
    // every name that reads as the query.
    above(&results, "221394", &["348523", "ems", "3619"]);
    // Games lacking a word are the Pokémon ones, not the ones with "em".
    above(&results, "12515", &["3619", "ems"]);
}

#[test]
fn a_qualified_name_is_not_a_name() {
    let engine = engine();
    let hit = hits(&engine, "shin megami", 20)
        .into_iter()
        .find(|h| h.id == "9927")
        .expect("Persona 5 still found");
    let explain = hit.explain.unwrap();
    assert_eq!(explain.source, "alias qualifier");
    assert_eq!(explain.levels.unity, 0);
    let hit = hits(&engine, "shin megami tensei v", 20)
        .into_iter()
        .find(|h| h.id == "9927")
        .expect("Persona 5 still found");
    let explain = hit.explain.unwrap();
    assert_eq!(explain.source, "across names");
    assert_eq!(explain.levels.unity, 1);
    // Typed whole, the alternative name is a name again.
    assert_eq!(ids(&engine, "shin megami tensei persona 5", 1), ["9927"]);
}

#[test]
fn explain_says_why_the_first_won() {
    let engine = engine();
    let first = hits(&engine, "shin megami tensei v", 1).remove(0);
    let explain = first.explain.unwrap();
    assert_eq!(explain.class, "exact name");
    assert_eq!(explain.source, "title");
    assert_eq!(explain.missing, Vec::<String>::new());
    assert_eq!(explain.levels.share, 10);
    assert_eq!(explain.levels.unity, 2);
    assert_eq!(explain.levels.certainty, 2);

    let first = hits(&engine, "pokemon em", 1).remove(0);
    let explain = first.explain.unwrap();
    assert_eq!(explain.unfinished, 1);
    assert_eq!(explain.found, ["pokemon", "em"]);
    let catch = hits(&engine, "pokemon em", 20)
        .into_iter()
        .find(|h| h.id == "348523")
        .unwrap()
        .explain
        .unwrap();
    assert_eq!(catch.source, "across names");
    assert!(catch.bucket < explain.bucket);
}

#[test]
fn alternative_names_people_type_still_win() {
    let engine = engine();
    for (query, expected, distractors) in [
        ("gta", "1020", &["277872", "294562"][..]),
        ("gta v", "1020", &["277872"][..]),
        ("gta 5", "1020", &["277872"][..]),
        ("gta san", "732", &["294562"][..]),
        ("grand theft auto san", "732", &["294562"][..]),
        ("ffx", "418", &["8776"][..]),
        ("cs go", "1372", &["404337"][..]),
        ("cs2", "242408", &[][..]),
    ] {
        let results = ids(&engine, query, 10);
        assert_eq!(results[0], expected, "{query}: {results:?}");
        above(&results, expected, distractors);
    }
}

#[test]
fn a_sequel_in_another_name_does_not_beat_the_sequel() {
    let engine = engine();
    let results = ids(&engine, "metal gear solid 3", 5);
    assert_eq!(results[0], "379", "{results:?}");
}

#[test]
fn the_brief_s_queries_in_place() {
    let engine = engine();
    for (query, expected) in [
        ("pokemon emerald", "1517"),
        ("pokemon emera", "1517"),
        ("pokemon emerld", "1517"),
        ("persona 5", "9927"),
        ("persona 5 ultim", "74879"),
        ("resident evil 4", "re4"),
        ("resdent evil 4", "re4"),
        ("final fantasy vii", "ff7"),
        ("final fantasy 7", "ff7"),
        ("final fantasi vii", "ff7"),
        ("witcher 3", "w3"),
        ("witchr 3", "w3"),
        ("dark souls 3", "ds3"),
        ("zelda tears", "zeldatotk"),
        ("zelda ocar", "zeldaoot"),
        ("counter strike 2", "242408"),
        ("mega man x5", "mmx5"),
        ("chrono trig", "ct"),
    ] {
        let results = ids(&engine, query, 5);
        assert_eq!(
            results.first().map(String::as_str),
            Some(expected),
            "{query}: {results:?}"
        );
    }
    // Prefixes are evidence of what is being typed, not of any word.
    let results = ids(&engine, "persona 5 ultim", 5);
    above(&results, "74879", &["persona5u"]);
    let results = ids(&engine, "zelda tears", 5);
    above(&results, "zeldaoot", &["tears"]);
    // A different number sinks, not out.
    let results = ids(&engine, "mega man x5", 5);
    above(&results, "mmx5", &["mmx4", "mm5"]);
}

#[test]
fn resident_evil_lists_the_series() {
    let engine = engine();
    let mut results = ids(&engine, "resident evil", 3);
    // The game titled exactly so first (its priors are close to the
    // others'), then the series.
    assert_eq!(results[0], "re", "{results:?}");
    results.sort();
    assert_eq!(results, ["re", "re2", "re4"]);
}

#[test]
fn extreme_priors_never_turn_a_worse_match_into_a_better_one() {
    // The right games at the bottom of the prior's range, the distractors
    // at the top.
    let mut documents = catalogue();
    for document in &mut documents {
        document.rank.prior = match document.id.as_str() {
            "26775" | "287850" | "153639" | "1517" | "221394" | "379" => 0.0,
            _ => 1.0,
        };
    }
    let engine = Engine::build(documents).unwrap();
    let results = ids(&engine, "shin megami tensei v", 10);
    assert_eq!(&results[..2], ["26775", "287850"], "{results:?}");
    above(&results, "153639", &["9927", "74879"]);
    let results = ids(&engine, "pokemon em", 10);
    // Both at prior 0: their order is the text's; both before every
    // distractor at prior 1.
    let mut first_two = results[..2].to_vec();
    first_two.sort();
    assert_eq!(first_two, ["1517", "221394"], "{results:?}");
    for right in ["1517", "221394"] {
        above(&results, right, &["348523", "ems", "12515"]);
    }
    assert_eq!(ids(&engine, "metal gear solid 3", 1), ["379"]);
}

#[test]
fn the_prior_still_orders_equal_matches() {
    let engine = engine();
    // Both titles read "pokemon em..."; the more trusted game first.
    let results = ids(&engine, "pokemon em", 5);
    above(&results, "1517", &["221394"]);
    let mut documents = catalogue();
    for document in &mut documents {
        if document.id == "221394" {
            document.rank.prior = 1.0;
        }
        if document.id == "1517" {
            document.rank.prior = 0.0;
        }
    }
    let engine = Engine::build(documents).unwrap();
    let results = ids(&engine, "pokemon em", 5);
    above(&results, "221394", &["1517"]);
}

#[test]
fn another_field_is_related_not_a_name() {
    // A series in a field of its own: the game is related to the words, not
    // called by them.
    let mut documents = catalogue();
    documents.push(Document {
        id: "series-only".into(),
        kind: "game".into(),
        fields: vec![
            Field {
                name: "name".into(),
                text: "Catherine".into(),
            },
            Field {
                name: "series".into(),
                text: "Shin Megami Tensei V".into(),
            },
        ],
        aliases: vec![],
        rank: Rank {
            prior: 1.0,
            visibility: Visibility::Normal,
        },
    });
    let engine = Engine::build(documents).unwrap();
    let results = ids(&engine, "shin megami tensei v", 10);
    assert_eq!(results[0], "26775", "{results:?}");
    above(&results, "153639", &["series-only"]);
}

#[test]
fn a_typo_in_one_word_does_not_beat_every_word_right() {
    let mut documents = catalogue();
    // "Pokemon Emeralt" is a typo away from what is typed, and trusted more.
    documents.push(game("emeralt", "Pokemon Emeralt Shards", &[], 1.0));
    let engine = Engine::build(documents).unwrap();
    let results = ids(&engine, "pokemon emerald", 5);
    assert_eq!(results[0], "1517", "{results:?}");
}

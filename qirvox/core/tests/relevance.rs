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

#[test]
fn skipping_never_changes_the_page() {
    // Documents are skipped once even a perfect match on the words they have
    // could not reach the page; scoring every one must give the same page.
    let mut documents = catalogue();
    // Enough documents for the skipping to start.
    for i in 0..400 {
        documents.push(game(
            &format!("filler-{i}"),
            &format!("The Filler Game {i} Edition"),
            &[],
            (i % 97) as f32 / 100.0,
        ));
    }
    let engine = Engine::build(documents).unwrap();
    for query in [
        "the",
        "th",
        "t",
        "the filler",
        "the filler gam",
        "filler 7",
        "pokemon em",
        "shin megami tensei v",
        "100 the cats",
        "gta",
        "gta v",
        "ff7",
        "codename d",
        "the expend",
        "witchr 3",
        "mega man x5",
        "zelda ocar",
        "s",
        "re",
    ] {
        for limit in [1, 5, 12] {
            let quick = engine.search(
                query,
                &SearchOptions {
                    limit,
                    ..SearchOptions::default()
                },
            );
            let full = engine.search(
                query,
                &SearchOptions {
                    limit,
                    exhaustive: true,
                    ..SearchOptions::default()
                },
            );
            assert_eq!(quick.hits, full.hits, "{query} (limit {limit})");
        }
    }
}

#[test]
fn hostile_queries_are_answered_safely_and_quickly() {
    let engine = engine();
    let huge = "pokemon ".repeat(150_000);
    let many_words = (0..5_000)
        .map(|i| format!("w{i}"))
        .collect::<Vec<_>>()
        .join(" ");
    let cases: Vec<String> = vec![
        String::new(),
        huge,
        many_words,
        "a".repeat(100_000),
        "gta ".repeat(3_000),
        "\u{200b}\u{200d}\u{feff}".into(),
        "\u{0301}\u{0301}\u{0301}".into(),
        "pok\u{0000}emon".into(),
        "مرحبا بالعالم".into(),
        "🎮🕹️👾".into(),
        "ゼルダの伝説".into(),
        "ＰＯＫＥＭＯＮ　ＥＭ".into(),
        "İstanbul ı".into(),
        "ꝏ ǅ ﬁ ﬀ".into(),
        "0".repeat(50),
        "99999999999999999999 99999".into(),
        "x".into(),
        "-".repeat(1_000),
    ];
    for query in &cases {
        let started = std::time::Instant::now();
        let result = engine.search(
            query,
            &SearchOptions {
                limit: 20,
                explain: true,
                ..SearchOptions::default()
            },
        );
        assert!(
            started.elapsed().as_millis() < 500,
            "{} chars took {:?}",
            query.len(),
            started.elapsed()
        );
        assert!(
            result.hits.iter().all(|h| (0.0..=1.0).contains(&h.score)),
            "{query:?}"
        );
    }
    // Width-folded, the query still reads as typed.
    assert_eq!(ids(&engine, "ＰＯＫＥＭＯＮ　ＥＭ", 1), ["1517"]);
}

#[test]
fn a_crafted_snapshot_is_refused_without_allocating_its_claims() {
    // Valid magic, version and checksum, and a document count of four
    // billion with nothing after it.
    let mut body = b"QIRVOX\0\0".to_vec();
    body.extend(1u32.to_le_bytes());
    body.extend(0u32.to_le_bytes());
    body.extend(u32::MAX.to_le_bytes());
    let crc = crc32fast_hash(&body);
    body.extend(crc.to_le_bytes());
    assert!(qirvox::Index::from_snapshot(&body).is_err());
}

/// CRC-32 (IEEE), as the snapshot writes it.
fn crc32fast_hash(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for byte in bytes {
        crc ^= *byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

/// Real records for the abbreviations and short queries: acronyms derived
/// from titles (no alias says them), and the distractors each one met.
fn abbreviations() -> Engine {
    // Without the fixture's own Final Fantasy VII, whose aliases say "FF7".
    let mut documents: Vec<Document> = catalogue().into_iter().filter(|d| d.id != "ff7").collect();
    documents.extend([
        game("11169", "Final Fantasy VII Remake", &["FF7R"], 1.0),
        game("427", "Final Fantasy VII", &["FFVII"], 0.9039),
        game("359", "Final Fantasy XV", &["FFXV"], 1.0),
        game("733", "Grand Theft Auto: Vice City", &[], 0.95),
        game("twsh", "The Witch's House", &[], 0.5021),
        game("botw", "The Legend of Zelda: Breath of the Wild", &[], 1.0),
        game("loz", "The Legend of Zelda", &[], 0.9),
        game("aw", "Arkham Wars", &[], 0.6),
        game("map", "Map", &[], 0.24),
        game("maple", "MapleStory", &[], 0.6048),
        game("poed", "PO'ed", &[], 0.4064),
        game("portal", "Portal", &[], 1.0),
        game("blood", "Blood Strike", &[], 0.5633),
        game("bloo", "Bloo Kid", &[], 0.4288),
        game("digging", "A Game About Digging A Hole", &[], 0.6316),
        game("gae", "Galactic Arena Elite", &[], 0.3),
    ]);
    Engine::build(documents).unwrap()
}

#[test]
fn acronyms_are_derived_from_titles() {
    let engine = abbreviations();
    // No alias says these: the titles' initials do.
    // A possessive's "s" is not a word: The Witch's House is "twh".
    assert_eq!(ids(&engine, "twh", 1), ["twsh"]);
    assert_eq!(ids(&engine, "tlozbotw", 1), ["botw"]);
    let gta = ids(&engine, "gta", 5);
    assert!(gta.contains(&"733".to_string()), "{gta:?}");
    // With the sequel number, typed joined or apart, in either numeral.
    for query in ["gta 5", "gta v", "gtav", "gta5"] {
        assert_eq!(ids(&engine, query, 1), ["1020"], "{query}");
    }
}

#[test]
fn the_whole_name_abbreviated_beats_one_that_starts_with_it() {
    let engine = abbreviations();
    // "ffx" is all of Final Fantasy X's initials, only the start of XV's.
    assert_eq!(ids(&engine, "ffx", 1), ["418"]);
    // "ff7" is all of Final Fantasy VII's, only the start of the Remake's.
    for query in ["ff7", "ff vii", "ffvii"] {
        assert_eq!(ids(&engine, query, 1), ["427"], "{query}");
    }
    let first = hits(&engine, "ff7", 1).remove(0).explain.unwrap();
    assert_eq!(first.class, "exact acronym");
}

#[test]
fn a_short_last_word_is_a_prefix_as_much_as_a_word() {
    let engine = abbreviations();
    // A game named "Map" does not hide MapleStory, more trusted, from "map".
    assert_eq!(ids(&engine, "map", 1), ["maple"]);
    assert_eq!(ids(&engine, "po", 1), ["portal"]);
    // Typed to five letters a word is taken as finished again.
    assert_eq!(ids(&engine, "portal", 1), ["portal"]);
}

#[test]
fn two_letters_are_a_prefix_before_they_are_initials() {
    let engine = abbreviations();
    // "aw" fits Arkham Wars as initials; a title starting with "aw..." is
    // what two letters most often are on the way to. None here, so the
    // initials answer; and they never outrank a name the letters start.
    let aw = ids(&engine, "aw", 3);
    assert_eq!(aw.first().map(String::as_str), Some("aw"), "{aw:?}");
    let explain = hits(&engine, "aw", 1).remove(0).explain.unwrap();
    assert_eq!(explain.levels.certainty, 0);
}

#[test]
fn a_finished_four_letter_word_may_carry_a_typo() {
    let engine = abbreviations();
    // "bloo" is followed by another word: typed in full, a typo away from
    // "blood". As the last word it would be the start of "bloo kid".
    assert_eq!(ids(&engine, "bloo strike", 1), ["blood"]);
    // Alone and last it is open: Bloo Kid and the start of Blood Strike
    // alike, for trust to order.
    let mut alone = ids(&engine, "bloo", 2);
    alone.sort();
    assert_eq!(alone, ["bloo", "blood"]);
}

#[test]
fn initials_of_unrelated_names_do_not_decide_which_word_is_required() {
    let engine = abbreviations();
    // "gae" is Galactic Arena Elite's initials and a typo of "game": the
    // game typed with the typo must still be found.
    let results = ids(&engine, "a gae about digging a hole", 3);
    assert_eq!(
        results.first().map(String::as_str),
        Some("digging"),
        "{results:?}"
    );
}

#[test]
fn a_word_typed_singular_finds_the_plural_title() {
    // "five night" is how Five Nights at Freddy's is typed half the time.
    // Titles with the word "Night" exactly were first: the series only had
    // it as the start of "Nights", a level below, and no trust could cross.
    let mut documents = catalogue();
    documents.extend([
        game(
            "8499",
            "Five Nights at Freddy's",
            &["FNaF", "FNaF 1"],
            0.7547,
        ),
        game("9195", "Five Nights at Freddy's 2", &["FNaF 2"], 0.7253),
        game(
            "103629",
            "Ultimate Custom Night",
            &["Five Nights at Freddy's: Custom Night"],
            0.5947,
        ),
        game("250124", "Five Night At Lego World", &[], 0.2),
        game("240312", "Five Nights at Freddy's: Killer Night", &[], 0.23),
    ]);
    let engine = Engine::build(documents).unwrap();
    // Last, still being typed; followed by more; and the plural typed.
    for query in [
        "five night",
        "five night at",
        "five night at freddy",
        "five nights",
    ] {
        let results = ids(&engine, query, 5);
        assert_eq!(results[0], "8499", "{query}: {results:?}");
        above(&results, "9195", &["250124", "240312"]);
    }
    // The singular title still answers its own name typed whole.
    assert_eq!(ids(&engine, "five night at lego world", 1), ["250124"]);
    // A typo of a word that is a word of its own is a weaker guess than the
    // word itself: "night" is not read as "knight".
    let explain = hits(&engine, "five night", 1).remove(0).explain.unwrap();
    assert_eq!(explain.typos, 0);
}

#[test]
fn a_word_lost_to_typos_is_tried_with_one_more_and_a_number_never_stands_alone() {
    // "bayoenta" is two edits from "bayonetta", one more than eight letters
    // are allowed. Lost, it left "2" to answer with every sequel in the
    // catalogue, the most popular first.
    let mut documents = catalogue();
    documents.extend([
        game("2135", "Bayonetta 2", &[], 0.8058),
        game("2136", "Bayonetta", &[], 0.8507),
        game("hl2", "Half-Life 2", &[], 1.0),
        game("portal2", "Portal 2", &[], 1.0),
    ]);
    let engine = Engine::build(documents).unwrap();
    assert_eq!(ids(&engine, "bayoenta 2", 1), ["2135"]);
    assert_eq!(ids(&engine, "bayoenta", 1), ["2136"]);
    // A word found nowhere, even with more typos, and a number: no list of
    // every game with a 2.
    let results = ids(&engine, "qqqqzzzz 2", 10);
    assert!(results.is_empty(), "{results:?}");
    // One more typo only when nothing else matched: a word with its own
    // answers keeps them.
    let first = hits(&engine, "bayonetta 2", 1).remove(0).explain.unwrap();
    assert_eq!(first.typos, 0);
}

#[test]
fn a_long_list_starts_with_the_search_box_page() {
    // A catalogue asks for thousands of ids to filter and paginate. Deciding
    // fallback documents and partial matches for all of them let obscure
    // bundles and one-word matches into its first page, which the search
    // box, asking for a page, never shows. With the page given, the first
    // page of the long list is the search box's list.
    let mut documents = catalogue();
    for i in 0..30 {
        documents.push(game(
            &format!("ed{i}"),
            &format!("Persona 4 Golden Edition {i}"),
            &[],
            0.5,
        ));
    }
    let mut bundle = game(
        "bundle",
        "Persona 3 Portable & Persona 4 Golden Bundle",
        &[],
        0.12,
    );
    bundle.rank.visibility = Visibility::Fallback;
    documents.push(bundle);
    documents.push(game("p4g", "Persona 4 Golden", &[], 0.83));
    let engine = Engine::build(documents).unwrap();
    for query in ["persona 4 golden", "persona golden", "golden"] {
        let short = engine.search(
            query,
            &SearchOptions {
                limit: 24,
                ..SearchOptions::default()
            },
        );
        let long = engine.search(
            query,
            &SearchOptions {
                limit: 2400,
                page: Some(24),
                ..SearchOptions::default()
            },
        );
        let short: Vec<&str> = short.hits.iter().map(|h| h.id.as_str()).collect();
        let long: Vec<&str> = long
            .hits
            .iter()
            .take(short.len())
            .map(|h| h.id.as_str())
            .collect();
        assert_eq!(long, short, "{query}");
    }
    let long = engine.search(
        "persona 4 golden",
        &SearchOptions {
            limit: 2400,
            page: Some(24),
            ..SearchOptions::default()
        },
    );
    assert!(long.hits.iter().all(|h| h.id != "bundle"));
    assert_eq!(long.hits[0].id, "p4g");
}

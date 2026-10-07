//! A small catalogue for the tests: the games behind the hard queries, and
//! the distractors that make them hard.

#![allow(dead_code)]

use qirvox::{Document, Engine, Field, Rank, SearchOptions, Visibility};

pub fn game(
    id: &str,
    name: &str,
    aliases: &[&str],
    prior: f32,
    visibility: Visibility,
) -> Document {
    Document {
        id: id.to_string(),
        kind: "game".to_string(),
        fields: vec![Field {
            name: "name".into(),
            text: name.to_string(),
        }],
        aliases: aliases.iter().map(|a| a.to_string()).collect(),
        rank: Rank { prior, visibility },
    }
}

pub fn documents() -> Vec<Document> {
    use Visibility::{ExactOnly, Fallback, Normal};
    let n =
        |id: &str, name: &str, aliases: &[&str], prior: f32| game(id, name, aliases, prior, Normal);
    vec![
        n("mmx", "Mega Man X", &["Rockman X"], 0.80),
        n("mmx4", "Mega Man X4", &["Rockman X4"], 0.75),
        n("mmx5", "Mega Man X5", &["Rockman X5"], 0.67),
        n("mm5", "Mega Man 5", &["Rockman 5"], 0.67),
        n("mm", "Mega Man", &["Rockman"], 0.72),
        n(
            "mmbn5",
            "Mega Man Battle Network 5: Team Protoman",
            &[],
            0.51,
        ),
        game(
            "mmx5ip",
            "Mega Man X5 Improvement Project",
            &[],
            0.05,
            Fallback,
        ),
        n("p5", "Persona 5", &["Shin Megami Tensei: Persona 5"], 1.0),
        n("smt5", "Shin Megami Tensei V", &[], 0.8),
        n("w1", "The Witcher", &[], 0.9),
        n("w2", "The Witcher 2: Assassins of Kings", &[], 0.92),
        n(
            "w3",
            "The Witcher 3: Wild Hunt",
            &["Witcher III", "TW3"],
            1.0,
        ),
        n(
            "w3bw",
            "The Witcher 3: Wild Hunt - Blood and Wine",
            &[],
            0.82,
        ),
        n("wr", "WitchRider", &[], 0.3),
        n("wh3", "Witch & Hero III", &[], 0.27),
        n(
            "ff6",
            "Final Fantasy VI",
            &["FF6", "Final Fantasy III"],
            0.9,
        ),
        n(
            "ff7",
            "Final Fantasy VII",
            &["FF7", "FFVII", "Final Fantasy 7"],
            0.9,
        ),
        n("ff8", "Final Fantasy VIII", &["FF8"], 0.88),
        n("ff10", "Final Fantasy X", &["FFX"], 0.9),
        n(
            "gta5",
            "Grand Theft Auto V",
            &["GTA V", "GTA 5", "Grand Theft Auto 5"],
            1.0,
        ),
        n("gtavc", "Grand Theft Auto: Vice City", &["GTA VC"], 1.0),
        n("gtasa", "Grand Theft Auto: San Andreas", &["GTA SA"], 1.0),
        n("re4", "Resident Evil 4", &["RE4", "Biohazard 4"], 0.95),
        n("re", "Resident Evil", &["Biohazard"], 0.95),
        n("re8", "Resident Evil Village", &["RE8"], 0.94),
        n("ds1", "Dark Souls", &[], 0.98),
        n("ds2", "Dark Souls II", &["Dark Souls 2"], 0.97),
        n("ds3", "Dark Souls III", &["Dark Souls 3", "DS3"], 0.99),
        n(
            "mc",
            "Minecraft",
            &["MC", "Minecraft: Bedrock Edition"],
            0.77,
        ),
        n("mcd", "Minecraft Dungeons", &[], 0.6),
        n(
            "cs2",
            "Counter-Strike 2",
            &["CS2", "Counter Strike 2"],
            0.78,
        ),
        n("csgo", "Counter-Strike: Global Offensive", &["CS:GO"], 0.95),
        n("pkme", "Pokémon Emerald Version", &["Pokémon Emerald"], 0.8),
        n("pkmr", "Pokémon Ruby Version", &[], 0.8),
        n("pkmy", "Pokémon Yellow Version", &[], 0.8),
        n(
            "botw",
            "The Legend of Zelda: Breath of the Wild",
            &["BOTW"],
            0.99,
        ),
        n(
            "oot",
            "The Legend of Zelda: Ocarina of Time",
            &["OOT"],
            0.98,
        ),
        n("loz", "The Legend of Zelda", &[], 0.89),
        n("zelda", "Zelda", &[], 0.27),
        n("jelda", "Jelda", &[], 0.30),
        n("smb3", "Super Mario Bros. 3", &[], 0.95),
        n("sm64", "Super Mario 64", &[], 0.97),
        n("mk8", "Mario Kart 8", &[], 0.9),
        game("mariomod", "Mario", &[], 0.02, Fallback),
        n("ct", "Chrono Trigger", &[], 0.95),
        n("ctr", "Chrono Trip", &[], 0.1),
        n("portal", "Portal", &[], 1.0),
        n("portal2", "Portal 2", &[], 1.0),
        n("portalk", "Portal Knights", &[], 0.6),
        n("prototype", "Prototype", &[], 0.8),
        game("op", "Obscure Prototype", &[], 0.0, ExactOnly),
        n("theend", "The End Is Nigh", &[], 0.5),
    ]
}

pub fn catalogue() -> Engine {
    Engine::build(documents()).expect("fixture catalogue")
}

/// Titles of the first `n` results: the fixture's own spelling (the engine
/// keeps titles folded), or the folded title for documents added in a test.
pub fn top_n(engine: &Engine, query: &str, n: usize) -> Vec<String> {
    let names: std::collections::HashMap<String, String> = documents()
        .into_iter()
        .map(|d| (d.id, d.fields[0].text.clone()))
        .collect();
    let options = SearchOptions {
        limit: n,
        ..SearchOptions::default()
    };
    engine
        .search(query, &options)
        .hits
        .into_iter()
        .map(|hit| {
            names.get(&hit.id).cloned().unwrap_or_else(|| {
                let stored = engine.document(&hit.id).expect("hit is indexed").fields[0]
                    .text
                    .clone();
                let mut chars = stored.chars();
                chars
                    .next()
                    .map_or(String::new(), |c| c.to_uppercase().chain(chars).collect())
            })
        })
        .collect()
}

/// The first result of a normal page (12): a page of one would never bring
/// in the partial matches the ranking has to put below it.
pub fn top(engine: &Engine, query: &str) -> String {
    top_n(engine, query, 12)
        .into_iter()
        .next()
        .unwrap_or_default()
}

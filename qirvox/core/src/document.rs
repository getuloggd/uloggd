//! What the engine indexes: a searchable document, of any kind.
//!
//! The engine knows nothing about games, users or lists. An adapter (the game
//! adapter is the first, scripts/qirvox/game-documents.mts) turns a row of the
//! source of truth into this shape and decides, by the product's rules, the
//! two numbers ranking reads: how much to trust the document before any text
//! matches (prior) and when it may appear at all (visibility).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Document {
    /// The source of truth's id, returned as is.
    pub id: String,
    /// What the document is ("game"); a search can be limited to some kinds.
    pub kind: String,
    /// Searchable text, the first being the document's own title. Later
    /// fields count like aliases.
    pub fields: Vec<Field>,
    /// Other names the document is known by ("GTA V", "FF7").
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub rank: Rank,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Field {
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rank {
    /// Trust before any text matches, 0 to 1. Orders documents whose text
    /// matches about equally well; never outweighs a clearly better match.
    #[serde(default)]
    pub prior: f32,
    /// When the document may appear.
    #[serde(default = "Visibility::default")]
    pub visibility: Visibility,
}

impl Default for Rank {
    fn default() -> Self {
        Rank {
            prior: 0.0,
            visibility: Visibility::Normal,
        }
    }
}

/// When a document may appear in results.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Visibility {
    /// Only when the query is one of its names exactly.
    ExactOnly,
    /// Only while normal documents do not fill the requested results.
    Fallback,
    #[default]
    Normal,
}

impl Visibility {
    pub(crate) fn code(self) -> u8 {
        match self {
            Visibility::ExactOnly => 0,
            Visibility::Fallback => 1,
            Visibility::Normal => 2,
        }
    }

    pub(crate) fn from_code(code: u8) -> Option<Self> {
        match code {
            0 => Some(Visibility::ExactOnly),
            1 => Some(Visibility::Fallback),
            2 => Some(Visibility::Normal),
            _ => None,
        }
    }
}

impl Document {
    /// Every name of the document, its own title first.
    pub fn titles(&self) -> impl Iterator<Item = &str> {
        self.fields
            .iter()
            .map(|f| f.text.as_str())
            .chain(self.aliases.iter().map(String::as_str))
    }

    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.id.is_empty() || self.id.len() > 128 {
            return Err("a document id has 1 to 128 bytes".into());
        }
        if self.kind.is_empty() || self.kind.len() > 32 {
            return Err(format!("document {}: a kind has 1 to 32 bytes", self.id));
        }
        if self.fields.is_empty() {
            return Err(format!("document {}: at least one field", self.id));
        }
        if !(0.0..=1.0).contains(&self.rank.prior) || self.rank.prior.is_nan() {
            return Err(format!("document {}: prior is between 0 and 1", self.id));
        }
        Ok(())
    }
}

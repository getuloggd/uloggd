//! Snapshots: the index's documents on disk, from which it is rebuilt.
//!
//! What is written is the input, not the derived structures: each live
//! document's id, kind, prior, visibility and folded titles. Loading
//! rebuilds the term dictionary, postings and keys from them, which is the
//! same code path as building from the source of truth, so a snapshot can
//! never hold structures that disagree with the code reading them. The cost
//! is the build time, measured in docs/qirvox/benchmarks.md; persisting the
//! derived structures is the next step only if that time starts to matter.
//!
//! Layout (little-endian):
//!
//! ```text
//! magic    8 bytes  "QIRVOX\0\0"
//! version  u32      1
//! kinds    u32 count, then per kind: u16 length, UTF-8 bytes
//! docs     u32 count, then per document:
//!            u16 id length, id bytes, u16 kind, f32 prior, u8 visibility,
//!            u16 titles, then per title: u8 role, u32 length, folded bytes
//! crc32    u32      of every byte before it
//! ```
//!
//! Written to a temporary file, flushed and renamed over the old one, so a
//! crash leaves the previous snapshot whole.

use std::fs::{self, File};
use std::io::{BufWriter, Read, Write};
use std::path::Path;

use crate::document::{Document, Field, Rank, Visibility};
use crate::index::{Index, IndexError, TitleRole};

const MAGIC: &[u8; 8] = b"QIRVOX\0\0";
const VERSION: u32 = 1;

#[derive(Debug)]
pub enum StorageError {
    Io(std::io::Error),
    Corrupt(String),
    Index(IndexError),
}

impl std::fmt::Display for StorageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StorageError::Io(e) => write!(f, "snapshot I/O: {e}"),
            StorageError::Corrupt(m) => write!(f, "snapshot is corrupt: {m}"),
            StorageError::Index(e) => write!(f, "snapshot rebuild: {e}"),
        }
    }
}
impl std::error::Error for StorageError {}
impl From<std::io::Error> for StorageError {
    fn from(e: std::io::Error) -> Self {
        StorageError::Io(e)
    }
}

impl Index {
    /// The document as stored: its folded titles, own title first.
    pub fn document(&self, id: &str) -> Option<Document> {
        self.ids
            .get(&self.docs, id)
            .map(|doc| self.stored_document(doc))
    }

    pub(crate) fn stored_document(&self, doc: u32) -> Document {
        let record = &self.docs[doc as usize];
        let mut fields = Vec::new();
        let mut aliases = Vec::new();
        for title in self.doc_titles(doc) {
            let text = self.title_text(title).to_string();
            match self.titles[title as usize].role {
                TitleRole::Primary => fields.insert(
                    0,
                    Field {
                        name: "title".into(),
                        text,
                    },
                ),
                TitleRole::Field => fields.push(Field {
                    name: "field".into(),
                    text,
                }),
                TitleRole::Alias => aliases.push(text),
            }
        }
        Document {
            id: record.id.to_string(),
            kind: self.kinds[record.kind as usize].to_string(),
            fields,
            aliases,
            rank: Rank {
                prior: record.prior,
                visibility: record.visibility,
            },
        }
    }

    /// Every live document as stored.
    pub fn documents(&self) -> impl Iterator<Item = Document> + '_ {
        self.live_docs().map(|doc| self.stored_document(doc))
    }

    /// Writes a snapshot, replacing `path` only once it is complete.
    pub fn save(&self, path: &Path) -> Result<u64, StorageError> {
        let temporary = path.with_extension("tmp");
        let mut out =
            Crc32Writer::new(BufWriter::with_capacity(1 << 20, File::create(&temporary)?));
        out.write_all(MAGIC)?;
        out.write_all(&VERSION.to_le_bytes())?;
        out.write_all(&(self.kinds.len() as u32).to_le_bytes())?;
        for kind in &self.kinds {
            write_short(&mut out, kind.as_bytes())?;
        }
        out.write_all(&(self.live as u32).to_le_bytes())?;
        for doc in self.live_docs() {
            let record = &self.docs[doc as usize];
            write_short(&mut out, record.id.as_bytes())?;
            out.write_all(&record.kind.to_le_bytes())?;
            out.write_all(&record.prior.to_le_bytes())?;
            out.write_all(&[record.visibility.code()])?;
            out.write_all(&record.title_count.to_le_bytes())?;
            for title in self.doc_titles(doc) {
                let text = self.title_text(title).as_bytes();
                out.write_all(&[self.titles[title as usize].role.code()])?;
                out.write_all(&(text.len() as u32).to_le_bytes())?;
                out.write_all(text)?;
            }
        }
        let (mut inner, crc, bytes) = out.finish();
        inner.write_all(&crc.to_le_bytes())?;
        let file = inner.into_inner().map_err(|e| e.into_error())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)?;
        Ok(bytes + 4)
    }

    /// Reads a snapshot and rebuilds the index from it.
    pub fn load(path: &Path) -> Result<Index, StorageError> {
        let mut bytes = Vec::new();
        File::open(path)?.read_to_end(&mut bytes)?;
        Index::from_snapshot(&bytes)
    }

    pub fn from_snapshot(bytes: &[u8]) -> Result<Index, StorageError> {
        if bytes.len() < MAGIC.len() + 12 {
            return Err(StorageError::Corrupt("too short".into()));
        }
        let (body, trailer) = bytes.split_at(bytes.len() - 4);
        let expected = u32::from_le_bytes(trailer.try_into().unwrap());
        if crc32fast::hash(body) != expected {
            return Err(StorageError::Corrupt("checksum mismatch".into()));
        }
        let mut r = Reader { bytes: body, at: 0 };
        if r.take(8)? != MAGIC {
            return Err(StorageError::Corrupt("not a Qirvox snapshot".into()));
        }
        let version = r.u32()?;
        if version != VERSION {
            return Err(StorageError::Corrupt(format!(
                "version {version}, this build reads {VERSION}"
            )));
        }
        let kinds: Vec<String> = (0..r.u32()?)
            .map(|_| r.short_string())
            .collect::<Result<_, _>>()?;
        let count = r.u32()? as usize;
        // A document takes eleven bytes at least: the count cannot ask for
        // more room than the file could fill, whatever it says.
        let mut documents = Vec::with_capacity(count.min(body.len() / 11));
        for _ in 0..count {
            let id = r.short_string()?;
            let kind = kinds
                .get(r.u16()? as usize)
                .ok_or_else(|| StorageError::Corrupt("unknown kind".into()))?
                .clone();
            let prior = f32::from_le_bytes(r.take(4)?.try_into().unwrap());
            let visibility = Visibility::from_code(r.u8()?)
                .ok_or_else(|| StorageError::Corrupt("unknown visibility".into()))?;
            let mut fields = Vec::new();
            let mut aliases = Vec::new();
            for _ in 0..r.u16()? {
                let role = TitleRole::from_code(r.u8()?)
                    .ok_or_else(|| StorageError::Corrupt("unknown role".into()))?;
                let length = r.u32()? as usize;
                let text = std::str::from_utf8(r.take(length)?)
                    .map_err(|_| StorageError::Corrupt("title is not UTF-8".into()))?
                    .to_string();
                match role {
                    TitleRole::Primary => fields.insert(
                        0,
                        Field {
                            name: "title".into(),
                            text,
                        },
                    ),
                    TitleRole::Field => fields.push(Field {
                        name: "field".into(),
                        text,
                    }),
                    TitleRole::Alias => aliases.push(text),
                }
            }
            documents.push(Document {
                id,
                kind,
                fields,
                aliases,
                rank: Rank { prior, visibility },
            });
        }
        if r.at != body.len() {
            return Err(StorageError::Corrupt("trailing bytes".into()));
        }
        Index::build(documents).map_err(StorageError::Index)
    }
}

fn write_short(out: &mut impl Write, bytes: &[u8]) -> std::io::Result<()> {
    let length = u16::try_from(bytes.len())
        .map_err(|_| std::io::Error::other("string longer than 65535 bytes"))?;
    out.write_all(&length.to_le_bytes())?;
    out.write_all(bytes)
}

struct Crc32Writer<W: Write> {
    inner: W,
    hasher: crc32fast::Hasher,
    bytes: u64,
}

impl<W: Write> Crc32Writer<W> {
    fn new(inner: W) -> Self {
        Crc32Writer {
            inner,
            hasher: crc32fast::Hasher::new(),
            bytes: 0,
        }
    }
    fn finish(self) -> (W, u32, u64) {
        (self.inner, self.hasher.finalize(), self.bytes)
    }
}

impl<W: Write> Write for Crc32Writer<W> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let written = self.inner.write(buf)?;
        self.hasher.update(&buf[..written]);
        self.bytes += written as u64;
        Ok(written)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.inner.flush()
    }
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, length: usize) -> Result<&'a [u8], StorageError> {
        let end = self
            .at
            .checked_add(length)
            .filter(|e| *e <= self.bytes.len());
        let end = end.ok_or_else(|| StorageError::Corrupt("truncated".into()))?;
        let slice = &self.bytes[self.at..end];
        self.at = end;
        Ok(slice)
    }
    fn u8(&mut self) -> Result<u8, StorageError> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, StorageError> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    fn u32(&mut self) -> Result<u32, StorageError> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn short_string(&mut self) -> Result<String, StorageError> {
        let length = self.u16()? as usize;
        std::str::from_utf8(self.take(length)?)
            .map(str::to_string)
            .map_err(|_| StorageError::Corrupt("string is not UTF-8".into()))
    }
}

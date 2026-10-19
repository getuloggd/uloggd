//! EBML, the binary format under Matroska and WebM: element IDs and sizes as
//! variable-length integers, then the payload. Read strictly (an element
//! that runs past its parent is corrupt), written with the smallest sizes
//! except where a value is patched after the fact.

use crate::error::{refuse, Result};

/// An element's header and where its payload lies in the input.
#[derive(Clone, Copy, Debug)]
pub struct Element {
    pub id: u32,
    pub data: usize,
    /// None for an element of unknown size (live streaming writers).
    pub size: Option<usize>,
}

impl Element {
    pub fn end(&self) -> Option<usize> {
        self.size.map(|size| self.data + size)
    }
}

/// Reads one element header at `pos`, refusing anything that would run past
/// `end`.
pub fn header(bytes: &[u8], pos: usize, end: usize) -> Result<Element> {
    let (id, id_len) = vint(bytes, pos, end, 4, true)?;
    let (size, size_len) = vint(bytes, pos + id_len, end, 8, false)?;
    let data = pos + id_len + size_len;
    let unknown = size == (1u64 << (7 * size_len)) - 1;
    let size = if unknown {
        None
    } else {
        let size = usize::try_from(size).unwrap_or(usize::MAX);
        if size > end - data {
            refuse!(Corrupt, "element {id:#x} at {pos} runs past its parent");
        }
        Some(size)
    };
    Ok(Element {
        id: id as u32,
        data,
        size,
    })
}

/// A variable-length integer: an ID keeps its length marker, a size does
/// not.
fn vint(
    bytes: &[u8],
    pos: usize,
    end: usize,
    max_len: usize,
    keep_marker: bool,
) -> Result<(u64, usize)> {
    if pos >= end {
        refuse!(Corrupt, "element header past the end at {pos}");
    }
    let first = bytes[pos];
    let len = first.leading_zeros() as usize + 1;
    if first == 0 || len > max_len {
        refuse!(Corrupt, "invalid variable-length integer at {pos}");
    }
    if pos + len > end {
        refuse!(Corrupt, "element header past the end at {pos}");
    }
    let mut value = if keep_marker {
        u64::from(first)
    } else {
        u64::from(first) & ((1u64 << (8 - len)) - 1)
    };
    for byte in &bytes[pos + 1..pos + len] {
        value = (value << 8) | u64::from(*byte);
    }
    Ok((value, len))
}

/// The children of a sized master element, in order.
pub fn children(bytes: &[u8], parent: &Element) -> Result<Vec<Element>> {
    let Some(end) = parent.end() else {
        refuse!(Container, "element {:#x} of unknown size", parent.id);
    };
    let mut out = Vec::new();
    let mut pos = parent.data;
    while pos < end {
        let child = header(bytes, pos, end)?;
        let Some(child_end) = child.end() else {
            refuse!(Container, "element {:#x} of unknown size", child.id);
        };
        out.push(child);
        pos = child_end;
    }
    Ok(out)
}

pub fn payload<'a>(bytes: &'a [u8], element: &Element) -> &'a [u8] {
    &bytes[element.data..element.end().unwrap_or(element.data)]
}

pub fn uint(bytes: &[u8], element: &Element) -> Result<u64> {
    let data = payload(bytes, element);
    if data.len() > 8 {
        refuse!(
            Corrupt,
            "integer element {:#x} longer than 8 bytes",
            element.id
        );
    }
    Ok(data
        .iter()
        .fold(0u64, |value, byte| (value << 8) | u64::from(*byte)))
}

pub fn int(bytes: &[u8], element: &Element) -> Result<i64> {
    let data = payload(bytes, element);
    if data.len() > 8 {
        refuse!(
            Corrupt,
            "integer element {:#x} longer than 8 bytes",
            element.id
        );
    }
    if data.is_empty() {
        return Ok(0);
    }
    let unsigned = data
        .iter()
        .fold(0u64, |value, byte| (value << 8) | u64::from(*byte));
    let shift = 64 - 8 * data.len() as u32;
    Ok(((unsigned << shift) as i64) >> shift)
}

pub fn float(bytes: &[u8], element: &Element) -> Result<f64> {
    let data = payload(bytes, element);
    let value = match data.len() {
        0 => 0.0,
        4 => f64::from(f32::from_be_bytes(data.try_into().expect("4 bytes"))),
        8 => f64::from_be_bytes(data.try_into().expect("8 bytes")),
        _ => refuse!(
            Corrupt,
            "float element {:#x} of {} bytes",
            element.id,
            data.len()
        ),
    };
    if !value.is_finite() {
        refuse!(Corrupt, "float element {:#x} is not finite", element.id);
    }
    Ok(value)
}

pub fn string(bytes: &[u8], element: &Element) -> String {
    let data = payload(bytes, element);
    let end = data
        .iter()
        .position(|&byte| byte == 0)
        .unwrap_or(data.len());
    String::from_utf8_lossy(&data[..end]).into_owned()
}

// Writing.

pub fn put_id(out: &mut Vec<u8>, id: u32) {
    let len = 4 - (id.leading_zeros() as usize / 8);
    out.extend_from_slice(&id.to_be_bytes()[4 - len..]);
}

/// A size in the fewest bytes that hold it (never the all-ones pattern,
/// which means unknown).
pub fn put_size(out: &mut Vec<u8>, size: u64) {
    let mut len = 1;
    while len < 8 && size >= (1u64 << (7 * len)) - 1 {
        len += 1;
    }
    put_size_fixed(out, size, len);
}

pub fn put_size_fixed(out: &mut Vec<u8>, size: u64, len: usize) {
    let marked = size | (1u64 << (7 * len));
    out.extend_from_slice(&marked.to_be_bytes()[8 - len..]);
}

pub fn master(out: &mut Vec<u8>, id: u32, body: &[u8]) {
    put_id(out, id);
    put_size(out, body.len() as u64);
    out.extend_from_slice(body);
}

pub fn put_uint(out: &mut Vec<u8>, id: u32, value: u64) {
    let len = (8 - value.leading_zeros() as usize / 8).max(1);
    put_id(out, id);
    put_size(out, len as u64);
    out.extend_from_slice(&value.to_be_bytes()[8 - len..]);
}

/// An unsigned integer always written in eight bytes, so that its element
/// keeps its length when the value is filled in later.
pub fn put_uint8(out: &mut Vec<u8>, id: u32, value: u64) {
    put_id(out, id);
    put_size(out, 8);
    out.extend_from_slice(&value.to_be_bytes());
}

pub fn put_int(out: &mut Vec<u8>, id: u32, value: i64) {
    let mut len = 8;
    while len > 1 {
        let shift = 64 - 8 * (len - 1) as u32;
        if ((value << shift) >> shift) != value {
            break;
        }
        len -= 1;
    }
    put_id(out, id);
    put_size(out, len as u64);
    out.extend_from_slice(&value.to_be_bytes()[8 - len..]);
}

pub fn put_float(out: &mut Vec<u8>, id: u32, value: f64) {
    put_id(out, id);
    put_size(out, 8);
    out.extend_from_slice(&value.to_be_bytes());
}

pub fn put_string(out: &mut Vec<u8>, id: u32, value: &str) {
    master(out, id, value.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_round_trip() {
        for size in [
            0u64,
            1,
            126,
            127,
            128,
            16_382,
            16_383,
            1 << 20,
            (1 << 56) - 2,
        ] {
            let mut out = Vec::new();
            put_size(&mut out, size);
            let (value, len) = vint(&out, 0, out.len(), 8, false).unwrap();
            assert_eq!((value, len), (size, out.len()));
            assert_ne!(value, (1u64 << (7 * len)) - 1, "all ones reads as unknown");
        }
    }

    #[test]
    fn ids_keep_their_marker() {
        for id in [0xA3u32, 0x4286, 0x2AD7B1, 0x1A45DFA3] {
            let mut out = Vec::new();
            put_id(&mut out, id);
            assert_eq!(
                vint(&out, 0, out.len(), 4, true).unwrap(),
                (u64::from(id), out.len())
            );
        }
    }

    #[test]
    fn signed_integers_use_the_fewest_bytes() {
        for value in [
            0i64,
            1,
            -1,
            127,
            -128,
            128,
            -129,
            32_767,
            -32_768,
            i64::MAX,
            i64::MIN,
        ] {
            let mut out = Vec::new();
            put_int(&mut out, 0x75A2, value);
            let element = header(&out, 0, out.len()).unwrap();
            assert_eq!(int(&out, &element).unwrap(), value);
        }
    }

    #[test]
    fn unknown_size_is_recognised() {
        let bytes = [
            0x1F, 0x43, 0xB6, 0x75, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        ];
        let element = header(&bytes, 0, bytes.len()).unwrap();
        assert_eq!(element.id, 0x1F43B675);
        assert_eq!(element.size, None);
    }

    #[test]
    fn an_element_past_its_parent_is_corrupt() {
        let bytes = [0x42, 0x86, 0x85, 0x01];
        assert!(header(&bytes, 0, bytes.len()).is_err());
    }
}

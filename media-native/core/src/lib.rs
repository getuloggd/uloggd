//! uloggd-media: the server side of Clips. A clip is VP9 + Opus in WebM, or
//! H.264 + AAC in MP4 where the browser could not make VP9, at most 60 s,
//! 7 MiB, 1920 on the long side and 60 frames a second, with a keyframe at
//! least every 2.5 s.
//!
//! - [`probe`] parses a clip strictly and says what it is, or why it is
//!   refused ([`ClipErrorCode`]).
//! - [`sanitize`] copies it into a new file of the same container without
//!   re-encoding (cues for WebM, fast start for MP4), dropping every tag
//!   and metadata box: the place and the device a phone records, the
//!   software names.
//! - [`frames`] decodes the keyframe shown at or before given moments to
//!   RGBA, for screening and for the poster.
//!
//! No Node, HTTP or database code: `media-native/node` is the Node-API
//! adapter.

mod clip;
mod ebml;
mod error;
mod frames;
mod h264;
mod mp4;
mod webm;

pub use clip::{
    AudioCodec, Container, Probe, VideoCodec, MAX_BYTES, MAX_DURATION_NS, MAX_FRAME_RATE,
    MAX_KEYFRAME_INTERVAL_NS, MAX_SIDE, MIN_SIDE,
};
pub use error::{ClipError, ClipErrorCode, Result};
pub use frames::{Frame, MAX_TIMESTAMPS};

use clip::{summarize, Demuxed};
use error::{err, refuse};

enum Parsed {
    Webm(webm::Webm),
    Mp4(mp4::Mp4),
}

fn demux(bytes: &[u8]) -> Result<(Parsed, Demuxed)> {
    if bytes.len() > MAX_BYTES {
        refuse!(Size, "{} bytes, over {MAX_BYTES}", bytes.len());
    }
    if bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        let (webm, demuxed) = webm::parse(bytes)?;
        return Ok((Parsed::Webm(webm), demuxed));
    }
    if bytes.len() >= 8 && &bytes[4..8] == b"ftyp" {
        let (mp4, demuxed) = mp4::parse(bytes)?;
        return Ok((Parsed::Mp4(mp4), demuxed));
    }
    refuse!(Container, "neither WebM nor MP4")
}

/// Parses a clip and checks every rule; nothing is decoded.
pub fn probe(bytes: &[u8]) -> Result<Probe> {
    let (_, demuxed) = demux(bytes)?;
    summarize(&demuxed, bytes.len())
}

/// The same clip in a new file: the coded frames and audio copied as they
/// are, everything else rebuilt from what playback needs. The copy is
/// probed again and must describe the same clip; a copy over 7 MiB (an
/// input within a few kilobytes of the limit, once cues are added) is
/// refused as `clip_size`.
pub fn sanitize(bytes: &[u8]) -> Result<Vec<u8>> {
    let (parsed, demuxed) = demux(bytes)?;
    let before = summarize(&demuxed, bytes.len())?;
    let out = match parsed {
        Parsed::Webm(webm) => webm::write(bytes, &webm, clip::end(&demuxed)?),
        Parsed::Mp4(mp4) => mp4::write(bytes, &mp4)?,
    };
    let after = match probe(&out) {
        Ok(after) => after,
        Err(error) if error.code == ClipErrorCode::Size => return Err(error),
        Err(error) => refuse!(Corrupt, "the sanitized copy does not probe: {error}"),
    };
    if (Probe {
        bytes: 0,
        ..after.clone()
    }) != (Probe { bytes: 0, ..before })
    {
        return Err(err(
            ClipErrorCode::Corrupt,
            format!("the sanitized copy describes another clip: {after:?}"),
        ));
    }
    Ok(out)
}

/// The keyframe shown at or before each of `timestamps_ms` (milliseconds,
/// at most [`MAX_TIMESTAMPS`]), as RGBA scaled so its longer side is at most
/// `max_side`, one frame per moment in the order asked. The clip is checked
/// first: nothing that fails [`probe`] is decoded.
pub fn frames(bytes: &[u8], timestamps_ms: &[f64], max_side: u32) -> Result<Vec<Frame>> {
    let (_, demuxed) = demux(bytes)?;
    summarize(&demuxed, bytes.len())?;
    frames::frames(bytes, &demuxed, timestamps_ms, max_side.clamp(1, MAX_SIDE))
}

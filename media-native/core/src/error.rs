use std::fmt;

/// Why a clip is refused. Each is a stable code the API answers with
/// (`clip_container` and so on), so the browser and API clients can say what
/// to change.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClipErrorCode {
    /// Not a WebM or an MP4 this accepts: another container or brand,
    /// fragmented MP4, laced or encrypted blocks, trailing bytes, unknown
    /// structure.
    Container,
    /// A codec other than VP9 profile 0 + Opus in WebM or H.264 (8-bit
    /// 4:2:0, progressive) + AAC in MP4, or a codec in the other container.
    Codec,
    /// Not exactly one video track and at most one audio track, or anything
    /// else beside them: subtitles, attachments, chapters.
    Tracks,
    /// Longer than 60 s, empty, or a declared duration the timestamps do not
    /// agree with.
    Duration,
    /// Over 7 MiB (7,340,032 bytes).
    Size,
    /// A side over 1920 or under 16 pixels, or more than 60 frames a second.
    Dimensions,
    /// A gap of more than 2.5 s without a keyframe, or a video that does not
    /// start on one.
    Keyframes,
    /// Bytes that contradict themselves: timestamps out of order, samples
    /// outside the file, a keyframe that is not one, a frame that does not
    /// decode.
    Corrupt,
}

impl ClipErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ClipErrorCode::Container => "clip_container",
            ClipErrorCode::Codec => "clip_codec",
            ClipErrorCode::Tracks => "clip_tracks",
            ClipErrorCode::Duration => "clip_duration",
            ClipErrorCode::Size => "clip_size",
            ClipErrorCode::Dimensions => "clip_dimensions",
            ClipErrorCode::Keyframes => "clip_keyframes",
            ClipErrorCode::Corrupt => "clip_corrupt",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClipError {
    pub code: ClipErrorCode,
    /// For logs and tests: what exactly was refused. Never shown as is.
    pub detail: String,
}

impl ClipError {
    pub fn new(code: ClipErrorCode, detail: impl Into<String>) -> Self {
        ClipError {
            code,
            detail: detail.into(),
        }
    }
}

impl fmt::Display for ClipError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code.as_str(), self.detail)
    }
}

impl std::error::Error for ClipError {}

pub type Result<T> = std::result::Result<T, ClipError>;

macro_rules! refuse {
    ($code:ident, $($detail:tt)*) => {
        return Err($crate::error::ClipError::new(
            $crate::error::ClipErrorCode::$code,
            format!($($detail)*),
        ))
    };
}
pub(crate) use refuse;

pub(crate) fn err(code: ClipErrorCode, detail: impl Into<String>) -> ClipError {
    ClipError::new(code, detail)
}

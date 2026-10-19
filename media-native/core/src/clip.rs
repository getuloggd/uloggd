//! The container-independent view of a clip, and the rules every clip is
//! held to whatever it came in: what the probe answers with.

use crate::error::{refuse, Result};

/// 7 MiB: the most a clip may weigh after the browser compressed it.
pub const MAX_BYTES: usize = 7 * 1024 * 1024;
/// 60 s. The last audio frame of a 60 s trim can end a few milliseconds
/// past it (Opus and AAC frames are 20 to 23 ms), so that much is let
/// through and the duration reported as 60 s.
pub const MAX_DURATION_NS: i64 = 60_000_000_000;
const DURATION_ROUNDING_NS: i64 = 100_000_000;
/// How far the declared duration may be from what the timestamps say.
const DURATION_TOLERANCE_NS: i64 = 250_000_000;
pub const MAX_SIDE: u32 = 1920;
pub const MIN_SIDE: u32 = 16;
pub const MAX_FRAME_RATE: f64 = 60.0;
/// Average frame rates a timestamp rounding above 60 still count as 60.
const FRAME_RATE_ROUNDING: f64 = 0.5;
/// The longest stretch without a keyframe. Frames are only ever decoded
/// from a keyframe, so this bounds both how far a frame may be from the
/// moment asked for and the work a decode can cost.
pub const MAX_KEYFRAME_INTERVAL_NS: i64 = 2_500_000_000;
const KEYFRAME_ROUNDING_NS: i64 = 1_000_000;
/// The most video frames a clip within the rules can have: 60.5 frames a
/// second (60 and the rounding let through) for 60.1 s. Any more and the
/// clip is too long or too fast, whatever its timestamps say.
pub(crate) const MAX_VIDEO_FRAMES: u64 = 3636;
/// The most audio packets: 61.1 s (the clip, and a second of encoder
/// priming before it) of the shortest packets either codec makes, Opus's
/// 2.5 ms; AAC's last at least 10.7 ms.
pub(crate) const MAX_AUDIO_PACKETS: u64 = 24_440;
/// The longest a track may wait for the other at the start of an MP4 (an
/// empty edit): what an encoder's start offsets and AAC priming add up to.
pub(crate) const MAX_START_DELAY_NS: i64 = 250_000_000;

/// Refuses a track that declares more packets than a clip within the rules
/// can have, before anything is kept for each of them: as too long when
/// its own timeline already runs past 60 s, otherwise as too many frames a
/// second (video) or as corrupt (audio, whose packets are never that
/// short).
pub(crate) fn check_packet_count(video: bool, count: u64, span_ns: i64) -> Result<()> {
    let most = if video {
        MAX_VIDEO_FRAMES
    } else {
        MAX_AUDIO_PACKETS
    };
    if count <= most {
        return Ok(());
    }
    if span_ns > MAX_DURATION_NS + DURATION_ROUNDING_NS {
        refuse!(
            Duration,
            "a track of {count} packets over {} ms, past 60 s",
            span_ns / 1_000_000
        );
    }
    if video {
        refuse!(
            Dimensions,
            "{count} video frames, more than 60 s at 60 frames a second"
        );
    }
    refuse!(Corrupt, "{count} audio packets, more than 60 s can hold")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Container {
    Webm,
    Mp4,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VideoCodec {
    Vp9,
    H264,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AudioCodec {
    Opus,
    Aac,
}

impl Container {
    pub fn as_str(self) -> &'static str {
        match self {
            Container::Webm => "webm",
            Container::Mp4 => "mp4",
        }
    }
}

impl VideoCodec {
    pub fn as_str(self) -> &'static str {
        match self {
            VideoCodec::Vp9 => "vp9",
            VideoCodec::H264 => "h264",
        }
    }
}

impl AudioCodec {
    pub fn as_str(self) -> &'static str {
        match self {
            AudioCodec::Opus => "opus",
            AudioCodec::Aac => "aac",
        }
    }
}

/// A coded frame or audio packet: where its bytes are in the input and when
/// it is shown or heard, in nanoseconds on the presentation timeline.
#[derive(Clone, Copy, Debug)]
pub struct Packet {
    pub offset: usize,
    pub size: usize,
    pub pts_ns: i64,
    /// When it stops being shown or heard, where the container or the codec
    /// says.
    pub end_ns: Option<i64>,
    pub keyframe: bool,
}

/// How the decoded samples become RGB, where the container says (ITU-T
/// H.273 matrix coefficients and the range flag).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ColorInfo {
    pub matrix: Option<u8>,
    pub full_range: Option<bool>,
}

/// H.264 parameter sets (NAL units without start codes) and the size of the
/// length prefix in front of each NAL unit of a sample.
#[derive(Clone, Debug)]
pub struct H264Config {
    pub sps: Vec<Vec<u8>>,
    pub pps: Vec<Vec<u8>>,
    pub length_size: usize,
}

#[derive(Clone, Debug)]
pub struct VideoTrack {
    pub codec: VideoCodec,
    /// The coded picture, after cropping.
    pub width: u32,
    pub height: u32,
    /// As shown: with the pixel aspect ratio applied, before rotation.
    pub display_width: u32,
    pub display_height: u32,
    /// Clockwise, in degrees: 0, 90, 180 or 270.
    pub rotation: u32,
    /// In decode order.
    pub packets: Vec<Packet>,
    pub color: ColorInfo,
    pub h264: Option<H264Config>,
}

#[derive(Clone, Debug)]
pub struct AudioTrack {
    pub codec: AudioCodec,
    pub packets: Vec<Packet>,
}

#[derive(Clone, Debug)]
pub struct Demuxed {
    pub container: Container,
    pub video: VideoTrack,
    pub audio: Option<AudioTrack>,
    pub declared_duration_ns: i64,
}

/// What a clip is, once it passed every rule.
#[derive(Clone, Debug, PartialEq)]
pub struct Probe {
    pub container: Container,
    pub video_codec: VideoCodec,
    pub audio_codec: Option<AudioCodec>,
    pub width: u32,
    pub height: u32,
    /// As a player shows it: pixel aspect ratio and rotation applied.
    pub display_width: u32,
    pub display_height: u32,
    pub rotation: u32,
    pub duration_ms: u32,
    /// Frames a second on average, to two decimals.
    pub frame_rate: f64,
    pub keyframe_interval_max_ms: u32,
    pub bytes: u32,
}

/// Where each frame of the video stops being shown, in presentation order:
/// the next frame's time, and for the last one what the container says or
/// else the average frame interval.
pub(crate) fn presentation(video: &VideoTrack) -> Result<(Vec<i64>, i64)> {
    let mut times: Vec<i64> = video.packets.iter().map(|packet| packet.pts_ns).collect();
    times.sort_unstable();
    if times.windows(2).any(|pair| pair[0] == pair[1]) {
        refuse!(Corrupt, "two video frames share a timestamp");
    }
    let first = times[0];
    let last = *times.last().expect("at least one frame");
    let declared_end = video
        .packets
        .iter()
        .filter(|packet| packet.pts_ns == last)
        .find_map(|packet| packet.end_ns);
    let end = match declared_end {
        Some(end) if end > last => end,
        _ if times.len() > 1 => last + (last - first) / (times.len() as i64 - 1),
        _ => last,
    };
    Ok((times, end))
}

/// Where the clip ends: the later of its video and its audio.
pub(crate) fn end(clip: &Demuxed) -> Result<i64> {
    let (_, video_end) = presentation(&clip.video)?;
    let audio_end = clip
        .audio
        .as_ref()
        .and_then(|audio| audio.packets.last())
        .map(|last| last.end_ns.unwrap_or(last.pts_ns))
        .unwrap_or(i64::MIN);
    Ok(video_end.max(audio_end))
}

pub(crate) fn summarize(clip: &Demuxed, bytes: usize) -> Result<Probe> {
    let video = &clip.video;
    if video.packets.is_empty() {
        refuse!(Duration, "the video track has no frames");
    }
    if !video.packets[0].keyframe {
        refuse!(Keyframes, "the video does not start on a keyframe");
    }
    if video.packets.iter().any(|packet| packet.pts_ns < 0) {
        refuse!(Corrupt, "a video frame has a negative timestamp");
    }
    for side in [
        video.width,
        video.height,
        video.display_width,
        video.display_height,
    ] {
        if side < MIN_SIDE {
            refuse!(Dimensions, "a side of {side} pixels is under {MIN_SIDE}");
        }
        if side > MAX_SIDE {
            refuse!(Dimensions, "a side of {side} pixels is over {MAX_SIDE}");
        }
    }

    let (times, video_end) = presentation(video)?;
    // Audio may start before zero: the priming an AAC encoder adds is
    // edited out that way.
    if let Some(audio) = &clip.audio {
        if audio
            .packets
            .windows(2)
            .any(|pair| pair[1].pts_ns < pair[0].pts_ns)
        {
            refuse!(Corrupt, "audio timestamps go backwards");
        }
    }
    let end = end(clip)?;
    if end <= 0 {
        refuse!(Duration, "the clip lasts no time");
    }
    if end > MAX_DURATION_NS + DURATION_ROUNDING_NS {
        refuse!(Duration, "the clip lasts {} ms, over 60 s", end / 1_000_000);
    }
    if (clip.declared_duration_ns - end).abs() > DURATION_TOLERANCE_NS {
        refuse!(
            Duration,
            "the clip declares {} ms but its timestamps end at {} ms",
            clip.declared_duration_ns / 1_000_000,
            end / 1_000_000
        );
    }

    let shown_ns = (video_end - times[0]).max(1);
    let frame_rate = times.len() as f64 * 1e9 / shown_ns as f64;
    if frame_rate > MAX_FRAME_RATE + FRAME_RATE_ROUNDING {
        refuse!(Dimensions, "{frame_rate:.2} frames a second, over 60");
    }

    let mut keyframes: Vec<i64> = video
        .packets
        .iter()
        .filter(|packet| packet.keyframe)
        .map(|packet| packet.pts_ns)
        .collect();
    keyframes.sort_unstable();
    let mut gap = keyframes[0];
    for pair in keyframes.windows(2) {
        gap = gap.max(pair[1] - pair[0]);
    }
    gap = gap.max(video_end - *keyframes.last().expect("at least one keyframe"));
    if gap > MAX_KEYFRAME_INTERVAL_NS + KEYFRAME_ROUNDING_NS {
        refuse!(
            Keyframes,
            "{} ms without a keyframe, over 2500",
            gap / 1_000_000
        );
    }

    let (display_width, display_height) = if video.rotation % 180 == 90 {
        (video.display_height, video.display_width)
    } else {
        (video.display_width, video.display_height)
    };
    Ok(Probe {
        container: clip.container,
        video_codec: video.codec,
        audio_codec: clip.audio.as_ref().map(|audio| audio.codec),
        width: video.width,
        height: video.height,
        display_width,
        display_height,
        rotation: video.rotation,
        duration_ms: (((end.min(MAX_DURATION_NS) + 500_000) / 1_000_000) as u32).max(1),
        frame_rate: ((frame_rate.min(MAX_FRAME_RATE) * 100.0).round() / 100.0).max(0.01),
        keyframe_interval_max_ms: ((gap + 500_000) / 1_000_000) as u32,
        bytes: bytes as u32,
    })
}

/// The display size a pixel aspect ratio gives a coded picture: the height
/// is kept and the width follows the ratio, as players do.
pub(crate) fn aspect_display(width: u32, ratio_x: u64, ratio_y: u64) -> u32 {
    if ratio_x == 0 || ratio_y == 0 || ratio_x == ratio_y {
        return width;
    }
    ((u64::from(width) * ratio_x + ratio_y / 2) / ratio_y).max(1) as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_packet_ceilings_refuse_no_clip_the_rules_accept() {
        let longest = (MAX_DURATION_NS + DURATION_ROUNDING_NS) as f64 / 1e9;
        let frames = ((MAX_FRAME_RATE + FRAME_RATE_ROUNDING) * longest).floor() as u64;
        assert_eq!(MAX_VIDEO_FRAMES, frames);
        let packets = (MAX_DURATION_NS + DURATION_ROUNDING_NS + 1_000_000_000) / 2_500_000;
        assert_eq!(MAX_AUDIO_PACKETS, packets as u64);
        assert!(check_packet_count(true, MAX_VIDEO_FRAMES, MAX_DURATION_NS).is_ok());
        assert!(check_packet_count(false, MAX_AUDIO_PACKETS, MAX_DURATION_NS).is_ok());
    }

    #[test]
    fn too_many_packets_say_why() {
        let code = |video, count, span| check_packet_count(video, count, span).unwrap_err().code;
        use crate::error::ClipErrorCode::*;
        assert_eq!(code(true, MAX_VIDEO_FRAMES + 1, 1_000_000_000), Dimensions);
        assert_eq!(code(true, MAX_VIDEO_FRAMES + 1, 70_000_000_000), Duration);
        assert_eq!(code(false, MAX_AUDIO_PACKETS + 1, 1_000_000_000), Corrupt);
        assert_eq!(code(false, u64::from(u32::MAX), i64::MAX), Duration);
    }
}

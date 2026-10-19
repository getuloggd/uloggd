//! WebM (VP9 + Opus): read strictly into what the rules check, and written
//! back with only what playback needs. Tags, titles, dates, application
//! names, attachments and anything this does not know are never copied.

use crate::clip::{
    aspect_display, check_packet_count, AudioCodec, AudioTrack, ColorInfo, Container, Demuxed,
    Packet, VideoCodec, VideoTrack,
};
use crate::ebml::{self, Element};
use crate::error::{refuse, Result};
use shiguredo_mp4::bitstream::vp9::{self, Vp9FrameSize, Vp9FrameType};

mod id {
    pub const EBML: u32 = 0x1A45DFA3;
    pub const EBML_VERSION: u32 = 0x4286;
    pub const EBML_READ_VERSION: u32 = 0x42F7;
    pub const EBML_MAX_ID_LENGTH: u32 = 0x42F2;
    pub const EBML_MAX_SIZE_LENGTH: u32 = 0x42F3;
    pub const DOC_TYPE: u32 = 0x4282;
    pub const DOC_TYPE_VERSION: u32 = 0x4287;
    pub const DOC_TYPE_READ_VERSION: u32 = 0x4285;
    pub const VOID: u32 = 0xEC;
    pub const CRC32: u32 = 0xBF;

    pub const SEGMENT: u32 = 0x18538067;
    pub const SEEK_HEAD: u32 = 0x114D9B74;
    pub const SEEK: u32 = 0x4DBB;
    pub const SEEK_ID: u32 = 0x53AB;
    pub const SEEK_POSITION: u32 = 0x53AC;
    pub const INFO: u32 = 0x1549A966;
    pub const TIMESTAMP_SCALE: u32 = 0x2AD7B1;
    pub const DURATION: u32 = 0x4489;
    pub const MUXING_APP: u32 = 0x4D80;
    pub const WRITING_APP: u32 = 0x5741;
    pub const TRACKS: u32 = 0x1654AE6B;
    pub const TRACK_ENTRY: u32 = 0xAE;
    pub const TRACK_NUMBER: u32 = 0xD7;
    pub const TRACK_UID: u32 = 0x73C5;
    pub const TRACK_TYPE: u32 = 0x83;
    pub const FLAG_LACING: u32 = 0x9C;
    pub const DEFAULT_DURATION: u32 = 0x23E383;
    pub const CODEC_ID: u32 = 0x86;
    pub const CODEC_PRIVATE: u32 = 0x63A2;
    pub const CODEC_DELAY: u32 = 0x56AA;
    pub const SEEK_PRE_ROLL: u32 = 0x56BB;
    pub const CONTENT_ENCODINGS: u32 = 0x6D80;
    pub const TRACK_OPERATION: u32 = 0xE2;
    pub const VIDEO: u32 = 0xE0;
    pub const FLAG_INTERLACED: u32 = 0x9A;
    pub const STEREO_MODE: u32 = 0x53B8;
    pub const PIXEL_WIDTH: u32 = 0xB0;
    pub const PIXEL_HEIGHT: u32 = 0xBA;
    pub const PIXEL_CROPS: [u32; 4] = [0x54AA, 0x54BB, 0x54CC, 0x54DD];
    pub const DISPLAY_WIDTH: u32 = 0x54B0;
    pub const DISPLAY_HEIGHT: u32 = 0x54BA;
    pub const COLOUR: u32 = 0x55B0;
    pub const MATRIX_COEFFICIENTS: u32 = 0x55B1;
    pub const RANGE: u32 = 0x55B9;
    /// MatrixCoefficients to Primaries: the plain numbers of Colour, copied.
    /// MaxCLL, MaxFALL and MasteringMetadata (HDR) are not.
    pub const COLOUR_FIELDS: std::ops::RangeInclusive<u32> = 0x55B1..=0x55BB;
    pub const AUDIO: u32 = 0xE1;
    pub const SAMPLING_FREQUENCY: u32 = 0xB5;
    pub const CHANNELS: u32 = 0x9F;
    pub const BIT_DEPTH: u32 = 0x6264;
    pub const CUES: u32 = 0x1C53BB6B;
    pub const CUE_POINT: u32 = 0xBB;
    pub const CUE_TIME: u32 = 0xB3;
    pub const CUE_TRACK_POSITIONS: u32 = 0xB7;
    pub const CUE_TRACK: u32 = 0xF7;
    pub const CUE_CLUSTER_POSITION: u32 = 0xF1;
    pub const CLUSTER: u32 = 0x1F43B675;
    pub const TIMESTAMP: u32 = 0xE7;
    pub const POSITION: u32 = 0xA7;
    pub const PREV_SIZE: u32 = 0xAB;
    pub const SIMPLE_BLOCK: u32 = 0xA3;
    pub const BLOCK_GROUP: u32 = 0xA0;
    pub const BLOCK: u32 = 0xA1;
    pub const BLOCK_DURATION: u32 = 0x9B;
    pub const REFERENCE_BLOCK: u32 = 0xFB;
    pub const REFERENCE_PRIORITY: u32 = 0xFA;
    pub const DISCARD_PADDING: u32 = 0x75A2;
    pub const BLOCK_ADDITIONS: u32 = 0x75A1;
    pub const CODEC_STATE: u32 = 0xA4;
    pub const TAGS: u32 = 0x1254C367;
    pub const ATTACHMENTS: u32 = 0x1941A469;
    pub const CHAPTERS: u32 = 0x1043A770;
}

/// What is kept of a track.
#[derive(Clone, Debug, Default)]
pub(crate) struct Track {
    number: u64,
    default_duration_ns: Option<u64>,
    /// OpusHead; a VP9 CodecPrivate is optional and not copied.
    codec_private: Option<Vec<u8>>,
    codec_delay_ns: Option<u64>,
    seek_preroll_ns: Option<u64>,
    pixel: (u32, u32),
    display: (u32, u32),
    colour: Vec<(u32, u64)>,
    sampling_frequency: f64,
    channels: u64,
    bit_depth: Option<u64>,
    blocks: Vec<Block>,
}

#[derive(Clone, Copy, Debug)]
struct Block {
    ticks: i64,
    keyframe: bool,
    offset: usize,
    size: usize,
    duration_ticks: Option<u64>,
    discard_padding_ns: Option<i64>,
}

pub(crate) struct Webm {
    timestamp_scale: u64,
    video: Track,
    audio: Option<Track>,
}

fn known_end(element: &Element) -> Result<usize> {
    match element.end() {
        Some(end) => Ok(end),
        None => refuse!(Container, "element {:#x} of unknown size", element.id),
    }
}

fn check_ebml_header(bytes: &[u8], header: &Element) -> Result<()> {
    let mut doc_type = None;
    for child in ebml::children(bytes, header)? {
        match child.id {
            id::DOC_TYPE => doc_type = Some(ebml::string(bytes, &child)),
            id::EBML_READ_VERSION if ebml::uint(bytes, &child)? > 1 => {
                refuse!(Container, "EBML read version over 1")
            }
            id::EBML_MAX_ID_LENGTH if ebml::uint(bytes, &child)? > 4 => {
                refuse!(Container, "EBML IDs longer than 4 bytes")
            }
            id::EBML_MAX_SIZE_LENGTH if ebml::uint(bytes, &child)? > 8 => {
                refuse!(Container, "EBML sizes longer than 8 bytes")
            }
            id::DOC_TYPE_READ_VERSION if ebml::uint(bytes, &child)? > 4 => {
                refuse!(Container, "a WebM read version over 4")
            }
            _ => {}
        }
    }
    match doc_type.as_deref() {
        Some("webm") => Ok(()),
        Some(other) => refuse!(Container, "document type {other:?}, not webm"),
        None => refuse!(Container, "no document type"),
    }
}

fn parse_info(bytes: &[u8], info: &Element) -> Result<(u64, f64)> {
    let mut scale = 1_000_000;
    let mut duration = None;
    for child in ebml::children(bytes, info)? {
        match child.id {
            id::TIMESTAMP_SCALE => scale = ebml::uint(bytes, &child)?,
            id::DURATION => duration = Some(ebml::float(bytes, &child)?),
            // Title, dates, application names, UUIDs: not copied.
            _ => {}
        }
    }
    if scale == 0 || scale > 1_000_000_000 {
        refuse!(Container, "a timestamp scale of {scale} ns");
    }
    match duration {
        Some(duration) if duration > 0.0 => Ok((scale, duration)),
        _ => refuse!(Duration, "no duration declared"),
    }
}

fn parse_video(bytes: &[u8], video: &Element, track: &mut Track) -> Result<()> {
    let mut display = (None, None);
    for child in ebml::children(bytes, video)? {
        match child.id {
            id::PIXEL_WIDTH => {
                track.pixel.0 = ebml::uint(bytes, &child)?.min(u64::from(u32::MAX)) as u32
            }
            id::PIXEL_HEIGHT => {
                track.pixel.1 = ebml::uint(bytes, &child)?.min(u64::from(u32::MAX)) as u32
            }
            id::DISPLAY_WIDTH => display.0 = Some(ebml::uint(bytes, &child)?),
            id::DISPLAY_HEIGHT => display.1 = Some(ebml::uint(bytes, &child)?),
            id::FLAG_INTERLACED if ebml::uint(bytes, &child)? == 1 => {
                refuse!(Codec, "interlaced video")
            }
            id::STEREO_MODE if ebml::uint(bytes, &child)? != 0 => {
                refuse!(Codec, "stereoscopic video")
            }
            crop if id::PIXEL_CROPS.contains(&crop) && ebml::uint(bytes, &child)? != 0 => {
                refuse!(Container, "cropped video")
            }
            id::COLOUR => {
                for field in ebml::children(bytes, &child)? {
                    if id::COLOUR_FIELDS.contains(&field.id) {
                        track.colour.push((field.id, ebml::uint(bytes, &field)?));
                    }
                }
            }
            _ => {}
        }
    }
    let (width, height) = track.pixel;
    if width == 0 || height == 0 {
        refuse!(Dimensions, "no picture size");
    }
    // DisplayWidth and DisplayHeight give the shape; the height stays, as
    // players keep it.
    track.display = match display {
        (Some(x), Some(y)) if x > 0 && y > 0 => (
            aspect_display(width, x * u64::from(height), y * u64::from(width)),
            height,
        ),
        _ => (width, height),
    };
    Ok(())
}

fn parse_audio(bytes: &[u8], audio: &Element, track: &mut Track) -> Result<()> {
    track.sampling_frequency = 8000.0;
    track.channels = 1;
    for child in ebml::children(bytes, audio)? {
        match child.id {
            id::SAMPLING_FREQUENCY => track.sampling_frequency = ebml::float(bytes, &child)?,
            id::CHANNELS => track.channels = ebml::uint(bytes, &child)?,
            id::BIT_DEPTH => track.bit_depth = Some(ebml::uint(bytes, &child)?),
            _ => {}
        }
    }
    Ok(())
}

fn parse_tracks(bytes: &[u8], tracks: &Element) -> Result<(Track, Option<Track>)> {
    let mut video: Option<Track> = None;
    let mut audio: Option<Track> = None;
    for entry in ebml::children(bytes, tracks)? {
        match entry.id {
            id::TRACK_ENTRY => {}
            id::VOID | id::CRC32 => continue,
            other => refuse!(Container, "element {other:#x} in Tracks"),
        }
        let mut track = Track::default();
        let (mut kind, mut codec, mut video_element, mut audio_element) = (None, None, None, None);
        for child in ebml::children(bytes, &entry)? {
            match child.id {
                id::TRACK_NUMBER => track.number = ebml::uint(bytes, &child)?,
                id::TRACK_TYPE => kind = Some(ebml::uint(bytes, &child)?),
                id::CODEC_ID => codec = Some(ebml::string(bytes, &child)),
                id::CODEC_PRIVATE => {
                    track.codec_private = Some(ebml::payload(bytes, &child).to_vec())
                }
                id::DEFAULT_DURATION => {
                    track.default_duration_ns = Some(ebml::uint(bytes, &child)?)
                }
                id::CODEC_DELAY => track.codec_delay_ns = Some(ebml::uint(bytes, &child)?),
                id::SEEK_PRE_ROLL => track.seek_preroll_ns = Some(ebml::uint(bytes, &child)?),
                id::VIDEO => video_element = Some(child),
                id::AUDIO => audio_element = Some(child),
                id::CONTENT_ENCODINGS => refuse!(Codec, "an encrypted or compressed track"),
                id::TRACK_OPERATION => refuse!(Tracks, "a combined track"),
                // Names, languages, flags, UIDs, block additions: not copied.
                _ => {}
            }
        }
        if track.number == 0 {
            refuse!(Container, "a track without a number");
        }
        match kind {
            Some(1) => {
                if video.is_some() {
                    refuse!(Tracks, "more than one video track");
                }
                if codec.as_deref() != Some("V_VP9") {
                    refuse!(Codec, "video codec {codec:?}, not VP9");
                }
                let Some(element) = video_element else {
                    refuse!(Container, "a video track without its picture size");
                };
                parse_video(bytes, &element, &mut track)?;
                track.codec_private = None;
                video = Some(track);
            }
            Some(2) => {
                if audio.is_some() {
                    refuse!(Tracks, "more than one audio track");
                }
                if codec.as_deref() != Some("A_OPUS") {
                    refuse!(Codec, "audio codec {codec:?}, not Opus");
                }
                if let Some(element) = audio_element {
                    parse_audio(bytes, &element, &mut track)?;
                } else {
                    track.sampling_frequency = 48_000.0;
                    track.channels = 1;
                }
                check_opus_head(track.codec_private.as_deref(), track.channels)?;
                audio = Some(track);
            }
            other => refuse!(Tracks, "a track of type {other:?}, neither video nor audio"),
        }
    }
    let Some(video) = video else {
        refuse!(Tracks, "no video track");
    };
    if audio
        .as_ref()
        .is_some_and(|audio| audio.number == video.number)
    {
        refuse!(Container, "two tracks with one number");
    }
    Ok((video, audio))
}

fn check_opus_head(head: Option<&[u8]>, channels: u64) -> Result<()> {
    let Some(head) = head else {
        refuse!(Codec, "Opus without its OpusHead");
    };
    if head.len() < 19 || &head[..8] != b"OpusHead" || head[8] & 0xF0 != 0 {
        refuse!(Codec, "an invalid OpusHead");
    }
    if !(1..=2).contains(&head[9]) || u64::from(head[9]) != channels || head[18] != 0 {
        refuse!(Codec, "Opus with {} channels or a channel mapping", head[9]);
    }
    Ok(())
}

/// Opus packet duration in 48 kHz samples, from its TOC byte (RFC 6716 3.1).
fn opus_samples(packet: &[u8]) -> Result<u64> {
    let Some(&toc) = packet.first() else {
        refuse!(Corrupt, "an empty Opus packet");
    };
    let config = toc >> 3;
    let frame = match config {
        0..=11 => [480, 960, 1920, 2880][usize::from(config & 3)],
        12..=15 => [480, 960][usize::from(config & 1)],
        _ => [120, 240, 480, 960][usize::from(config & 3)],
    };
    let frames = match toc & 3 {
        0 => 1,
        1 | 2 => 2,
        _ => match packet.get(1) {
            Some(count) if count & 0x3F > 0 => u64::from(count & 0x3F),
            _ => refuse!(Corrupt, "an Opus packet without its frame count"),
        },
    };
    let samples = frame * frames;
    if samples > 5760 {
        refuse!(Corrupt, "an Opus packet over 120 ms");
    }
    Ok(samples)
}

struct Clusters<'a> {
    bytes: &'a [u8],
    /// Nanoseconds a timestamp tick lasts.
    scale: u64,
    video: &'a mut Track,
    audio: Option<&'a mut Track>,
}

impl Clusters<'_> {
    fn block(
        &mut self,
        element: &Element,
        cluster_ticks: i64,
        simple: bool,
        group: (Option<u64>, bool, Option<i64>),
    ) -> Result<()> {
        let data = ebml::payload(self.bytes, element);
        let first = *data.first().unwrap_or(&0);
        let len = first.leading_zeros() as usize + 1;
        if first == 0 || len > 8 || data.len() < len + 3 {
            refuse!(Corrupt, "a block header is cut short");
        }
        let number = data[1..len].iter().fold(
            u64::from(first) & ((1u64 << (8 - len)) - 1),
            |value, byte| (value << 8) | u64::from(*byte),
        );
        let relative = i16::from_be_bytes([data[len], data[len + 1]]);
        let flags = data[len + 2];
        if flags & 0x06 != 0 {
            refuse!(Container, "laced blocks");
        }
        let offset = element.data + len + 3;
        let size = data.len() - len - 3;
        if size == 0 {
            refuse!(Corrupt, "an empty block");
        }
        let (duration_ticks, referenced, discard_padding_ns) = group;
        let block = Block {
            ticks: cluster_ticks + i64::from(relative),
            keyframe: if simple {
                flags & 0x80 != 0
            } else {
                !referenced
            },
            offset,
            size,
            duration_ticks,
            discard_padding_ns,
        };
        let (track, video) = if number == self.video.number {
            (&mut *self.video, true)
        } else if let Some(audio) = self
            .audio
            .as_deref_mut()
            .filter(|audio| audio.number == number)
        {
            (audio, false)
        } else {
            refuse!(Tracks, "a block for track {number}, which is not declared");
        };
        // A block can be a dozen bytes: a file of nothing else would keep a
        // track of hundreds of thousands, more than any clip can have.
        let first = track
            .blocks
            .first()
            .map_or(block.ticks, |first| first.ticks);
        check_packet_count(
            video,
            track.blocks.len() as u64 + 1,
            ns(block.ticks.saturating_sub(first), self.scale),
        )?;
        track.blocks.push(block);
        Ok(())
    }

    fn group(&mut self, group: &Element, cluster_ticks: i64) -> Result<()> {
        let (mut block, mut duration, mut referenced, mut padding) = (None, None, false, None);
        for child in ebml::children(self.bytes, group)? {
            match child.id {
                id::BLOCK if block.is_none() => block = Some(child),
                id::BLOCK => refuse!(Container, "a block group with two blocks"),
                id::BLOCK_DURATION => duration = Some(ebml::uint(self.bytes, &child)?),
                id::REFERENCE_BLOCK => referenced = true,
                id::DISCARD_PADDING => padding = Some(ebml::int(self.bytes, &child)?),
                id::CODEC_STATE => refuse!(Codec, "a codec state change inside the stream"),
                // Block additions (alpha, HDR side data) are not copied.
                id::BLOCK_ADDITIONS | id::REFERENCE_PRIORITY | id::VOID | id::CRC32 => {}
                other => refuse!(Container, "element {other:#x} in a block group"),
            }
        }
        let Some(block) = block else {
            refuse!(Container, "a block group without its block");
        };
        self.block(
            &block,
            cluster_ticks,
            false,
            (duration, referenced, padding),
        )
    }

    /// Reads one cluster and returns where it ends. A cluster of unknown size
    /// ends where the next top-level element begins.
    fn cluster(&mut self, cluster: &Element, segment_end: usize) -> Result<usize> {
        let end = cluster.end().unwrap_or(segment_end);
        let mut ticks = None;
        let mut pos = cluster.data;
        while pos < end {
            let child = ebml::header(self.bytes, pos, end)?;
            if cluster.size.is_none() && is_top_level(child.id) {
                return Ok(pos);
            }
            let child_end = known_end(&child)?;
            match child.id {
                id::TIMESTAMP => ticks = Some(ebml::uint(self.bytes, &child)?),
                id::SIMPLE_BLOCK | id::BLOCK_GROUP => {
                    let Some(base) = ticks else {
                        refuse!(Container, "a block before its cluster's timestamp");
                    };
                    let base = i64::try_from(base).unwrap_or(i64::MAX / 2);
                    if child.id == id::SIMPLE_BLOCK {
                        self.block(&child, base, true, (None, false, None))?;
                    } else {
                        self.group(&child, base)?;
                    }
                }
                id::POSITION | id::PREV_SIZE | id::VOID | id::CRC32 => {}
                other => refuse!(Container, "element {other:#x} in a cluster"),
            }
            pos = child_end;
        }
        Ok(end)
    }
}

fn is_top_level(id: u32) -> bool {
    matches!(
        id,
        id::CLUSTER
            | id::CUES
            | id::TAGS
            | id::SEEK_HEAD
            | id::INFO
            | id::TRACKS
            | id::ATTACHMENTS
            | id::CHAPTERS
    )
}

pub(crate) fn parse(bytes: &[u8]) -> Result<(Webm, Demuxed)> {
    let header = ebml::header(bytes, 0, bytes.len())?;
    if header.id != id::EBML {
        refuse!(Container, "not an EBML document");
    }
    check_ebml_header(bytes, &header)?;
    let mut pos = known_end(&header)?;
    let segment = loop {
        let element = ebml::header(bytes, pos, bytes.len())?;
        match element.id {
            id::VOID => pos = known_end(&element)?,
            id::SEGMENT => break element,
            other => refuse!(Container, "element {other:#x} before the segment"),
        }
    };
    let segment_end = segment.end().unwrap_or(bytes.len());
    if segment_end != bytes.len() {
        refuse!(
            Container,
            "{} bytes after the segment",
            bytes.len() - segment_end
        );
    }

    let (mut info, mut tracks) = (None, None);
    let mut pos = segment.data;
    // Blocks are read after the tracks they name; clusters are noted first.
    let mut clusters = Vec::new();
    while pos < segment_end {
        let element = ebml::header(bytes, pos, segment_end)?;
        pos = match element.id {
            id::INFO if info.is_none() => {
                info = Some(parse_info(bytes, &element)?);
                known_end(&element)?
            }
            id::TRACKS if tracks.is_none() => {
                tracks = Some(parse_tracks(bytes, &element)?);
                known_end(&element)?
            }
            id::INFO | id::TRACKS => refuse!(Container, "element {:#x} twice", element.id),
            id::CLUSTER => {
                clusters.push(element);
                match element.end() {
                    Some(end) => end,
                    // Found again when reading it: skip ahead to the next
                    // top-level element.
                    None => skip_unknown_cluster(bytes, &element, segment_end)?,
                }
            }
            // Rebuilt (SeekHead, Cues) or dropped (Tags) on the way out.
            id::SEEK_HEAD | id::CUES | id::TAGS | id::VOID | id::CRC32 => known_end(&element)?,
            id::ATTACHMENTS => refuse!(Tracks, "attachments"),
            id::CHAPTERS => refuse!(Tracks, "chapters"),
            other => refuse!(Container, "element {other:#x} in the segment"),
        };
    }
    let Some((timestamp_scale, declared_ticks)) = info else {
        refuse!(Container, "no segment information");
    };
    let Some((mut video, mut audio)) = tracks else {
        refuse!(Container, "no tracks");
    };
    {
        let mut reader = Clusters {
            bytes,
            scale: timestamp_scale,
            video: &mut video,
            audio: audio.as_mut(),
        };
        for cluster in &clusters {
            reader.cluster(cluster, segment_end)?;
        }
    }

    let webm = Webm {
        timestamp_scale,
        video,
        audio,
    };
    let demuxed = demuxed(bytes, &webm, declared_ticks)?;
    Ok((webm, demuxed))
}

fn skip_unknown_cluster(bytes: &[u8], cluster: &Element, segment_end: usize) -> Result<usize> {
    let mut pos = cluster.data;
    while pos < segment_end {
        let child = ebml::header(bytes, pos, segment_end)?;
        if is_top_level(child.id) {
            return Ok(pos);
        }
        pos = known_end(&child)?;
    }
    Ok(segment_end)
}

fn ns(ticks: i64, scale: u64) -> i64 {
    (i128::from(ticks) * i128::from(scale)).clamp(i128::from(i64::MIN), i128::from(i64::MAX)) as i64
}

fn demuxed(bytes: &[u8], webm: &Webm, declared_ticks: f64) -> Result<Demuxed> {
    let scale = webm.timestamp_scale;
    let video = &webm.video;
    let mut packets = Vec::with_capacity(video.blocks.len());
    for (index, block) in video.blocks.iter().enumerate() {
        if index > 0 && block.ticks <= video.blocks[index - 1].ticks {
            refuse!(Corrupt, "video timestamps do not increase");
        }
        if block.keyframe || index == 0 {
            let data = &bytes[block.offset..block.offset + block.size];
            let Ok(header) = vp9::parse_frame_header(data) else {
                refuse!(Corrupt, "a VP9 frame header does not parse");
            };
            if header.profile != 0 || header.bit_depth != 8 {
                refuse!(
                    Codec,
                    "VP9 profile {} at {} bits, not profile 0 at 8",
                    header.profile,
                    header.bit_depth
                );
            }
            if header.frame_type != Vp9FrameType::Key {
                if block.keyframe {
                    refuse!(Corrupt, "a block marked as a keyframe is not one");
                }
            } else if header.frame_size
                != (Vp9FrameSize::Resolved {
                    width: video.pixel.0,
                    height: video.pixel.1,
                })
            {
                refuse!(
                    Corrupt,
                    "a keyframe of another size than the track declares"
                );
            }
        }
        let end_ticks = block
            .duration_ticks
            .map(|duration| block.ticks.saturating_add(duration as i64));
        let end_ns = end_ticks.map(|end| ns(end, scale)).or_else(|| {
            (index + 1 == video.blocks.len())
                .then_some(video.default_duration_ns)
                .flatten()
                .map(|duration| ns(block.ticks, scale) + duration as i64)
        });
        packets.push(Packet {
            offset: block.offset,
            size: block.size,
            pts_ns: ns(block.ticks, scale),
            end_ns,
            keyframe: block.keyframe,
        });
    }

    let audio = match &webm.audio {
        None => None,
        Some(audio) => {
            let mut packets = Vec::with_capacity(audio.blocks.len());
            for block in &audio.blocks {
                let samples = opus_samples(&bytes[block.offset..block.offset + block.size])?;
                let pts_ns = ns(block.ticks, scale);
                let end_ns = pts_ns + (samples * 1_000_000_000 / 48_000) as i64
                    - block.discard_padding_ns.unwrap_or(0).max(0);
                packets.push(Packet {
                    offset: block.offset,
                    size: block.size,
                    pts_ns,
                    end_ns: Some(end_ns),
                    keyframe: true,
                });
            }
            Some(AudioTrack {
                codec: AudioCodec::Opus,
                packets,
            })
        }
    };

    let colour = |field: u32| {
        video
            .colour
            .iter()
            .find(|(id, _)| *id == field)
            .map(|(_, value)| *value)
    };
    Ok(Demuxed {
        container: Container::Webm,
        video: VideoTrack {
            codec: VideoCodec::Vp9,
            width: video.pixel.0,
            height: video.pixel.1,
            display_width: video.display.0,
            display_height: video.display.1,
            rotation: 0,
            packets,
            color: ColorInfo {
                matrix: colour(id::MATRIX_COEFFICIENTS).and_then(|value| u8::try_from(value).ok()),
                full_range: colour(id::RANGE).and_then(|range| match range {
                    1 => Some(false),
                    2 => Some(true),
                    _ => None,
                }),
            },
            h264: None,
        },
        audio,
        declared_duration_ns: (declared_ticks * scale as f64).round().min(i64::MAX as f64) as i64,
    })
}

// Writing.

fn track_entry(track: &Track, number: u64, video: bool) -> Vec<u8> {
    let mut body = Vec::new();
    ebml::put_uint(&mut body, id::TRACK_NUMBER, number);
    ebml::put_uint(&mut body, id::TRACK_UID, number);
    ebml::put_uint(&mut body, id::TRACK_TYPE, if video { 1 } else { 2 });
    ebml::put_uint(&mut body, id::FLAG_LACING, 0);
    ebml::put_string(
        &mut body,
        id::CODEC_ID,
        if video { "V_VP9" } else { "A_OPUS" },
    );
    if let Some(private) = &track.codec_private {
        ebml::master(&mut body, id::CODEC_PRIVATE, private);
    }
    if let Some(duration) = track.default_duration_ns {
        ebml::put_uint(&mut body, id::DEFAULT_DURATION, duration);
    }
    if let Some(delay) = track.codec_delay_ns {
        ebml::put_uint(&mut body, id::CODEC_DELAY, delay);
    }
    if let Some(preroll) = track.seek_preroll_ns {
        ebml::put_uint(&mut body, id::SEEK_PRE_ROLL, preroll);
    }
    let mut detail = Vec::new();
    if video {
        ebml::put_uint(&mut detail, id::FLAG_INTERLACED, 2);
        ebml::put_uint(&mut detail, id::PIXEL_WIDTH, u64::from(track.pixel.0));
        ebml::put_uint(&mut detail, id::PIXEL_HEIGHT, u64::from(track.pixel.1));
        if track.display != track.pixel {
            ebml::put_uint(&mut detail, id::DISPLAY_WIDTH, u64::from(track.display.0));
            ebml::put_uint(&mut detail, id::DISPLAY_HEIGHT, u64::from(track.display.1));
        }
        if !track.colour.is_empty() {
            let mut colour = Vec::new();
            for (field, value) in &track.colour {
                ebml::put_uint(&mut colour, *field, *value);
            }
            ebml::master(&mut detail, id::COLOUR, &colour);
        }
        ebml::master(&mut body, id::VIDEO, &detail);
    } else {
        ebml::put_float(
            &mut detail,
            id::SAMPLING_FREQUENCY,
            track.sampling_frequency,
        );
        ebml::put_uint(&mut detail, id::CHANNELS, track.channels);
        if let Some(depth) = track.bit_depth {
            ebml::put_uint(&mut detail, id::BIT_DEPTH, depth);
        }
        ebml::master(&mut body, id::AUDIO, &detail);
    }
    let mut out = Vec::new();
    ebml::master(&mut out, id::TRACK_ENTRY, &body);
    out
}

/// One block, as a SimpleBlock unless it carries a duration or discard
/// padding that has to be kept.
fn put_block(
    out: &mut Vec<u8>,
    bytes: &[u8],
    block: &Block,
    number: u64,
    relative: i16,
    last: bool,
) {
    let data = &bytes[block.offset..block.offset + block.size];
    let duration = block.duration_ticks.filter(|_| last);
    let mut head = Vec::with_capacity(4);
    ebml::put_size(&mut head, number);
    head.extend_from_slice(&relative.to_be_bytes());
    if duration.is_none() && block.discard_padding_ns.is_none() {
        head.push(if block.keyframe { 0x80 } else { 0 });
        ebml::put_id(out, id::SIMPLE_BLOCK);
        ebml::put_size(out, (head.len() + data.len()) as u64);
        out.extend_from_slice(&head);
        out.extend_from_slice(data);
        return;
    }
    head.push(0);
    let mut group = Vec::with_capacity(data.len() + 32);
    ebml::put_id(&mut group, id::BLOCK);
    ebml::put_size(&mut group, (head.len() + data.len()) as u64);
    group.extend_from_slice(&head);
    group.extend_from_slice(data);
    if let Some(duration) = duration {
        ebml::put_uint(&mut group, id::BLOCK_DURATION, duration);
    }
    if !block.keyframe {
        ebml::put_int(&mut group, id::REFERENCE_BLOCK, -1);
    }
    if let Some(padding) = block.discard_padding_ns {
        ebml::put_int(&mut group, id::DISCARD_PADDING, padding);
    }
    ebml::master(out, id::BLOCK_GROUP, &group);
}

pub(crate) fn write(bytes: &[u8], webm: &Webm, duration_ns: i64) -> Vec<u8> {
    const VIDEO: u64 = 1;
    const AUDIO: u64 = 2;
    let scale = webm.timestamp_scale;

    // Every block in time order (video first at equal times), each cluster
    // opening on a video keyframe, as players expect to seek.
    let mut order: Vec<(i64, u64, usize)> = webm
        .video
        .blocks
        .iter()
        .enumerate()
        .map(|(index, block)| (block.ticks, VIDEO, index))
        .collect();
    if let Some(audio) = &webm.audio {
        order.extend(
            audio
                .blocks
                .iter()
                .enumerate()
                .map(|(index, block)| (block.ticks, AUDIO, index)),
        );
    }
    order.sort_by_key(|&(ticks, track, index)| (ticks, track, index));

    let mut clusters: Vec<(i64, Vec<u8>)> = Vec::new();
    let mut cues: Vec<(i64, usize)> = Vec::new();
    let mut current: Option<(i64, Vec<u8>)> = None;
    for (ticks, track, index) in order {
        let (block, count) = if track == VIDEO {
            (&webm.video.blocks[index], webm.video.blocks.len())
        } else {
            let audio = webm
                .audio
                .as_ref()
                .expect("audio blocks come from the audio track");
            (&audio.blocks[index], audio.blocks.len())
        };
        let opens = track == VIDEO && block.keyframe;
        let fits = current
            .as_ref()
            .is_some_and(|(base, _)| ticks - base <= i64::from(i16::MAX) && ticks >= *base);
        if opens || !fits {
            if let Some(done) = current.take() {
                clusters.push(done);
            }
            if opens {
                cues.push((ticks, clusters.len()));
            }
            current = Some((ticks, Vec::new()));
        }
        let (base, body) = current.as_mut().expect("a cluster is open");
        put_block(
            body,
            bytes,
            block,
            track,
            (ticks - *base) as i16,
            index + 1 == count,
        );
    }
    if let Some(done) = current.take() {
        clusters.push(done);
    }
    let clusters: Vec<Vec<u8>> = clusters
        .into_iter()
        .map(|(base, blocks)| {
            let mut body = Vec::with_capacity(blocks.len() + 8);
            ebml::put_uint(&mut body, id::TIMESTAMP, base as u64);
            body.extend_from_slice(&blocks);
            let mut cluster = Vec::with_capacity(body.len() + 12);
            ebml::master(&mut cluster, id::CLUSTER, &body);
            cluster
        })
        .collect();

    let mut info = Vec::new();
    {
        let mut body = Vec::new();
        ebml::put_uint(&mut body, id::TIMESTAMP_SCALE, scale);
        ebml::put_string(&mut body, id::MUXING_APP, "uloggd");
        ebml::put_string(&mut body, id::WRITING_APP, "uloggd");
        ebml::put_float(&mut body, id::DURATION, duration_ns as f64 / scale as f64);
        ebml::master(&mut info, id::INFO, &body);
    }
    let mut tracks = Vec::new();
    {
        let mut body = track_entry(&webm.video, VIDEO, true);
        if let Some(audio) = &webm.audio {
            body.extend_from_slice(&track_entry(audio, AUDIO, false));
        }
        ebml::master(&mut tracks, id::TRACKS, &body);
    }
    // Positions are eight-byte integers, so their elements keep one length
    // whatever the positions turn out to be: written once with zeros to
    // measure, then with the real ones.
    let cues_bytes = |positions: &[u64]| {
        let mut body = Vec::new();
        for ((ticks, _), position) in cues.iter().zip(positions) {
            let mut track_positions = Vec::new();
            ebml::put_uint(&mut track_positions, id::CUE_TRACK, VIDEO);
            ebml::put_uint8(&mut track_positions, id::CUE_CLUSTER_POSITION, *position);
            let mut point = Vec::new();
            ebml::put_uint(&mut point, id::CUE_TIME, *ticks as u64);
            ebml::master(&mut point, id::CUE_TRACK_POSITIONS, &track_positions);
            ebml::master(&mut body, id::CUE_POINT, &point);
        }
        let mut out = Vec::new();
        ebml::master(&mut out, id::CUES, &body);
        out
    };
    let seek_head = |info_at: u64, tracks_at: u64, cues_at: u64| {
        let mut body = Vec::new();
        for (element, position) in [
            (id::INFO, info_at),
            (id::TRACKS, tracks_at),
            (id::CUES, cues_at),
        ] {
            let mut seek = Vec::new();
            let mut element_id = Vec::new();
            ebml::put_id(&mut element_id, element);
            ebml::master(&mut seek, id::SEEK_ID, &element_id);
            ebml::put_uint8(&mut seek, id::SEEK_POSITION, position);
            ebml::master(&mut body, id::SEEK, &seek);
        }
        let mut out = Vec::new();
        ebml::master(&mut out, id::SEEK_HEAD, &body);
        out
    };
    let seek_len = seek_head(0, 0, 0).len() as u64;
    let info_at = seek_len;
    let tracks_at = info_at + info.len() as u64;
    let cues_at = tracks_at + tracks.len() as u64;
    let cues_len = cues_bytes(&vec![0; cues.len()]).len() as u64;
    let mut cluster_at = Vec::with_capacity(clusters.len());
    let mut at = cues_at + cues_len;
    for cluster in &clusters {
        cluster_at.push(at);
        at += cluster.len() as u64;
    }
    let positions: Vec<u64> = cues.iter().map(|(_, index)| cluster_at[*index]).collect();
    let seek_head = seek_head(info_at, tracks_at, cues_at);
    let cues = cues_bytes(&positions);
    let segment_len = at;

    let mut out = Vec::with_capacity(segment_len as usize + 64);
    {
        let mut body = Vec::new();
        ebml::put_uint(&mut body, id::EBML_VERSION, 1);
        ebml::put_uint(&mut body, id::EBML_READ_VERSION, 1);
        ebml::put_uint(&mut body, id::EBML_MAX_ID_LENGTH, 4);
        ebml::put_uint(&mut body, id::EBML_MAX_SIZE_LENGTH, 8);
        ebml::put_string(&mut body, id::DOC_TYPE, "webm");
        ebml::put_uint(&mut body, id::DOC_TYPE_VERSION, 4);
        ebml::put_uint(&mut body, id::DOC_TYPE_READ_VERSION, 2);
        ebml::master(&mut out, id::EBML, &body);
    }
    ebml::put_id(&mut out, id::SEGMENT);
    ebml::put_size_fixed(&mut out, segment_len, 8);
    for part in [&seek_head, &info, &tracks, &cues] {
        out.extend_from_slice(part);
    }
    for cluster in &clusters {
        out.extend_from_slice(cluster);
    }
    out
}

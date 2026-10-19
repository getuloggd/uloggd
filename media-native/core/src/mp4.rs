//! MP4 (H.264 + AAC): read strictly into what the rules check, and written
//! back fast start (ftyp, moov, then one mdat) with only what playback
//! needs. udta and meta (where phones put the place, the device and the
//! software), uuid boxes, free space and anything unknown are never copied.

use crate::clip::{
    aspect_display, check_packet_count, AudioCodec, AudioTrack, ColorInfo, Container, Demuxed,
    H264Config, Packet, VideoCodec, VideoTrack, MAX_START_DELAY_NS,
};
use crate::error::{err, refuse, ClipErrorCode, Result};
use crate::h264;
use shiguredo_mp4::aux::SampleTableAccessor;
use shiguredo_mp4::boxes::{
    Avc1Box, Brand, CttsBox, CttsEntry, DinfBox, EdtsBox, ElstBox, ElstEntry, EsdsBox, FtypBox,
    HdlrBox, MdhdBox, MdiaBox, MediaHeader, MinfBox, MoovBox, Mp4aBox, MvhdBox, SampleEntry,
    SmhdBox, StblBox, StcoBox, StscBox, StscEntry, StsdBox, StssBox, StszBox, SttsBox, TkhdBox,
    TrakBox, UnknownBox, VisualSampleEntryFields, VmhdBox,
};
use shiguredo_mp4::descriptors::{
    DecoderConfigDescriptor, DecoderSpecificInfo, EsDescriptor, SlConfigDescriptor,
};
use shiguredo_mp4::{
    BoxType, Decode, Either, Encode, FixedPointNumber, LanguageCode, Mp4FileTime, Uint,
};
use std::num::NonZeroU32;

const ONE: i32 = 0x0001_0000;
/// The brands of the ISO base media file format and MP4 a clip may carry.
/// QuickTime ("qt  ") is a different container and is refused.
const BRANDS: [&[u8; 4]; 13] = [
    b"isom", b"iso2", b"iso3", b"iso4", b"iso5", b"iso6", b"iso7", b"iso8", b"iso9", b"mp41",
    b"mp42", b"avc1", b"M4V ",
];

#[derive(Clone, Copy, Debug)]
struct Sample {
    offset: usize,
    size: usize,
    dts: i64,
    duration: u32,
    composition_offset: i64,
    sync: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct Track {
    timescale: NonZeroU32,
    /// How long the track waits before it starts (a leading empty edit),
    /// in the movie's timescale.
    delay: u64,
    /// Where presentation starts in the media (an edit list's media_time).
    media_time: i64,
    matrix: [i32; 9],
    tkhd_width: FixedPointNumber<i16, u16>,
    tkhd_height: FixedPointNumber<i16, u16>,
    entry: SampleEntry,
    samples: Vec<Sample>,
}

pub(crate) struct Mp4 {
    /// The input's movie timescale, which the track delays are counted in.
    timescale: NonZeroU32,
    video: Track,
    audio: Option<Track>,
}

fn four(box_type: BoxType) -> [u8; 4] {
    match box_type {
        BoxType::Normal(name) => name,
        BoxType::Uuid(_) => *b"uuid",
    }
}

/// A box: its type, where it starts, where its payload starts, where it ends.
type Span = ([u8; 4], usize, usize, usize);

/// The top-level boxes, which must cover the file exactly.
fn top_level(bytes: &[u8]) -> Result<Vec<Span>> {
    let mut boxes = Vec::new();
    let mut pos = 0;
    while pos < bytes.len() {
        if bytes.len() - pos < 8 {
            refuse!(Container, "{} stray bytes at the end", bytes.len() - pos);
        }
        let size32 = u32::from_be_bytes(bytes[pos..pos + 4].try_into().expect("4 bytes")) as usize;
        let name: [u8; 4] = bytes[pos + 4..pos + 8].try_into().expect("4 bytes");
        let (header, size) = match size32 {
            0 => (8, bytes.len() - pos),
            1 => {
                if bytes.len() - pos < 16 {
                    refuse!(Corrupt, "a box header is cut short");
                }
                let size64 =
                    u64::from_be_bytes(bytes[pos + 8..pos + 16].try_into().expect("8 bytes"));
                (16, usize::try_from(size64).unwrap_or(usize::MAX))
            }
            size => (8, size),
        };
        let header = if &name == b"uuid" {
            header + 16
        } else {
            header
        };
        if size < header || size > bytes.len() - pos {
            refuse!(
                Container,
                "box {:?} runs past the end of the file",
                String::from_utf8_lossy(&name)
            );
        }
        if size32 == 0 && &name != b"mdat" {
            refuse!(Container, "a box without a size that is not the media data");
        }
        boxes.push((name, pos, pos + header, pos + size));
        pos += size;
    }
    Ok(boxes)
}

fn rotation(matrix: &[i32; 9]) -> Result<u32> {
    let [a, b, u, c, d, v, _, _, w] = *matrix;
    if u != 0 || v != 0 || w != 0x4000_0000 {
        refuse!(Container, "a perspective transform");
    }
    match (a, b, c, d) {
        (ONE, 0, 0, ONE) => Ok(0),
        (0, ONE, n, 0) if n == -ONE => Ok(90),
        (n, 0, 0, m) if n == -ONE && m == -ONE => Ok(180),
        (0, n, ONE, 0) if n == -ONE => Ok(270),
        _ => refuse!(Container, "a transform other than a quarter rotation"),
    }
}

/// A track's edit list: none; one plain edit, whose media time is where
/// presentation starts in the media (past an encoder's priming); or the
/// same after one empty edit of at most 250 ms, a track that starts that
/// much after the other (Mediabunny writes one when audio starts late).
/// Answers the delay, in the movie's timescale, and the media time.
fn edits(trak: &TrakBox, movie_timescale: NonZeroU32) -> Result<(u64, i64)> {
    let entries = trak
        .edts_box
        .as_ref()
        .and_then(|edts| edts.elst_box.as_ref())
        .map_or(&[][..], |elst| elst.entries.as_slice());
    let plain = |edit: &ElstEntry| {
        edit.media_time >= 0 && edit.media_rate.integer == 1 && edit.media_rate.fraction == 0
    };
    match entries {
        [] => Ok((0, 0)),
        [edit] if plain(edit) => Ok((0, edit.media_time)),
        [empty, edit] if empty.media_time == -1 && plain(edit) => {
            let delay_ns = movie_ns(empty.edit_duration, movie_timescale);
            if delay_ns > MAX_START_DELAY_NS {
                refuse!(
                    Container,
                    "a track that starts {} ms after the other, over 250",
                    delay_ns / 1_000_000
                );
            }
            Ok((empty.edit_duration, edit.media_time))
        }
        _ => refuse!(
            Container,
            "an edit list other than one plain edit after at most one empty edit"
        ),
    }
}

fn track(
    trak: &TrakBox,
    mdats: &[(usize, usize)],
    movie_timescale: NonZeroU32,
    video: bool,
) -> Result<Track> {
    let mdia = &trak.mdia_box;
    let stbl = &mdia.minf_box.stbl_box;
    if stbl.stsd_box.entries.len() != 1 {
        refuse!(
            Codec,
            "a track with {} sample descriptions",
            stbl.stsd_box.entries.len()
        );
    }
    let (delay, media_time) = edits(trak, movie_timescale)?;
    let table = SampleTableAccessor::new(stbl)
        .map_err(|_| err(ClipErrorCode::Corrupt, "the sample table does not add up"))?;
    // The sample count is the file's word, up to four billion from a few
    // bytes of stts and stsz. Before anything is kept for each sample it is
    // held to what the file's bytes can carry (every sample is at least a
    // byte of media data, and all of them fit in it) and to what a clip
    // within the rules can have.
    let count = u64::from(table.sample_count());
    let media_bytes: u64 = mdats.iter().map(|&(start, end)| (end - start) as u64).sum();
    let sample_bytes: u64 = match &stbl.stsz_box {
        StszBox::Fixed { sample_size, .. } => u64::from(sample_size.get()) * count,
        StszBox::Variable { entry_sizes } => entry_sizes.iter().map(|&size| u64::from(size)).sum(),
    };
    if count > media_bytes || sample_bytes > media_bytes {
        refuse!(
            Corrupt,
            "{count} samples of {sample_bytes} bytes in {media_bytes} bytes of media data"
        );
    }
    let ticks: u128 = stbl
        .stts_box
        .entries
        .iter()
        .map(|entry| u128::from(entry.sample_count) * u128::from(entry.sample_delta))
        .sum();
    let span_ns = (ticks * 1_000_000_000 / u128::from(mdia.mdhd_box.timescale.get()))
        .min(i64::MAX as u128) as i64;
    check_packet_count(video, count, span_ns)?;
    // The media data boxes are in file order: a sample can only lie in the
    // last one starting at or before it (found by halving, as a file may
    // hold a great many empty ones).
    let inside = |offset: usize, size: usize| {
        let after = mdats.partition_point(|&(start, _)| start <= offset);
        after > 0 && {
            let end = mdats[after - 1].1;
            offset <= end && size <= end - offset
        }
    };
    let mut samples = Vec::new();
    for sample in table.samples() {
        let offset = usize::try_from(sample.data_offset()).unwrap_or(usize::MAX);
        let size = sample.data_size() as usize;
        if size == 0 || !inside(offset, size) {
            refuse!(Corrupt, "a sample lies outside the media data");
        }
        samples.push(Sample {
            offset,
            size,
            dts: i64::try_from(sample.timestamp()).unwrap_or(i64::MAX / 2),
            duration: sample.duration(),
            composition_offset: sample.composition_time_offset().unwrap_or(0),
            sync: sample.is_sync_sample(),
        });
    }
    if samples.is_empty() {
        refuse!(Duration, "a track without samples");
    }
    Ok(Track {
        timescale: mdia.mdhd_box.timescale,
        delay,
        media_time,
        matrix: trak.tkhd_box.matrix,
        tkhd_width: trak.tkhd_box.width,
        tkhd_height: trak.tkhd_box.height,
        entry: stbl.stsd_box.entries[0].clone(),
        samples,
    })
}

fn ns(ticks: i64, timescale: NonZeroU32) -> i64 {
    (i128::from(ticks) * 1_000_000_000 / i128::from(timescale.get()))
        .clamp(i128::from(i64::MIN), i128::from(i64::MAX)) as i64
}

/// A duration in the movie's timescale (an edit's), in nanoseconds.
fn movie_ns(ticks: u64, timescale: NonZeroU32) -> i64 {
    (i128::from(ticks) * 1_000_000_000 / i128::from(timescale.get())).min(i128::from(i64::MAX))
        as i64
}

/// When a sample is presented, in nanoseconds from the start of the clip:
/// its time in the media, less where the edit starts presenting it, after
/// the track's delay.
fn presented_ns(track: &Track, movie_timescale: NonZeroU32, ticks: i64) -> i64 {
    ns(ticks.saturating_sub(track.media_time), track.timescale)
        .saturating_add(movie_ns(track.delay, movie_timescale))
}

/// Only what describes the picture: the pixel aspect ratio and an nclx
/// colour description. Bit rates, ICC profiles and vendor boxes go.
fn keep_visual_box(unknown: &UnknownBox) -> bool {
    match four(unknown.box_type) {
        name if &name == b"pasp" => unknown.payload.len() == 8,
        name if &name == b"colr" => unknown.payload.len() >= 4 && &unknown.payload[..4] == b"nclx",
        _ => false,
    }
}

/// How much larger than the picture shown its coded picture may be: the
/// padding to whole macroblocks, or to a hardware encoder's 64-pixel
/// alignment. More is memory the decoder would spend on pixels nobody sees.
const MAX_CROP: u32 = 64;

fn video_track(bytes: &[u8], track: &mut Track, movie_timescale: NonZeroU32) -> Result<VideoTrack> {
    let avc1 = match &track.entry {
        SampleEntry::Avc1(avc1) => avc1.clone(),
        SampleEntry::Hev1(_) | SampleEntry::Hvc1(_) => refuse!(Codec, "HEVC video"),
        SampleEntry::Av01(_) => refuse!(Codec, "AV1 video"),
        SampleEntry::Vp08(_) | SampleEntry::Vp09(_) => refuse!(Codec, "VP8 or VP9 in MP4"),
        _ => refuse!(Codec, "a video codec other than H.264"),
    };
    let avcc = &avc1.avcc_box;
    let length_size = usize::from(avcc.length_size_minus_one.get()) + 1;
    if length_size == 3 {
        refuse!(Corrupt, "a NAL length size of 3");
    }
    let [sps_nal] = avcc.sps_list.as_slice() else {
        refuse!(Codec, "{} sequence parameter sets", avcc.sps_list.len());
    };
    if avcc.pps_list.is_empty() {
        refuse!(Codec, "no picture parameter set");
    }
    let sps = h264::parse_sps(sps_nal)?;
    if !matches!(sps.profile_idc, 66 | 77 | 100) {
        refuse!(
            Codec,
            "H.264 profile {}, not Baseline, Main or High",
            sps.profile_idc
        );
    }
    if sps.chroma_format_idc != 1 || sps.bit_depth_luma != 8 || sps.bit_depth_chroma != 8 {
        refuse!(Codec, "H.264 other than 8-bit 4:2:0");
    }
    if !sps.frame_mbs_only {
        refuse!(Codec, "interlaced H.264");
    }
    if sps.coded_width - sps.width >= MAX_CROP || sps.coded_height - sps.height >= MAX_CROP {
        refuse!(
            Dimensions,
            "a {}x{} picture coded as {}x{}",
            sps.width,
            sps.height,
            sps.coded_width,
            sps.coded_height
        );
    }

    for sample in &track.samples {
        let units = h264::nal_units(
            &bytes[sample.offset..sample.offset + sample.size],
            length_size,
        )?;
        if units
            .iter()
            .any(|unit| h264::nal_type(unit) == 7 && *unit != sps_nal.as_slice())
        {
            refuse!(
                Codec,
                "the sequence parameter set changes inside the stream"
            );
        }
        // Scalable and multiview extensions (a subset SPS, prefix and
        // extension slices) would let the decoder build another picture
        // than the one checked above.
        if units
            .iter()
            .any(|unit| matches!(h264::nal_type(unit), 14 | 15 | 20 | 21))
        {
            refuse!(Codec, "scalable or multiview H.264");
        }
        if sample.sync && !units.iter().any(|unit| h264::nal_type(unit) == 5) {
            refuse!(Keyframes, "a sync sample that is not an IDR picture");
        }
    }

    let rotation = rotation(&track.matrix)?;
    let pasp = avc1
        .unknown_boxes
        .iter()
        .find(|unknown| &four(unknown.box_type) == b"pasp" && unknown.payload.len() == 8)
        .map(|pasp| {
            let x = u32::from_be_bytes(pasp.payload[0..4].try_into().expect("4 bytes"));
            let y = u32::from_be_bytes(pasp.payload[4..8].try_into().expect("4 bytes"));
            (x, y)
        })
        .filter(|&(x, y)| x > 0 && y > 0)
        .unwrap_or(sps.sar);
    let fixed = |value: FixedPointNumber<i16, u16>| {
        (f64::from(value.integer) + f64::from(value.fraction) / 65536.0)
            .round()
            .max(0.0) as u32
    };
    let (tkhd_width, tkhd_height) = (fixed(track.tkhd_width), fixed(track.tkhd_height));
    // The track header's size is what players show (before the rotation);
    // without one, the coded size and the pixel aspect ratio.
    let (display_width, display_height) = if tkhd_width > 0 && tkhd_height > 0 {
        (tkhd_width, tkhd_height)
    } else {
        (
            aspect_display(sps.width, u64::from(pasp.0), u64::from(pasp.1)),
            sps.height,
        )
    };

    let colr = avc1
        .unknown_boxes
        .iter()
        .find(|unknown| keep_visual_box(unknown) && &four(unknown.box_type) == b"colr");
    let color = ColorInfo {
        matrix: sps
            .matrix
            .or_else(|| colr.and_then(|colr| colr.payload.get(9).copied())),
        full_range: sps.full_range.or_else(|| {
            colr.and_then(|colr| colr.payload.get(10))
                .map(|flags| flags & 0x80 != 0)
        }),
    };

    // A clean sample entry: the codec configuration as it was, the picture
    // fields rewritten, nothing but pasp and colr beside it.
    track.entry = SampleEntry::Avc1(Avc1Box {
        visual: VisualSampleEntryFields {
            data_reference_index: VisualSampleEntryFields::DEFAULT_DATA_REFERENCE_INDEX,
            width: sps.width as u16,
            height: sps.height as u16,
            horizresolution: VisualSampleEntryFields::DEFAULT_HORIZRESOLUTION,
            vertresolution: VisualSampleEntryFields::DEFAULT_VERTRESOLUTION,
            frame_count: VisualSampleEntryFields::DEFAULT_FRAME_COUNT,
            compressorname: VisualSampleEntryFields::NULL_COMPRESSORNAME,
            depth: VisualSampleEntryFields::DEFAULT_DEPTH,
        },
        avcc_box: avc1.avcc_box.clone(),
        unknown_boxes: avc1
            .unknown_boxes
            .iter()
            .filter(|unknown| keep_visual_box(unknown))
            .cloned()
            .collect(),
    });

    let packets = track
        .samples
        .iter()
        .map(|sample| {
            let pts = sample.dts + sample.composition_offset;
            Packet {
                offset: sample.offset,
                size: sample.size,
                pts_ns: presented_ns(track, movie_timescale, pts),
                end_ns: Some(presented_ns(
                    track,
                    movie_timescale,
                    pts + i64::from(sample.duration),
                )),
                keyframe: sample.sync,
            }
        })
        .collect();
    Ok(VideoTrack {
        codec: VideoCodec::H264,
        width: sps.width,
        height: sps.height,
        display_width,
        display_height,
        rotation,
        packets,
        color,
        h264: Some(H264Config {
            sps: avcc.sps_list.clone(),
            pps: avcc.pps_list.clone(),
            length_size,
        }),
    })
}

fn audio_track(track: &mut Track, movie_timescale: NonZeroU32) -> Result<AudioTrack> {
    let mp4a = match &track.entry {
        SampleEntry::Mp4a(mp4a) => mp4a.clone(),
        SampleEntry::Opus(_) => refuse!(Codec, "Opus in MP4"),
        _ => refuse!(Codec, "an audio codec other than AAC"),
    };
    let config = &mp4a.esds_box.es.dec_config_descr;
    if config.object_type_indication != 0x40 {
        refuse!(Codec, "MPEG audio other than AAC");
    }
    let Some(info) = &config.dec_specific_info else {
        refuse!(Codec, "AAC without its AudioSpecificConfig");
    };
    // AAC-LC, what WebCodecs encodes and phones record; HE-AAC is refused.
    let object_type = match info.payload.first() {
        Some(&first) if first >> 3 == 31 => {
            32 + ((u16::from(first & 7) << 3)
                | u16::from(info.payload.get(1).copied().unwrap_or(0) >> 5))
        }
        Some(&first) => u16::from(first >> 3),
        None => 0,
    };
    if object_type != 2 {
        refuse!(Codec, "AAC object type {object_type}, not AAC-LC");
    }
    if !(1..=2).contains(&mp4a.audio.channelcount) {
        refuse!(Codec, "{} audio channels", mp4a.audio.channelcount);
    }
    let total: u64 = track.samples.iter().map(|sample| sample.size as u64).sum();
    let seconds = track
        .samples
        .iter()
        .map(|sample| u64::from(sample.duration))
        .sum::<u64>() as f64
        / f64::from(track.timescale.get());
    let average = if seconds > 0.0 {
        (total as f64 * 8.0 / seconds) as u32
    } else {
        0
    };
    let largest = track
        .samples
        .iter()
        .map(|sample| sample.size)
        .max()
        .unwrap_or(0) as u32;
    track.entry = SampleEntry::Mp4a(Mp4aBox {
        audio: mp4a.audio.clone(),
        esds_box: EsdsBox {
            es: EsDescriptor {
                es_id: 0,
                stream_priority: Uint::new(0),
                depends_on_es_id: None,
                url_string: None,
                ocr_es_id: None,
                dec_config_descr: DecoderConfigDescriptor {
                    object_type_indication: 0x40,
                    stream_type: Uint::new(5),
                    up_stream: Uint::new(0),
                    buffer_size_db: Uint::new(largest),
                    max_bitrate: average,
                    avg_bitrate: average,
                    dec_specific_info: Some(DecoderSpecificInfo {
                        payload: info.payload.clone(),
                    }),
                },
                sl_config_descr: SlConfigDescriptor,
            },
        },
        unknown_boxes: Vec::new(),
    });
    let packets = track
        .samples
        .iter()
        .map(|sample| Packet {
            offset: sample.offset,
            size: sample.size,
            pts_ns: presented_ns(track, movie_timescale, sample.dts),
            end_ns: Some(presented_ns(
                track,
                movie_timescale,
                sample.dts + i64::from(sample.duration),
            )),
            keyframe: true,
        })
        .collect();
    Ok(AudioTrack {
        codec: AudioCodec::Aac,
        packets,
    })
}

pub(crate) fn parse(bytes: &[u8]) -> Result<(Mp4, Demuxed)> {
    let boxes = top_level(bytes)?;
    match boxes.first() {
        Some(([b'f', b't', b'y', b'p'], ..)) => {}
        _ => refuse!(Container, "not an MP4 file"),
    }
    let (mut moov, mut mdats) = (None, Vec::new());
    for (index, &(name, start, data, end)) in boxes.iter().enumerate() {
        match &name {
            b"ftyp" if index == 0 => {
                let (ftyp, _) = FtypBox::decode(&bytes[start..end]).map_err(|_| {
                    err(ClipErrorCode::Container, "an ftyp box that does not parse")
                })?;
                if ftyp.major_brand == Brand::new(*b"qt  ") {
                    refuse!(Container, "a QuickTime movie, not MP4");
                }
                let mut brands = std::iter::once(&ftyp.major_brand).chain(&ftyp.compatible_brands);
                if !brands.any(|brand| BRANDS.iter().any(|known| *brand == Brand::new(**known))) {
                    refuse!(Container, "no MP4 brand");
                }
            }
            b"moov" if moov.is_none() => moov = Some((start, end)),
            b"mdat" => mdats.push((data, end)),
            // Free space, and metadata kept outside the movie: never copied.
            b"free" | b"skip" | b"wide" | b"uuid" | b"meta" | b"udta" => {}
            b"moof" | b"mfra" | b"sidx" | b"styp" | b"emsg" | b"ssix" | b"prft" => {
                refuse!(Container, "fragmented MP4")
            }
            other => refuse!(
                Container,
                "box {:?} at the top level",
                String::from_utf8_lossy(other)
            ),
        }
    }
    let Some((moov_start, moov_end)) = moov else {
        refuse!(Container, "no movie box");
    };
    if mdats.is_empty() {
        refuse!(Container, "no media data");
    }
    let (movie, _) = MoovBox::decode(&bytes[moov_start..moov_end])
        .map_err(|_| err(ClipErrorCode::Corrupt, "the movie box does not parse"))?;
    if movie.mvex_box.is_some() {
        refuse!(Container, "fragmented MP4");
    }

    let timescale = movie.mvhd_box.timescale;
    let (mut video, mut audio) = (None, None);
    for trak in &movie.trak_boxes {
        match trak.mdia_box.hdlr_box.handler_type {
            HdlrBox::HANDLER_TYPE_VIDE if video.is_none() => {
                video = Some(track(trak, &mdats, timescale, true)?)
            }
            HdlrBox::HANDLER_TYPE_SOUN if audio.is_none() => {
                audio = Some(track(trak, &mdats, timescale, false)?)
            }
            HdlrBox::HANDLER_TYPE_VIDE => refuse!(Tracks, "more than one video track"),
            HdlrBox::HANDLER_TYPE_SOUN => refuse!(Tracks, "more than one audio track"),
            other => refuse!(Tracks, "a {:?} track", String::from_utf8_lossy(&other)),
        }
    }
    let Some(mut video) = video else {
        refuse!(Tracks, "no video track");
    };
    let video_track = video_track(bytes, &mut video, timescale)?;
    let audio_track = match audio.as_mut() {
        Some(audio) => Some(audio_track(audio, timescale)?),
        None => None,
    };
    let declared = ns(
        i64::try_from(movie.mvhd_box.duration).unwrap_or(i64::MAX / 2),
        timescale,
    );
    Ok((
        Mp4 {
            timescale,
            video,
            audio,
        },
        Demuxed {
            container: Container::Mp4,
            video: video_track,
            audio: audio_track,
            declared_duration_ns: declared,
        },
    ))
}

// Writing.

/// The copy's movie timescale: the input's, multiplied up to at least a
/// millisecond's precision, and the factor. A track's delay is copied
/// exactly (its ticks times the factor), so the copy starts each track
/// when the input did; the durations, computed, round down by less than a
/// millisecond.
fn movie_timescale(input: NonZeroU32) -> (NonZeroU32, u64) {
    let factor = 1000u32.div_ceil(input.get());
    (
        NonZeroU32::new(input.get() * factor).expect("a positive timescale"),
        u64::from(factor),
    )
}

fn presentation_ticks(track: &Track) -> i64 {
    track
        .samples
        .iter()
        .map(|sample| sample.dts + sample.composition_offset + i64::from(sample.duration))
        .max()
        .unwrap_or(0)
        - track.media_time
}

fn to_movie(ticks: i64, timescale: NonZeroU32, movie: NonZeroU32) -> u64 {
    (i128::from(ticks.max(0)) * i128::from(movie.get()) / i128::from(timescale.get())) as u64
}

fn stbl(track: &Track, chunks: &[(usize, usize)], offsets: &[u32]) -> Result<StblBox> {
    let samples = &track.samples;
    let stts_box = SttsBox::from_sample_deltas(samples.iter().map(|sample| sample.duration))
        .map_err(|_| err(ClipErrorCode::Corrupt, "the sample durations do not encode"))?;
    let ctts_box = if samples.iter().any(|sample| sample.composition_offset != 0) {
        let mut entries: Vec<CttsEntry> = Vec::new();
        for sample in samples {
            match entries.last_mut() {
                Some(last) if last.sample_offset == sample.composition_offset => {
                    last.sample_count += 1
                }
                _ => entries.push(CttsEntry {
                    sample_count: 1,
                    sample_offset: sample.composition_offset,
                }),
            }
        }
        Some(CttsBox {
            version: u8::from(samples.iter().any(|sample| sample.composition_offset < 0)),
            entries,
        })
    } else {
        None
    };
    let mut stsc: Vec<StscEntry> = Vec::new();
    for (index, &(_, count)) in chunks.iter().enumerate() {
        if stsc
            .last()
            .is_some_and(|last| last.sample_per_chunk == count as u32)
        {
            continue;
        }
        stsc.push(StscEntry {
            first_chunk: NonZeroU32::new(index as u32 + 1).expect("one-based"),
            sample_per_chunk: count as u32,
            sample_description_index: NonZeroU32::MIN,
        });
    }
    let stss_box = if samples.iter().all(|sample| sample.sync) {
        None
    } else {
        Some(StssBox {
            sample_numbers: samples
                .iter()
                .enumerate()
                .filter(|(_, sample)| sample.sync)
                .map(|(index, _)| NonZeroU32::new(index as u32 + 1).expect("one-based"))
                .collect(),
        })
    };
    Ok(StblBox {
        stsd_box: StsdBox {
            entries: vec![track.entry.clone()],
        },
        stts_box,
        ctts_box,
        cslg_box: None,
        stsc_box: StscBox { entries: stsc },
        stsz_box: StszBox::Variable {
            entry_sizes: samples.iter().map(|sample| sample.size as u32).collect(),
        },
        stco_or_co64_box: Either::A(StcoBox {
            chunk_offsets: offsets.to_vec(),
        }),
        stss_box,
        sdtp_box: None,
        unknown_boxes: Vec::new(),
    })
}

/// A track's delay and how long it is shown after it, in the copy's movie
/// timescale.
fn movie_span(track: &Track, movie: (NonZeroU32, u64)) -> (u64, u64) {
    (
        track.delay.saturating_mul(movie.1),
        to_movie(presentation_ticks(track), track.timescale, movie.0),
    )
}

fn trak(
    track: &Track,
    id: u32,
    video: bool,
    movie: (NonZeroU32, u64),
    chunks: &[(usize, usize)],
    offsets: &[u32],
) -> Result<TrakBox> {
    let zero = Mp4FileTime::from_secs(0);
    let (delay, shown) = movie_span(track, movie);
    let mut edits = Vec::new();
    if delay != 0 {
        edits.push(ElstEntry {
            edit_duration: delay,
            media_time: -1,
            media_rate: FixedPointNumber::new(1, 0),
        });
    }
    if delay != 0 || track.media_time != 0 {
        edits.push(ElstEntry {
            edit_duration: shown,
            media_time: track.media_time,
            media_rate: FixedPointNumber::new(1, 0),
        });
    }
    let media: u64 = track
        .samples
        .iter()
        .map(|sample| u64::from(sample.duration))
        .sum();
    Ok(TrakBox {
        tkhd_box: TkhdBox {
            flag_track_enabled: true,
            flag_track_in_movie: true,
            flag_track_in_preview: false,
            flag_track_size_is_aspect_ratio: false,
            creation_time: zero,
            modification_time: zero,
            track_id: id,
            duration: delay + shown,
            layer: TkhdBox::DEFAULT_LAYER,
            alternate_group: TkhdBox::DEFAULT_ALTERNATE_GROUP,
            volume: if video {
                TkhdBox::DEFAULT_VIDEO_VOLUME
            } else {
                TkhdBox::DEFAULT_AUDIO_VOLUME
            },
            matrix: if video {
                track.matrix
            } else {
                TkhdBox::DEFAULT_MATRIX
            },
            width: if video {
                track.tkhd_width
            } else {
                FixedPointNumber::new(0, 0)
            },
            height: if video {
                track.tkhd_height
            } else {
                FixedPointNumber::new(0, 0)
            },
        },
        edts_box: (!edits.is_empty()).then(|| EdtsBox {
            elst_box: Some(ElstBox { entries: edits }),
            unknown_boxes: Vec::new(),
        }),
        mdia_box: MdiaBox {
            mdhd_box: MdhdBox {
                creation_time: zero,
                modification_time: zero,
                timescale: track.timescale,
                duration: media,
                language: LanguageCode::UNDEFINED,
            },
            hdlr_box: HdlrBox {
                handler_type: if video {
                    HdlrBox::HANDLER_TYPE_VIDE
                } else {
                    HdlrBox::HANDLER_TYPE_SOUN
                },
                name: vec![0],
            },
            minf_box: MinfBox {
                media_header: Some(if video {
                    MediaHeader::Vmhd(VmhdBox::default())
                } else {
                    MediaHeader::Smhd(SmhdBox::default())
                }),
                dinf_box: DinfBox::LOCAL_FILE,
                stbl_box: stbl(track, chunks, offsets)?,
                unknown_boxes: Vec::new(),
            },
            unknown_boxes: Vec::new(),
        },
        unknown_boxes: Vec::new(),
    })
}

/// Samples gathered in chunks of about half a second of the clip, video
/// then audio, so a player reading from the start finds both close
/// together. Each turn takes the window holding the earliest sample still
/// to place, so a stretch of the timeline without samples costs nothing,
/// however far apart the file's timestamps are.
fn chunks(mp4: &Mp4) -> Vec<(usize, usize, usize)> {
    const WINDOW_NS: i128 = 500_000_000;
    let tracks: Vec<&Track> = std::iter::once(&mp4.video)
        .chain(mp4.audio.as_ref())
        .collect();
    let at = |track: &Track, index: usize| {
        i128::from(presented_ns(track, mp4.timescale, track.samples[index].dts))
    };
    let mut next = vec![0usize; tracks.len()];
    let mut out = Vec::new();
    while let Some(earliest) = tracks
        .iter()
        .zip(&next)
        .filter(|(track, &index)| index < track.samples.len())
        .map(|(track, &index)| at(track, index))
        .min()
    {
        let window_end = earliest - earliest.rem_euclid(WINDOW_NS) + WINDOW_NS;
        for (number, track) in tracks.iter().enumerate() {
            let start = next[number];
            let mut end = start;
            while end < track.samples.len() && at(track, end) < window_end {
                end += 1;
            }
            if end > start {
                out.push((number, start, end - start));
                next[number] = end;
            }
        }
    }
    out
}

pub(crate) fn write(bytes: &[u8], mp4: &Mp4) -> Result<Vec<u8>> {
    let layout = chunks(mp4);
    let tracks: Vec<&Track> = std::iter::once(&mp4.video)
        .chain(mp4.audio.as_ref())
        .collect();
    let per_track = |number: usize| -> Vec<(usize, usize)> {
        layout
            .iter()
            .filter(|(track, ..)| *track == number)
            .map(|&(_, first, count)| (first, count))
            .collect()
    };
    let track_chunks: Vec<Vec<(usize, usize)>> = (0..tracks.len()).map(per_track).collect();

    let movie = movie_timescale(mp4.timescale);
    let movie_ticks = tracks
        .iter()
        .map(|track| {
            let (delay, shown) = movie_span(track, movie);
            delay + shown
        })
        .max()
        .unwrap_or(0);
    let moov = |offsets: &[Vec<u32>]| -> Result<Vec<u8>> {
        let zero = Mp4FileTime::from_secs(0);
        let mut trak_boxes = Vec::new();
        for (number, track) in tracks.iter().enumerate() {
            trak_boxes.push(trak(
                track,
                number as u32 + 1,
                number == 0,
                movie,
                &track_chunks[number],
                &offsets[number],
            )?);
        }
        MoovBox {
            mvhd_box: MvhdBox {
                creation_time: zero,
                modification_time: zero,
                timescale: movie.0,
                duration: movie_ticks,
                rate: MvhdBox::DEFAULT_RATE,
                volume: MvhdBox::DEFAULT_VOLUME,
                matrix: MvhdBox::DEFAULT_MATRIX,
                next_track_id: tracks.len() as u32 + 1,
            },
            trak_boxes,
            mvex_box: None,
            unknown_boxes: Vec::new(),
        }
        .encode_to_vec()
        .map_err(|_| err(ClipErrorCode::Corrupt, "the movie box does not encode"))
    };
    let ftyp = FtypBox {
        major_brand: Brand::ISOM,
        minor_version: 512,
        compatible_brands: vec![Brand::ISOM, Brand::ISO2, Brand::AVC1, Brand::MP41],
    }
    .encode_to_vec()
    .map_err(|_| err(ClipErrorCode::Corrupt, "the file type box does not encode"))?;

    // Chunk offsets are 32-bit and the movie box keeps its size whatever
    // they are: measured with zeros, then written with the real ones.
    let placeholder: Vec<Vec<u32>> = track_chunks
        .iter()
        .map(|chunks| vec![0; chunks.len()])
        .collect();
    let moov_len = moov(&placeholder)?.len();
    let payload: usize = layout
        .iter()
        .map(|&(track, first, count)| {
            tracks[track].samples[first..first + count]
                .iter()
                .map(|s| s.size)
                .sum::<usize>()
        })
        .sum();
    let mdat_start = ftyp.len() + moov_len + 8;
    let mut offsets: Vec<Vec<u32>> = vec![Vec::new(); tracks.len()];
    let mut at = mdat_start;
    for &(track, first, count) in &layout {
        offsets[track].push(at as u32);
        at += tracks[track].samples[first..first + count]
            .iter()
            .map(|s| s.size)
            .sum::<usize>();
    }
    let moov_bytes = moov(&offsets)?;
    if moov_bytes.len() != moov_len || payload + 8 > u32::MAX as usize {
        refuse!(Corrupt, "the movie box changed size");
    }

    let mut out = Vec::with_capacity(mdat_start + payload);
    out.extend_from_slice(&ftyp);
    out.extend_from_slice(&moov_bytes);
    out.extend_from_slice(&((payload + 8) as u32).to_be_bytes());
    out.extend_from_slice(b"mdat");
    for &(track, first, count) in &layout {
        for sample in &tracks[track].samples[first..first + count] {
            out.extend_from_slice(&bytes[sample.offset..sample.offset + sample.size]);
        }
    }
    Ok(out)
}

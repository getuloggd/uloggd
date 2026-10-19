//! Clips built to hurt: sample tables, element sizes and counts that claim
//! far more than the file holds, timestamps far apart, nesting deep. Each
//! must be refused with its code (or, where it is a clip by the rules,
//! copied) without a large allocation and without a long loop.
//!
//! The allocator of this test binary refuses any single request over
//! 64 MiB, which ends the process: a count used to size an allocation
//! fails the run instead of passing on a machine with memory to spare.
//! Each case also measures the most memory its thread held while it ran.

use shiguredo_mp4::boxes::{
    EdtsBox, ElstBox, ElstEntry, HdlrBox, MoovBox, StblBox, StcoBox, StscBox, StscEntry, StszBox,
    SttsBox, SttsEntry, TrakBox,
};
use shiguredo_mp4::{Decode, Either, Encode, FixedPointNumber};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::num::NonZeroU32;
use std::sync::mpsc;
use std::time::Duration;
use uloggd_media_core::{probe, sanitize, ClipErrorCode};

const CAP: usize = 64 << 20;

thread_local! {
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
}

fn note(delta: isize) {
    let _ = LIVE.try_with(|live| {
        let now = live.get() + delta;
        live.set(now);
        let _ = PEAK.try_with(|peak| peak.set(peak.get().max(now)));
    });
}

struct Capped;

// SAFETY: every call is passed to the system allocator unchanged, or
// refused with a null pointer, which the caller treats as a failure.
unsafe impl GlobalAlloc for Capped {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if layout.size() > CAP {
            return std::ptr::null_mut();
        }
        let pointer = unsafe { System.alloc(layout) };
        if !pointer.is_null() {
            note(layout.size() as isize);
        }
        pointer
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if layout.size() > CAP {
            return std::ptr::null_mut();
        }
        let pointer = unsafe { System.alloc_zeroed(layout) };
        if !pointer.is_null() {
            note(layout.size() as isize);
        }
        pointer
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        unsafe { System.dealloc(pointer, layout) };
        note(-(layout.size() as isize));
    }

    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        if size > CAP {
            return std::ptr::null_mut();
        }
        let moved = unsafe { System.realloc(pointer, layout, size) };
        if !moved.is_null() {
            note(size as isize - layout.size() as isize);
        }
        moved
    }
}

#[global_allocator]
static ALLOCATOR: Capped = Capped;

/// What `run` answers, and the most memory the thread held at once while
/// it ran, beyond what it held before.
fn measured<T>(run: impl FnOnce() -> T) -> (T, usize) {
    let start = LIVE.with(Cell::get);
    PEAK.with(|peak| peak.set(start));
    let out = run();
    let most = PEAK.with(Cell::get) - start;
    (out, most.max(0) as usize)
}

/// The probe's refusal, which must cost under 4 MiB of memory.
fn refused(bytes: &[u8]) -> ClipErrorCode {
    let (result, most) = measured(|| probe(bytes));
    assert!(most < 4 << 20, "{most} bytes held");
    match result {
        Ok(clip) => panic!("accepted: {clip:?}"),
        Err(error) => error.code,
    }
}

#[test]
fn the_meter_sees_what_a_thread_holds() {
    let (held, most) = measured(|| vec![1u8; 8 << 20]);
    assert!(most >= 8 << 20, "{most}");
    let (_, most) = measured(|| held.len());
    assert!(most < 1 << 20, "{most}");
}

fn fixture(name: &str) -> Vec<u8> {
    let path = format!("{}/../fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|error| panic!("{path}: {error}"))
}

// MP4.

/// Where the first box of a type is (its size field), searching from
/// `from`.
fn find(bytes: &[u8], name: &[u8; 4], from: usize) -> usize {
    from + bytes[from..]
        .windows(4)
        .position(|window| window == name)
        .unwrap_or_else(|| panic!("no {}", String::from_utf8_lossy(name)))
        - 4
}

/// h264-aac.mp4 with a 32-bit field of its first box of a type (the
/// video's) replaced, in place: a count or a size claiming what the box
/// does not hold.
fn patched(name: &[u8; 4], field: usize, value: u32) -> Vec<u8> {
    let mut bytes = fixture("h264-aac.mp4");
    let at = find(&bytes, name, 0) + field;
    bytes[at..at + 4].copy_from_slice(&value.to_be_bytes());
    bytes
}

/// The fixture's top-level boxes: type, start, end.
fn top_level(bytes: &[u8]) -> Vec<([u8; 4], usize, usize)> {
    let mut boxes = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let size = u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        boxes.push((bytes[at + 4..at + 8].try_into().unwrap(), at, at + size));
        at += size;
    }
    boxes
}

fn track_of(moov: &mut MoovBox, video: bool) -> &mut TrakBox {
    let handler = if video {
        HdlrBox::HANDLER_TYPE_VIDE
    } else {
        HdlrBox::HANDLER_TYPE_SOUN
    };
    moov.trak_boxes
        .iter_mut()
        .find(|trak| trak.mdia_box.hdlr_box.handler_type == handler)
        .expect("the fixture has both tracks")
}

fn stbl(trak: &mut TrakBox) -> &mut StblBox {
    &mut trak.mdia_box.minf_box.stbl_box
}

/// h264-aac.mp4 with its movie box changed by `edit` (given where the
/// media data starts) and `extra` zero bytes at the end of its media data,
/// laid out again as ftyp, moov, mdat, every chunk offset following.
fn rebuilt(edit: impl FnOnce(&mut MoovBox, u32), extra: usize) -> Vec<u8> {
    rebuilt_after(edit, extra, 0)
}

/// The same, with `empty` media data boxes of no bytes before the media.
fn rebuilt_after(edit: impl FnOnce(&mut MoovBox, u32), extra: usize, empty: usize) -> Vec<u8> {
    let original = fixture("h264-aac.mp4");
    let boxes = top_level(&original);
    let part = |name: &[u8; 4]| {
        let &(_, start, end) = boxes.iter().find(|(kind, ..)| kind == name).unwrap();
        (start, end)
    };
    let (ftyp, moov, mdat) = (part(b"ftyp"), part(b"moov"), part(b"mdat"));
    let media = &original[mdat.0 + 8..mdat.1];
    let (mut movie, _) = MoovBox::decode(&original[moov.0..moov.1]).unwrap();
    edit(&mut movie, (mdat.0 + 8) as u32);
    let length = movie.encode_to_vec().unwrap().len();
    let shift = (ftyp.1 - ftyp.0 + length + 8 * empty + 8) as i64 - (mdat.0 + 8) as i64;
    for trak in &mut movie.trak_boxes {
        if let Either::A(stco) = &mut trak.mdia_box.minf_box.stbl_box.stco_or_co64_box {
            for offset in &mut stco.chunk_offsets {
                *offset = (i64::from(*offset) + shift) as u32;
            }
        }
    }
    let moov_bytes = movie.encode_to_vec().unwrap();
    assert_eq!(moov_bytes.len(), length);
    let mut out = original[ftyp.0..ftyp.1].to_vec();
    out.extend_from_slice(&moov_bytes);
    for _ in 0..empty {
        out.extend_from_slice(&[0, 0, 0, 8, b'm', b'd', b'a', b't']);
    }
    out.extend_from_slice(&((8 + media.len() + extra) as u32).to_be_bytes());
    out.extend_from_slice(b"mdat");
    out.extend_from_slice(media);
    out.resize(out.len() + extra, 0);
    out
}

/// One chunk of `count` samples of `size` bytes each (stsz's fixed form)
/// at the start of the media data, each lasting `delta`.
fn fixed_samples(stbl: &mut StblBox, media: u32, count: u32, size: u32, delta: u32) {
    stbl.stts_box = SttsBox {
        entries: vec![SttsEntry {
            sample_count: count,
            sample_delta: delta,
        }],
    };
    stbl.ctts_box = None;
    stbl.stss_box = None;
    stbl.stsz_box = StszBox::Fixed {
        sample_size: NonZeroU32::new(size).unwrap(),
        sample_count: count,
    };
    stbl.stsc_box = StscBox {
        entries: vec![StscEntry {
            first_chunk: NonZeroU32::MIN,
            sample_per_chunk: count,
            sample_description_index: NonZeroU32::MIN,
        }],
    };
    stbl.stco_or_co64_box = Either::A(StcoBox {
        chunk_offsets: vec![media],
    });
}

#[test]
fn four_billion_samples_from_a_few_bytes_of_table() {
    // The review's clip: stts and a fixed-form stsz each declaring
    // 0xFFFFFFFE one-byte samples, which once reserved 160 GiB up front
    // and ended the process.
    let bytes = rebuilt(
        |moov, media| fixed_samples(stbl(track_of(moov, true)), media, 0xFFFF_FFFE, 1, 1024),
        0,
    );
    assert_eq!(refused(&bytes), ClipErrorCode::Corrupt);
    // The same for the audio track, behind a sound video track.
    let bytes = rebuilt(
        |moov, media| fixed_samples(stbl(track_of(moov, false)), media, 0xFFFF_FFFE, 1, 1024),
        0,
    );
    assert_eq!(refused(&bytes), ClipErrorCode::Corrupt);
}

#[test]
fn samples_that_need_more_bytes_than_the_media_data_holds() {
    // 200 chunks of one 1000-byte sample, all at the same place: each
    // sample lies inside the media data, together they need 18 times it.
    let bytes = rebuilt(
        |moov, media| {
            let stbl = stbl(track_of(moov, true));
            fixed_samples(stbl, media, 200, 1000, 1024);
            stbl.stsc_box.entries[0].sample_per_chunk = 1;
            stbl.stco_or_co64_box = Either::A(StcoBox {
                chunk_offsets: vec![media; 200],
            });
        },
        0,
    );
    assert_eq!(refused(&bytes), ClipErrorCode::Corrupt);
    // A table form whose sizes add up past it.
    let bytes = rebuilt(
        |moov, media| {
            let stbl = stbl(track_of(moov, true));
            fixed_samples(stbl, media, 3, 1, 1024);
            stbl.stsz_box = StszBox::Variable {
                entry_sizes: vec![1, 1, 1 << 30],
            };
        },
        0,
    );
    assert_eq!(refused(&bytes), ClipErrorCode::Corrupt);
}

#[test]
fn counts_the_tables_do_not_hold() {
    // In place on the video's boxes: an entry count past the box's end
    // (stts, stco, stsc, stsz's table form), or entries that disagree.
    for (name, field) in [
        (b"stts", 12),
        (b"stco", 12),
        (b"stsc", 12),
        (b"stsz", 16),
        (b"ctts", 12),
        (b"stss", 12),
    ] {
        let bytes = patched(name, field, 0xFFFF_FFFE);
        assert_eq!(
            refused(&bytes),
            ClipErrorCode::Corrupt,
            "{}",
            String::from_utf8_lossy(name)
        );
    }
    // The first stts entry's sample count, and the first stsc entry's
    // samples per chunk.
    assert_eq!(
        refused(&patched(b"stts", 16, 0xFFFF_FFFE)),
        ClipErrorCode::Corrupt
    );
    assert_eq!(
        refused(&patched(b"stsc", 20, 0xFFFF_FFFE)),
        ClipErrorCode::Corrupt
    );
}

#[test]
fn more_frames_than_a_clip_can_have_in_bytes_that_hold_them() {
    // 7,000,000 one-byte frames in 7 MB of media data: the file can carry
    // them, a clip cannot. Lasting no time, they are too many a second;
    // lasting 683 s, too long. Nothing is kept for each.
    for (delta, code) in [(0, ClipErrorCode::Dimensions), (1, ClipErrorCode::Duration)] {
        let bytes = rebuilt(
            |moov, media| fixed_samples(stbl(track_of(moov, true)), media, 7_000_000, 1, delta),
            7_000_000,
        );
        assert!(bytes.len() <= uloggd_media_core::MAX_BYTES);
        assert_eq!(refused(&bytes), code, "delta {delta}");
    }
    // 30,000 one-byte audio packets in 0.6 s: none is that short.
    let bytes = rebuilt(
        |moov, media| fixed_samples(stbl(track_of(moov, false)), media, 30_000, 1, 1),
        30_000,
    );
    assert_eq!(refused(&bytes), ClipErrorCode::Corrupt);
}

#[test]
fn timestamps_far_apart_cost_no_time() {
    // Audio whose first 100 packets are 4.29 billion seconds apart (a
    // timescale of 1) and edited out, then 42 packets at 0 lasting nothing:
    // within the rules (audio may start before the clip), and once a
    // remux walked its timeline half a second at a time, for ever.
    let bytes = rebuilt(
        |moov, _| {
            let trak = track_of(moov, false);
            trak.mdia_box.mdhd_box.timescale = NonZeroU32::MIN;
            let skipped = 100u32;
            let stbl = stbl(trak);
            let total = match &stbl.stsz_box {
                StszBox::Variable { entry_sizes } => entry_sizes.len() as u32,
                StszBox::Fixed { sample_count, .. } => *sample_count,
            };
            stbl.stts_box = SttsBox {
                entries: vec![
                    SttsEntry {
                        sample_count: skipped,
                        sample_delta: u32::MAX,
                    },
                    SttsEntry {
                        sample_count: total - skipped,
                        sample_delta: 0,
                    },
                ],
            };
            trak.edts_box = Some(EdtsBox {
                elst_box: Some(ElstBox {
                    entries: vec![ElstEntry {
                        edit_duration: 0,
                        media_time: i64::from(skipped) * i64::from(u32::MAX),
                        media_rate: FixedPointNumber::new(1, 0),
                    }],
                }),
                unknown_boxes: Vec::new(),
            });
        },
        0,
    );
    let before = probe(&bytes).unwrap();
    let copy = within_30_s(move || sanitize(&bytes)).unwrap();
    let after = probe(&copy).unwrap();
    assert_eq!(
        (after.duration_ms, after.frame_rate),
        (before.duration_ms, before.frame_rate)
    );
}

#[test]
fn many_empty_media_data_boxes_cost_no_time() {
    // 800,000 empty mdat boxes in front of the media, and 24,000 audio
    // packets in the media behind them: each packet's box is found by
    // halving, not by walking the 800,000 (19 billion steps).
    let bytes = rebuilt_after(
        |moov, media| fixed_samples(stbl(track_of(moov, false)), media, 24_000, 1, 100),
        24_000,
        800_000,
    );
    assert!(bytes.len() <= uloggd_media_core::MAX_BYTES);
    // 24,000 packets of 2.1 ms: 50 s of audio in a clip declaring 3.
    let refusal = within_30_s(move || probe(&bytes)).unwrap_err();
    assert_eq!(refusal.code, ClipErrorCode::Duration);
}

/// What `run` answers, or a failure if it takes more than 30 seconds (a
/// loop that never ends is left running until the test binary exits).
fn within_30_s<T: Send + 'static>(run: impl FnOnce() -> T + Send + 'static) -> T {
    let (done, finished) = mpsc::channel();
    std::thread::spawn(move || done.send(run()));
    finished
        .recv_timeout(Duration::from_secs(30))
        .expect("done within 30 s")
}

// WebM.

fn element(id: &[u8], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.push(0x01);
    out.extend_from_slice(&(body.len() as u64).to_be_bytes()[1..]);
    out.extend_from_slice(body);
    out
}

/// An element of unknown size, as live streaming writers make.
fn unknown_size(id: &[u8], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&[0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
    out.extend_from_slice(body);
    out
}

fn uint(id: &[u8], value: u64) -> Vec<u8> {
    element(id, &value.to_be_bytes())
}

const SEGMENT: &[u8] = &[0x18, 0x53, 0x80, 0x67];
const INFO: &[u8] = &[0x15, 0x49, 0xA9, 0x66];
const TRACKS: &[u8] = &[0x16, 0x54, 0xAE, 0x6B];
const CLUSTER: &[u8] = &[0x1F, 0x43, 0xB6, 0x75];
const TAGS: &[u8] = &[0x12, 0x54, 0xC3, 0x67];
const SIMPLE_BLOCK: &[u8] = &[0xA3];

fn ebml_header() -> Vec<u8> {
    element(&[0x1A, 0x45, 0xDF, 0xA3], &element(&[0x42, 0x82], b"webm"))
}

fn info(scale_ns: u64, duration_ticks: f64) -> Vec<u8> {
    let mut body = uint(&[0x2A, 0xD7, 0xB1], scale_ns);
    body.extend(element(&[0x44, 0x89], &duration_ticks.to_be_bytes()));
    element(INFO, &body)
}

/// A 96x54 VP9 track, number 1, and a mono Opus track, number 2.
fn tracks() -> Vec<u8> {
    let mut video = uint(&[0xD7], 1);
    video.extend(uint(&[0x83], 1));
    video.extend(element(&[0x86], b"V_VP9"));
    let mut picture = uint(&[0xB0], 96);
    picture.extend(uint(&[0xBA], 54));
    video.extend(element(&[0xE0], &picture));
    let mut audio = uint(&[0xD7], 2);
    audio.extend(uint(&[0x83], 2));
    audio.extend(element(&[0x86], b"A_OPUS"));
    let mut head = b"OpusHead".to_vec();
    head.extend_from_slice(&[1, 1, 0x38, 0x01, 0x80, 0xBB, 0, 0, 0, 0, 0]);
    audio.extend(element(&[0x63, 0xA2], &head));
    let mut sound = element(&[0xB5], &48_000f64.to_be_bytes());
    sound.extend(uint(&[0x9F], 1));
    audio.extend(element(&[0xE1], &sound));
    let mut body = element(&[0xAE], &video);
    body.extend(element(&[0xAE], &audio));
    element(TRACKS, &body)
}

fn block(track: u8, relative: i16, flags: u8) -> Vec<u8> {
    let mut body = vec![0x80 | track];
    body.extend_from_slice(&relative.to_be_bytes());
    body.extend_from_slice(&[flags, 0xFC]);
    element(SIMPLE_BLOCK, &body)
}

fn webm(segment: &[u8]) -> Vec<u8> {
    let mut out = ebml_header();
    out.extend(element(SEGMENT, segment));
    out
}

#[test]
fn element_sizes_past_the_file() {
    // A segment declaring the largest size a size can say.
    let mut bytes = ebml_header();
    bytes.extend_from_slice(SEGMENT);
    bytes.extend_from_slice(&[0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFE]);
    bytes.extend(info(1_000_000, 1000.0));
    assert_eq!(refused(&bytes), ClipErrorCode::Corrupt);
    // A codec private of a terabyte, inside a track entry of a few bytes.
    let mut entry = uint(&[0xD7], 1);
    entry.extend_from_slice(&[0x63, 0xA2, 0x01, 0, 0x01, 0, 0, 0, 0, 0]);
    let mut segment = info(1_000_000, 1000.0);
    segment.extend(element(TRACKS, &element(&[0xAE], &entry)));
    assert_eq!(refused(&webm(&segment)), ClipErrorCode::Corrupt);
}

#[test]
fn elements_of_unknown_size_where_none_may_be() {
    let mut segment = unknown_size(INFO, &uint(&[0x2A, 0xD7, 0xB1], 1_000_000));
    segment.extend(tracks());
    assert_eq!(refused(&webm(&segment)), ClipErrorCode::Container);

    let mut segment = info(1_000_000, 1000.0);
    segment.extend(tracks());
    let mut cluster = uint(&[0xE7], 0);
    cluster.extend(unknown_size(SIMPLE_BLOCK, &[0x81, 0, 0, 0x80, 0xFC]));
    segment.extend(unknown_size(CLUSTER, &cluster));
    let mut bytes = ebml_header();
    bytes.extend(unknown_size(SEGMENT, &segment));
    assert_eq!(refused(&bytes), ClipErrorCode::Container);

    let mut bytes = unknown_size(&[0x1A, 0x45, 0xDF, 0xA3], &element(&[0x42, 0x82], b"webm"));
    bytes.extend(element(SEGMENT, &info(1_000_000, 1000.0)));
    assert_eq!(refused(&bytes), ClipErrorCode::Container);
}

#[test]
fn nesting_a_hundred_thousand_deep_is_skipped_not_walked() {
    // Tags of 100,000 nested SimpleTags: never descended into.
    const DEPTH: usize = 100_000;
    const HEADER: usize = 2 + 8;
    let mut tags = Vec::with_capacity(DEPTH * HEADER + 16);
    for level in 0..DEPTH {
        tags.extend_from_slice(&[0x67, 0xC8, 0x01]);
        let size = ((DEPTH - 1 - level) * HEADER) as u64;
        tags.extend_from_slice(&size.to_be_bytes()[1..]);
    }
    let mut segment = info(1_000_000, 1000.0);
    segment.extend(tracks());
    segment.extend(element(TAGS, &tags));
    // No frames at all: refused for that, after skipping the tags whole.
    assert_eq!(refused(&webm(&segment)), ClipErrorCode::Duration);
}

#[test]
fn laced_blocks_are_refused() {
    let mut segment = info(1_000_000, 1000.0);
    segment.extend(tracks());
    let mut cluster = uint(&[0xE7], 0);
    // EBML lacing, 256 frames declared.
    let mut body = vec![0x81, 0, 0, 0x86, 0xFF];
    body.extend_from_slice(&[0xFC; 8]);
    cluster.extend(element(SIMPLE_BLOCK, &body));
    segment.extend(element(CLUSTER, &cluster));
    assert_eq!(refused(&webm(&segment)), ClipErrorCode::Container);
}

#[test]
fn more_blocks_than_a_clip_can_have() {
    // 4,000 one-byte video frames a millisecond apart: too many a second;
    // 20 ms apart, too long. 30,000 audio packets a microsecond apart: too
    // many for any codec.
    for (scale, code) in [
        (1_000_000, ClipErrorCode::Dimensions),
        (20_000_000, ClipErrorCode::Duration),
    ] {
        let mut segment = info(scale, 4000.0);
        segment.extend(tracks());
        let mut cluster = uint(&[0xE7], 0);
        for at in 0..4000 {
            cluster.extend(block(1, at, 0x80));
        }
        segment.extend(element(CLUSTER, &cluster));
        assert_eq!(refused(&webm(&segment)), code, "scale {scale}");
    }
    let mut segment = info(1_000, 30_000.0);
    segment.extend(tracks());
    let mut cluster = uint(&[0xE7], 0);
    cluster.extend(block(1, 0, 0x80));
    for at in 0..30_000 {
        cluster.extend(block(2, at, 0x80));
    }
    segment.extend(element(CLUSTER, &cluster));
    assert_eq!(refused(&webm(&segment)), ClipErrorCode::Corrupt);
}

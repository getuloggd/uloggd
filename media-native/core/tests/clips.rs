//! The rules and the copies, on the clips in media-native/fixtures (made by
//! fixtures/make-fixtures.sh with ffmpeg): what is accepted and what it is,
//! what is refused and why, what a sanitized copy keeps and drops, and the
//! frames decoded from it.

use uloggd_media_core::{
    frames, probe, sanitize, AudioCodec, ClipErrorCode, Container, VideoCodec,
};

fn fixture(name: &str) -> Vec<u8> {
    let path = format!("{}/../fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|error| panic!("{path}: {error}"))
}

fn refused(bytes: &[u8]) -> ClipErrorCode {
    match probe(bytes) {
        Ok(probe) => panic!("accepted: {probe:?}"),
        Err(error) => error.code,
    }
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack
        .windows(needle.len())
        .any(|window| window == needle)
}

#[test]
fn a_vp9_opus_webm_is_what_it_says() {
    let bytes = fixture("vp9-opus.webm");
    let clip = probe(&bytes).unwrap();
    assert_eq!(clip.container, Container::Webm);
    assert_eq!(clip.video_codec, VideoCodec::Vp9);
    assert_eq!(clip.audio_codec, Some(AudioCodec::Opus));
    assert_eq!((clip.width, clip.height), (96, 54));
    assert_eq!((clip.display_width, clip.display_height), (96, 54));
    assert_eq!(clip.rotation, 0);
    assert!(
        (2950..=3050).contains(&clip.duration_ms),
        "{}",
        clip.duration_ms
    );
    assert_eq!(clip.frame_rate, 10.0);
    assert!(
        clip.keyframe_interval_max_ms <= 1000,
        "{}",
        clip.keyframe_interval_max_ms
    );
    assert_eq!(clip.bytes as usize, bytes.len());
}

#[test]
fn a_clip_without_audio() {
    let clip = probe(&fixture("vp9-silent.webm")).unwrap();
    assert_eq!(clip.audio_codec, None);
    assert_eq!(clip.video_codec, VideoCodec::Vp9);
}

#[test]
fn an_h264_aac_mp4_with_b_frames() {
    let clip = probe(&fixture("h264-aac.mp4")).unwrap();
    assert_eq!(clip.container, Container::Mp4);
    assert_eq!(clip.video_codec, VideoCodec::H264);
    assert_eq!(clip.audio_codec, Some(AudioCodec::Aac));
    assert_eq!((clip.width, clip.height), (96, 54));
    assert!(
        (2950..=3100).contains(&clip.duration_ms),
        "{}",
        clip.duration_ms
    );
    assert_eq!(clip.frame_rate, 10.0);
}

#[test]
fn a_rotated_phone_clip_is_shown_upright() {
    // ffmpeg's -display_rotation 90 turns it a quarter counterclockwise,
    // which is three quarters clockwise.
    let clip = probe(&fixture("h264-rotated.mp4")).unwrap();
    assert_eq!(clip.rotation, 270);
    assert_eq!((clip.width, clip.height), (96, 54));
    assert_eq!((clip.display_width, clip.display_height), (54, 96));
}

#[test]
fn refusals_carry_their_reason() {
    assert_eq!(refused(&fixture("two-video.webm")), ClipErrorCode::Tracks);
    assert_eq!(refused(&fixture("hevc.mp4")), ClipErrorCode::Codec);
    assert_eq!(refused(&fixture("av1.webm")), ClipErrorCode::Codec);
    assert_eq!(refused(&fixture("vp9-10bit.webm")), ClipErrorCode::Codec);
    assert_eq!(refused(&fixture("long-70s.webm")), ClipErrorCode::Duration);
    assert_eq!(
        refused(&fixture("keyframes-5s.webm")),
        ClipErrorCode::Keyframes
    );
    assert_eq!(refused(&[]), ClipErrorCode::Container);
    assert_eq!(
        refused(b"GIF89a, not a clip at all"),
        ClipErrorCode::Container
    );
    assert_eq!(refused(&vec![0; 7 * 1024 * 1024 + 1]), ClipErrorCode::Size);
}

#[test]
fn trailing_bytes_are_refused() {
    for name in ["vp9-opus.webm", "h264-aac.mp4"] {
        let mut bytes = fixture(name);
        bytes.extend_from_slice(b"hidden payload after the clip");
        assert_eq!(refused(&bytes), ClipErrorCode::Container, "{name}");
    }
}

#[test]
fn a_cut_or_damaged_clip_is_refused_without_a_crash() {
    for name in ["vp9-opus.webm", "h264-aac.mp4", "h264-rotated.mp4"] {
        let bytes = fixture(name);
        for cut in (1..bytes.len()).step_by(61) {
            assert!(probe(&bytes[..cut]).is_err(), "{name} cut at {cut}");
        }
        // Flipped bytes inside the frames themselves: whatever the result,
        // the decoders must neither crash nor hang.
        let mut state = 0x2545_F491_4F6C_DD1Du64;
        for _ in 0..40 {
            let mut damaged = bytes.clone();
            for _ in 0..8 {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                let at = (state as usize) % damaged.len();
                damaged[at] ^= (state >> 32) as u8 | 1;
            }
            let _ = probe(&damaged);
            let _ = sanitize(&damaged);
            let _ = frames(&damaged, &[0.0, 1500.0, 2900.0], 48);
        }
    }
}

#[test]
fn the_sanitized_copy_drops_every_tag() {
    // ffmpeg writes the place as a 3GPP loci box, in udta beside the title
    // and the software name.
    let original = fixture("h264-gps.mp4");
    for kept in [&b"loci"[..], b"Private title", b"Lavf"] {
        assert!(contains(&original, kept), "the fixture carries {kept:?}");
    }
    let copy = sanitize(&original).unwrap();
    for leak in [&b"loci"[..], b"Private title", b"Lavf", b"udta", b"meta"] {
        assert!(!contains(&copy, leak), "{}", String::from_utf8_lossy(leak));
    }
    let webm = sanitize(&fixture("vp9-opus.webm")).unwrap();
    for leak in [&b"Lavf"[..], b"Lavc", b"ENCODER", b"DURATION"] {
        assert!(!contains(&webm, leak), "{}", String::from_utf8_lossy(leak));
    }
}

#[test]
fn the_copy_is_the_same_clip_laid_out_for_playback() {
    for name in [
        "vp9-opus.webm",
        "vp9-silent.webm",
        "h264-aac.mp4",
        "h264-gps.mp4",
        "h264-rotated.mp4",
    ] {
        let original = fixture(name);
        let copy = sanitize(&original).unwrap();
        let (before, after) = (probe(&original).unwrap(), probe(&copy).unwrap());
        assert_eq!(
            (
                before.duration_ms,
                before.frame_rate,
                before.rotation,
                before.display_width
            ),
            (
                after.duration_ms,
                after.frame_rate,
                after.rotation,
                after.display_width
            ),
            "{name}"
        );
        // A copy of a copy changes nothing.
        assert_eq!(sanitize(&copy).unwrap(), copy, "{name}");
        if name.ends_with(".mp4") {
            let moov = copy.windows(4).position(|w| w == b"moov").unwrap();
            let mdat = copy.windows(4).position(|w| w == b"mdat").unwrap();
            assert!(moov < mdat, "{name}: fast start");
        } else {
            assert!(contains(&copy, &[0x1C, 0x53, 0xBB, 0x6B]), "{name}: cues");
        }
    }
}

#[test]
fn frames_are_the_keyframes_at_or_before_each_moment() {
    let copy = sanitize(&fixture("vp9-opus.webm")).unwrap();
    let decoded = frames(&copy, &[0.0, 1500.0, 1999.0, 2999.0, 100_000.0], 64).unwrap();
    assert_eq!(decoded.len(), 5);
    let times: Vec<f64> = decoded.iter().map(|frame| frame.pts_ms).collect();
    assert_eq!(times, vec![0.0, 1000.0, 1000.0, 2000.0, 2000.0]);
    for frame in &decoded {
        assert_eq!((frame.width, frame.height), (64, 36));
        assert_eq!(frame.rgba.len(), 64 * 36 * 4);
        assert!(frame.rgba.chunks(4).all(|pixel| pixel[3] == 255));
    }
    assert_eq!(decoded[1].rgba, decoded[2].rgba);
    assert_ne!(decoded[0].rgba, decoded[1].rgba, "testsrc2 moves");
}

#[test]
fn frames_are_upright_and_never_upscaled() {
    let decoded = frames(&fixture("h264-rotated.mp4"), &[0.0], 1920).unwrap();
    assert_eq!((decoded[0].width, decoded[0].height), (54, 96));
}

#[test]
fn both_decoders_see_the_same_picture() {
    // The same testsrc2 frame, encoded once as VP9 and once as H.264: decoded
    // and converted to RGB they agree, up to compression.
    let vp9 = frames(&fixture("vp9-silent.webm"), &[0.0], 96).unwrap();
    let h264 = frames(&fixture("h264-aac.mp4"), &[0.0], 96).unwrap();
    let difference: u64 = vp9[0]
        .rgba
        .iter()
        .zip(&h264[0].rgba)
        .map(|(a, b)| u64::from(a.abs_diff(*b)))
        .sum();
    let mean = difference as f64 / vp9[0].rgba.len() as f64;
    assert!(mean < 24.0, "mean difference {mean}");
}

#[test]
fn a_refused_clip_is_never_decoded() {
    assert_eq!(
        frames(&fixture("keyframes-5s.webm"), &[0.0], 64)
            .unwrap_err()
            .code,
        ClipErrorCode::Keyframes
    );
}

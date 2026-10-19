//! uloggd-media for Node.js through Node-API: an adapter over
//! uloggd-media-core, nothing more. A refusal is an Error whose message
//! starts with its code ("clip_codec: ..."); index.js lifts the code into
//! `error.code`.

use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Env, Error, Result, Status, Task};
use napi_derive::napi;
use std::panic::{catch_unwind, AssertUnwindSafe};
use uloggd_media_core as core;

fn refusal(error: core::ClipError) -> Error {
    Error::new(Status::GenericFailure, error.to_string())
}

/// A panic is a bug, not a property of the clip; it is reported as a
/// corrupt clip instead of ending the process.
fn guarded<T>(run: impl FnOnce() -> core::Result<T>) -> Result<T> {
    match catch_unwind(AssertUnwindSafe(run)) {
        Ok(result) => result.map_err(refusal),
        Err(_) => Err(Error::new(
            Status::GenericFailure,
            "clip_corrupt: the clip could not be read".to_string(),
        )),
    }
}

#[napi(object)]
pub struct ClipProbe {
    pub container: String,
    pub video_codec: String,
    pub audio_codec: Option<String>,
    pub width: u32,
    pub height: u32,
    pub display_width: u32,
    pub display_height: u32,
    pub rotation: u32,
    pub duration_ms: u32,
    pub frame_rate: f64,
    pub keyframe_interval_max_ms: u32,
    pub bytes: u32,
}

impl From<core::Probe> for ClipProbe {
    fn from(probe: core::Probe) -> Self {
        ClipProbe {
            container: probe.container.as_str().to_string(),
            video_codec: probe.video_codec.as_str().to_string(),
            audio_codec: probe.audio_codec.map(|codec| codec.as_str().to_string()),
            width: probe.width,
            height: probe.height,
            display_width: probe.display_width,
            display_height: probe.display_height,
            rotation: probe.rotation,
            duration_ms: probe.duration_ms,
            frame_rate: probe.frame_rate,
            keyframe_interval_max_ms: probe.keyframe_interval_max_ms,
            bytes: probe.bytes,
        }
    }
}

/// Parses a clip and checks every rule, decoding nothing.
#[napi]
pub fn probe_clip(bytes: Buffer) -> Result<ClipProbe> {
    guarded(|| core::probe(&bytes)).map(ClipProbe::from)
}

/// The clip remuxed without re-encoding and without any metadata.
#[napi]
pub fn sanitize_clip(bytes: Buffer) -> Result<Buffer> {
    guarded(|| core::sanitize(&bytes)).map(Buffer::from)
}

#[napi(object)]
pub struct ClipFrame {
    pub pts_ms: f64,
    pub width: u32,
    pub height: u32,
    pub rgba: Buffer,
}

pub struct FramesTask {
    bytes: Vec<u8>,
    timestamps_ms: Vec<f64>,
    max_side: u32,
}

impl Task for FramesTask {
    type Output = Vec<core::Frame>;
    type JsValue = Vec<ClipFrame>;

    fn compute(&mut self) -> Result<Self::Output> {
        if self.timestamps_ms.is_empty()
            || self.timestamps_ms.len() > core::MAX_TIMESTAMPS
            || self.timestamps_ms.iter().any(|ms| !ms.is_finite())
        {
            return Err(Error::new(
                Status::InvalidArg,
                format!("between 1 and {} finite timestamps", core::MAX_TIMESTAMPS),
            ));
        }
        if !(core::MIN_SIDE..=core::MAX_SIDE).contains(&self.max_side) {
            return Err(Error::new(
                Status::InvalidArg,
                format!("maxSide between {} and {}", core::MIN_SIDE, core::MAX_SIDE),
            ));
        }
        guarded(|| core::frames(&self.bytes, &self.timestamps_ms, self.max_side))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output
            .into_iter()
            .map(|frame| ClipFrame {
                pts_ms: frame.pts_ms,
                width: frame.width,
                height: frame.height,
                rgba: Buffer::from(frame.rgba),
            })
            .collect())
    }
}

/// Decodes, off the JavaScript thread, the keyframe shown at or before each
/// moment, scaled so its longer side is at most `maxSide`.
#[napi(ts_return_type = "Promise<ClipFrame[]>")]
pub fn clip_frames(bytes: Buffer, timestamps_ms: Vec<f64>, max_side: u32) -> AsyncTask<FramesTask> {
    AsyncTask::new(FramesTask {
        bytes: bytes.to_vec(),
        timestamps_ms,
        max_side,
    })
}

/// Both decoders, on two clips built into the module: what a deploy checks
/// first on the server, where the module is cross compiled and was never
/// loaded before. Answers the codecs that decoded, or throws.
#[napi]
pub fn self_test() -> Result<String> {
    const WEBM: &[u8] = include_bytes!("../../fixtures/vp9-silent.webm");
    const MP4: &[u8] = include_bytes!("../../fixtures/h264-rotated.mp4");
    let mut decoded = Vec::new();
    for clip in [WEBM, MP4] {
        let probe = guarded(|| core::probe(clip))?;
        let copy = guarded(|| core::sanitize(clip))?;
        let frames = guarded(|| core::frames(&copy, &[0.0], 64))?;
        if frames.len() != 1 || frames[0].rgba.iter().all(|&byte| byte == 0) {
            return Err(Error::new(
                Status::GenericFailure,
                format!("{} decoded to nothing", probe.video_codec.as_str()),
            ));
        }
        decoded.push(probe.video_codec.as_str());
    }
    Ok(decoded.join("+"))
}

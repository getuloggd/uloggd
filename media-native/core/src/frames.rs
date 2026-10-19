//! Keyframes decoded to RGBA as a player shows them: the pixel aspect ratio
//! and the rotation applied, scaled to fit a bound. Only keyframes are ever
//! decoded (each stands alone), so the cost is a handful of pictures
//! whatever the clip's length.

use crate::clip::{ColorInfo, Demuxed, Packet, VideoCodec};
use crate::error::{err, refuse, ClipErrorCode, Result};
use crate::h264;

/// At most this many moments per call.
pub const MAX_TIMESTAMPS: usize = 16;

#[derive(Clone, Debug, PartialEq)]
pub struct Frame {
    /// When the decoded keyframe is shown, in milliseconds.
    pub pts_ms: f64,
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// A decoded 8-bit 4:2:0 picture.
struct Yuv<'a> {
    width: usize,
    height: usize,
    y: &'a [u8],
    u: &'a [u8],
    v: &'a [u8],
    y_stride: usize,
    uv_stride: usize,
}

impl Yuv<'_> {
    /// Whether the planes hold every sample the conversion reads: what a
    /// decoder hands back is checked, not trusted.
    fn complete(&self) -> bool {
        let reach = |stride: usize, rows: usize, row: usize| {
            rows.checked_sub(1)
                .and_then(|rows| stride.checked_mul(rows))
                .and_then(|start| start.checked_add(row))
        };
        let (chroma_width, chroma_height) = (self.width.div_ceil(2), self.height.div_ceil(2));
        self.width > 0
            && self.height > 0
            && self.y_stride >= self.width
            && self.uv_stride >= chroma_width
            && reach(self.y_stride, self.height, self.width).is_some_and(|end| end <= self.y.len())
            && reach(self.uv_stride, chroma_height, chroma_width)
                .is_some_and(|end| end <= self.u.len() && end <= self.v.len())
    }
}

/// Y'CbCr to R'G'B' weights (ITU-T H.273 matrix coefficients): Kr and Kb.
fn weights(matrix: Option<u8>, height: usize) -> (f32, f32) {
    match matrix {
        Some(1) => (0.2126, 0.0722),
        Some(5 | 6) => (0.299, 0.114),
        Some(7) => (0.212, 0.087),
        Some(9 | 10) => (0.2627, 0.0593),
        // Unspecified: what players assume, BT.709 from 720 lines up.
        _ if height >= 720 => (0.2126, 0.0722),
        _ => (0.299, 0.114),
    }
}

fn to_rgba(picture: &Yuv, color: ColorInfo) -> Vec<u8> {
    let (kr, kb) = weights(color.matrix, picture.height);
    let kg = 1.0 - kr - kb;
    let full = color.full_range.unwrap_or(false);
    let (y_scale, c_scale, y_offset) = if full {
        (1.0, 1.0, 0.0)
    } else {
        (255.0 / 219.0, 255.0 / 224.0, 16.0)
    };
    // Fixed point, 16 fractional bits.
    let fixed = |value: f32| (value * 65536.0).round() as i32;
    let ys = fixed(y_scale);
    let r_v = fixed(2.0 * (1.0 - kr) * c_scale);
    let g_u = fixed(2.0 * kb * (1.0 - kb) / kg * c_scale);
    let g_v = fixed(2.0 * kr * (1.0 - kr) / kg * c_scale);
    let b_u = fixed(2.0 * (1.0 - kb) * c_scale);
    let y_offset = y_offset as i32;
    let clamp = |value: i32| ((value + 32768) >> 16).clamp(0, 255) as u8;

    let mut out = vec![0u8; picture.width * picture.height * 4];
    for row in 0..picture.height {
        let y_row = &picture.y[row * picture.y_stride..];
        let u_row = &picture.u[(row / 2) * picture.uv_stride..];
        let v_row = &picture.v[(row / 2) * picture.uv_stride..];
        let target = &mut out[row * picture.width * 4..(row + 1) * picture.width * 4];
        for column in 0..picture.width {
            let luma = (i32::from(y_row[column]) - y_offset) * ys;
            let u = i32::from(u_row[column / 2]) - 128;
            let v = i32::from(v_row[column / 2]) - 128;
            let pixel = &mut target[column * 4..column * 4 + 4];
            pixel[0] = clamp(luma + r_v * v);
            pixel[1] = clamp(luma - g_u * u - g_v * v);
            pixel[2] = clamp(luma + b_u * u);
            pixel[3] = 255;
        }
    }
    out
}

/// One axis of a resampling: for each output position, the first source
/// position it reads and the weights, summing to 1 << 14. A triangle filter
/// whose width grows with the reduction, so a downscale averages every
/// source pixel and an upscale interpolates.
fn axis(source: usize, target: usize) -> Vec<(usize, Vec<i32>)> {
    let scale = source as f64 / target as f64;
    let support = scale.max(1.0);
    (0..target)
        .map(|index| {
            let center = (index as f64 + 0.5) * scale;
            let first = ((center - support).floor().max(0.0)) as usize;
            let last = ((center + support).ceil() as usize).min(source);
            let mut weights: Vec<f64> = (first..last)
                .map(|position| {
                    let distance = ((position as f64 + 0.5) - center).abs() / support;
                    (1.0 - distance).max(0.0)
                })
                .collect();
            let sum: f64 = weights.iter().sum();
            if sum <= 0.0 {
                weights = vec![0.0; last - first];
                let nearest = (center.floor() as usize).clamp(first, last - 1) - first;
                weights[nearest] = 1.0;
            } else {
                weights.iter_mut().for_each(|weight| *weight /= sum);
            }
            let mut fixed: Vec<i32> = weights
                .iter()
                .map(|weight| (weight * 16384.0).round() as i32)
                .collect();
            // Rounding must not brighten or darken: the weights sum exactly.
            let error = 16384 - fixed.iter().sum::<i32>();
            if let Some(largest) = fixed.iter_mut().max() {
                *largest += error;
            }
            (first, fixed)
        })
        .collect()
}

fn resize(rgba: &[u8], width: usize, height: usize, to_width: usize, to_height: usize) -> Vec<u8> {
    if (width, height) == (to_width, to_height) {
        return rgba.to_vec();
    }
    let columns = axis(width, to_width);
    let rows = axis(height, to_height);
    let mut wide = vec![0u8; to_width * height * 4];
    for row in 0..height {
        let source = &rgba[row * width * 4..(row + 1) * width * 4];
        let target = &mut wide[row * to_width * 4..(row + 1) * to_width * 4];
        for (column, (first, weights)) in columns.iter().enumerate() {
            let mut sum = [8192i32; 4];
            for (offset, weight) in weights.iter().enumerate() {
                let pixel = &source[(first + offset) * 4..(first + offset) * 4 + 4];
                for channel in 0..4 {
                    sum[channel] += i32::from(pixel[channel]) * weight;
                }
            }
            for channel in 0..4 {
                target[column * 4 + channel] = (sum[channel] >> 14).clamp(0, 255) as u8;
            }
        }
    }
    let mut out = vec![0u8; to_width * to_height * 4];
    let stride = to_width * 4;
    for (row, (first, weights)) in rows.iter().enumerate() {
        let target = &mut out[row * stride..(row + 1) * stride];
        for byte in 0..stride {
            let mut sum = 8192i32;
            for (offset, weight) in weights.iter().enumerate() {
                sum += i32::from(wide[(first + offset) * stride + byte]) * weight;
            }
            target[byte] = (sum >> 14).clamp(0, 255) as u8;
        }
    }
    out
}

/// Turns the picture clockwise by a quarter turn, a half or three quarters.
fn rotate(rgba: Vec<u8>, width: usize, height: usize, degrees: u32) -> (Vec<u8>, usize, usize) {
    if degrees == 0 {
        return (rgba, width, height);
    }
    let (out_width, out_height) = if degrees == 180 {
        (width, height)
    } else {
        (height, width)
    };
    let mut out = vec![0u8; rgba.len()];
    for y in 0..height {
        for x in 0..width {
            let (to_x, to_y) = match degrees {
                90 => (height - 1 - y, x),
                180 => (width - 1 - x, height - 1 - y),
                _ => (y, width - 1 - x),
            };
            let from = (y * width + x) * 4;
            let to = (to_y * out_width + to_x) * 4;
            out[to..to + 4].copy_from_slice(&rgba[from..from + 4]);
        }
    }
    (out, out_width, out_height)
}

fn decode_vp9(bytes: &[u8], clip: &Demuxed, keyframes: &[usize]) -> Result<Vec<(usize, Vec<u8>)>> {
    let video = &clip.video;
    let mut decoder = uloggd_vpx_sys::Decoder::new()
        .map_err(|_| err(ClipErrorCode::Corrupt, "the VP9 decoder could not start"))?;
    let mut out = Vec::new();
    for &index in keyframes {
        let packet = &video.packets[index];
        let image = decoder
            .decode(
                &bytes[packet.offset..packet.offset + packet.size],
                video.width,
                video.height,
            )
            .map_err(|error| match error {
                uloggd_vpx_sys::DecodeError::Size { width, height } => err(
                    ClipErrorCode::Corrupt,
                    format!(
                        "a VP9 keyframe of {width}x{height}, not the track's {}x{}",
                        video.width, video.height
                    ),
                ),
                _ => err(ClipErrorCode::Corrupt, "a VP9 keyframe does not decode"),
            })?;
        let Some(image) = image else {
            refuse!(Corrupt, "a VP9 keyframe shows no picture");
        };
        use uloggd_vpx_sys::ColorSpace;
        let matrix = match image.color_space {
            ColorSpace::Bt601 | ColorSpace::Smpte170 => Some(6),
            ColorSpace::Bt709 => Some(1),
            ColorSpace::Smpte240 => Some(7),
            ColorSpace::Bt2020 => Some(9),
            ColorSpace::Srgb | ColorSpace::Unknown => video.color.matrix,
        };
        let color = ColorInfo {
            matrix,
            full_range: Some(image.full_range),
        };
        let picture = Yuv {
            width: image.width as usize,
            height: image.height as usize,
            y: image.y,
            u: image.u,
            v: image.v,
            y_stride: image.y_stride,
            uv_stride: image.uv_stride,
        };
        if !picture.complete() {
            refuse!(Corrupt, "a VP9 picture smaller than its size");
        }
        out.push((index, to_rgba(&picture, color)));
    }
    Ok(out)
}

fn decode_h264(bytes: &[u8], clip: &Demuxed, keyframes: &[usize]) -> Result<Vec<(usize, Vec<u8>)>> {
    use openh264::formats::YUVSource;
    let video = &clip.video;
    let config = video
        .h264
        .as_ref()
        .ok_or_else(|| err(ClipErrorCode::Corrupt, "H.264 without its parameter sets"))?;
    let mut out = Vec::new();
    for &index in keyframes {
        let packet: &Packet = &video.packets[index];
        let units = h264::nal_units(
            &bytes[packet.offset..packet.offset + packet.size],
            config.length_size,
        )?;
        let stream = h264::annex_b(
            config
                .sps
                .iter()
                .chain(&config.pps)
                .map(Vec::as_slice)
                .chain(units),
        );
        // A decoder per keyframe: an IDR picture needs nothing before it,
        // and nothing left over from another can reach it.
        let mut decoder = openh264::decoder::Decoder::new()
            .map_err(|_| err(ClipErrorCode::Corrupt, "the H.264 decoder could not start"))?;
        let decoded = decoder
            .decode(&stream)
            .map_err(|_| err(ClipErrorCode::Corrupt, "an H.264 keyframe does not decode"))?;
        let Some(picture) = decoded else {
            refuse!(Corrupt, "an H.264 keyframe shows no picture");
        };
        let (width, height) = picture.dimensions();
        if (width as u32, height as u32) != (video.width, video.height) {
            refuse!(Corrupt, "an H.264 keyframe of another size than the track");
        }
        let (y_stride, uv_stride, v_stride) = picture.strides();
        if uv_stride != v_stride {
            refuse!(Corrupt, "an H.264 picture with unequal chroma planes");
        }
        let picture = Yuv {
            width,
            height,
            y: picture.y(),
            u: picture.u(),
            v: picture.v(),
            y_stride,
            uv_stride,
        };
        if !picture.complete() {
            refuse!(Corrupt, "an H.264 picture smaller than its size");
        }
        out.push((index, to_rgba(&picture, video.color)));
    }
    Ok(out)
}

/// The keyframe shown at or before each moment (the first one for a moment
/// before it), decoded once however many moments fall on it, scaled so its
/// longer side is at most `max_side`. One frame per moment, in the order
/// asked.
pub(crate) fn frames(
    bytes: &[u8],
    clip: &Demuxed,
    timestamps_ms: &[f64],
    max_side: u32,
) -> Result<Vec<Frame>> {
    let video = &clip.video;
    let mut keyframes: Vec<(i64, usize)> = video
        .packets
        .iter()
        .enumerate()
        .filter(|(_, packet)| packet.keyframe)
        .map(|(index, packet)| (packet.pts_ns, index))
        .collect();
    keyframes.sort_unstable();
    let chosen: Vec<usize> = timestamps_ms
        .iter()
        .map(|&ms| {
            let at = (ms.max(0.0) * 1e6).min(i64::MAX as f64) as i64;
            let position = keyframes.partition_point(|&(pts, _)| pts <= at);
            keyframes[position.saturating_sub(1)].1
        })
        .collect();
    let mut unique = chosen.clone();
    unique.sort_unstable();
    unique.dedup();

    let decoded = match video.codec {
        VideoCodec::Vp9 => decode_vp9(bytes, clip, &unique)?,
        VideoCodec::H264 => decode_h264(bytes, clip, &unique)?,
    };

    // The display shape before rotation, fitted inside max_side × max_side
    // after it (a square bound fits either way).
    let (shape_width, shape_height) = (video.display_width as f64, video.display_height as f64);
    let scale = (f64::from(max_side) / shape_width.max(shape_height)).min(1.0);
    let target_width = ((shape_width * scale).round() as usize).max(1);
    let target_height = ((shape_height * scale).round() as usize).max(1);
    let mut finished: Vec<(usize, Frame)> = Vec::with_capacity(decoded.len());
    for (index, rgba) in decoded {
        let resized = resize(
            &rgba,
            video.width as usize,
            video.height as usize,
            target_width,
            target_height,
        );
        let (rgba, width, height) = rotate(resized, target_width, target_height, video.rotation);
        finished.push((
            index,
            Frame {
                pts_ms: video.packets[index].pts_ns as f64 / 1e6,
                width: width as u32,
                height: height as u32,
                rgba,
            },
        ));
    }
    Ok(chosen
        .iter()
        .map(|index| {
            finished
                .iter()
                .find(|(decoded, _)| decoded == index)
                .map(|(_, frame)| frame.clone())
                .expect("every chosen keyframe was decoded")
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resampling_keeps_a_flat_colour_flat() {
        let rgba: Vec<u8> = (0..37 * 23).flat_map(|_| [200u8, 100, 50, 255]).collect();
        for (width, height) in [(10, 6), (37, 23), (80, 50), (1, 1)] {
            let out = resize(&rgba, 37, 23, width, height);
            assert_eq!(out.len(), width * height * 4);
            assert!(
                out.chunks(4).all(|pixel| pixel == [200, 100, 50, 255]),
                "{width}x{height}"
            );
        }
    }

    #[test]
    fn rotation_moves_the_corners_clockwise() {
        // 2x1: red then green. A quarter turn clockwise puts red on top.
        let rgba = vec![255, 0, 0, 255, 0, 255, 0, 255];
        let (out, width, height) = rotate(rgba.clone(), 2, 1, 90);
        assert_eq!((width, height), (1, 2));
        assert_eq!(&out[..4], &[255, 0, 0, 255]);
        let (out, ..) = rotate(rgba.clone(), 2, 1, 270);
        assert_eq!(&out[..4], &[0, 255, 0, 255]);
        let (out, ..) = rotate(rgba, 2, 1, 180);
        assert_eq!(&out[..4], &[0, 255, 0, 255]);
    }

    #[test]
    fn limited_range_white_and_black() {
        let y = [235u8, 16];
        let chroma = [128u8];
        let picture = Yuv {
            width: 2,
            height: 1,
            y: &y,
            u: &chroma,
            v: &chroma,
            y_stride: 2,
            uv_stride: 1,
        };
        assert!(picture.complete());
        let out = to_rgba(&picture, ColorInfo::default());
        assert_eq!(out, vec![255, 255, 255, 255, 0, 0, 0, 255]);
    }

    #[test]
    fn a_picture_short_of_its_planes_is_not_converted() {
        let (y, chroma) = ([16u8; 8], [128u8; 2]);
        let picture = |width, height, y_stride, uv_stride| Yuv {
            width,
            height,
            y: &y,
            u: &chroma,
            v: &chroma,
            y_stride,
            uv_stride,
        };
        assert!(picture(4, 2, 4, 2).complete());
        assert!(!picture(4, 3, 4, 2).complete(), "a row too many");
        assert!(!picture(4, 2, 3, 2).complete(), "a stride under the width");
        assert!(!picture(0, 2, 4, 2).complete(), "no width");
        assert!(!picture(4, 0, 4, 2).complete(), "no height");
        assert!(
            !picture(4, 2, usize::MAX, 2).complete(),
            "a stride past memory"
        );
    }
}

//! What the H.264 rules need from the bitstream: the sequence parameter set
//! (profile, chroma format, bit depth, frame or field coding, the cropped
//! size, the sample aspect ratio and the colour description) and the NAL
//! units of a sample.

use crate::error::{refuse, Result};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sps {
    pub profile_idc: u8,
    pub chroma_format_idc: u32,
    pub bit_depth_luma: u32,
    pub bit_depth_chroma: u32,
    pub frame_mbs_only: bool,
    /// The picture shown, after cropping.
    pub width: u32,
    pub height: u32,
    /// The picture the decoder builds: whole macroblocks.
    pub coded_width: u32,
    pub coded_height: u32,
    /// The sample aspect ratio, (1, 1) when unspecified.
    pub sar: (u32, u32),
    pub full_range: Option<bool>,
    pub matrix: Option<u8>,
}

/// The emulation prevention bytes removed (00 00 03 is 00 00 in the RBSP).
fn rbsp(nal: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(nal.len());
    let mut zeros = 0;
    for &byte in nal {
        if zeros >= 2 && byte == 3 {
            zeros = 0;
            continue;
        }
        zeros = if byte == 0 { zeros + 1 } else { 0 };
        out.push(byte);
    }
    out
}

struct Bits<'a> {
    data: &'a [u8],
    bit: usize,
}

impl Bits<'_> {
    fn bit(&mut self) -> Result<u32> {
        let byte = self.bit / 8;
        if byte >= self.data.len() {
            refuse!(Corrupt, "the sequence parameter set ends early");
        }
        let value = (self.data[byte] >> (7 - self.bit % 8)) & 1;
        self.bit += 1;
        Ok(u32::from(value))
    }

    fn bits(&mut self, count: u32) -> Result<u32> {
        let mut value = 0;
        for _ in 0..count {
            value = (value << 1) | self.bit()?;
        }
        Ok(value)
    }

    fn ue(&mut self) -> Result<u32> {
        let mut zeros = 0;
        while self.bit()? == 0 {
            zeros += 1;
            if zeros > 31 {
                refuse!(
                    Corrupt,
                    "an Exp-Golomb code too long in the sequence parameter set"
                );
            }
        }
        let rest = self.bits(zeros)?;
        Ok(((1u64 << zeros) - 1 + u64::from(rest)).min(u64::from(u32::MAX)) as u32)
    }

    fn se(&mut self) -> Result<i32> {
        let code = i64::from(self.ue()?);
        Ok(if code % 2 == 1 {
            ((code + 1) / 2) as i32
        } else {
            (-code / 2) as i32
        })
    }
}

fn skip_scaling_list(bits: &mut Bits, size: usize) -> Result<()> {
    let (mut last, mut next) = (8i32, 8i32);
    for _ in 0..size {
        if next != 0 {
            let delta = bits.se()?;
            next = (last + delta + 256).rem_euclid(256);
        }
        if next != 0 {
            last = next;
        }
    }
    Ok(())
}

const SAR: [(u32, u32); 17] = [
    (0, 0),
    (1, 1),
    (12, 11),
    (10, 11),
    (16, 11),
    (40, 33),
    (24, 11),
    (20, 11),
    (32, 11),
    (80, 33),
    (18, 11),
    (15, 11),
    (64, 33),
    (160, 99),
    (4, 3),
    (3, 2),
    (2, 1),
];

/// Parses an SPS NAL unit (with its one-byte header).
pub fn parse_sps(nal: &[u8]) -> Result<Sps> {
    if nal.len() < 4 || nal[0] & 0x1f != 7 || nal[0] & 0x80 != 0 {
        refuse!(Corrupt, "not a sequence parameter set");
    }
    let data = rbsp(&nal[1..]);
    let mut bits = Bits {
        data: &data,
        bit: 0,
    };
    let profile_idc = bits.bits(8)? as u8;
    bits.bits(16)?; // constraint flags, level_idc
    bits.ue()?; // seq_parameter_set_id
    let (mut chroma_format_idc, mut bit_depth_luma, mut bit_depth_chroma) = (1, 8, 8);
    if matches!(
        profile_idc,
        100 | 110 | 122 | 244 | 44 | 83 | 86 | 118 | 128 | 138 | 139 | 134 | 135
    ) {
        chroma_format_idc = bits.ue()?;
        if chroma_format_idc > 3 {
            refuse!(Corrupt, "chroma_format_idc {chroma_format_idc}");
        }
        if chroma_format_idc == 3 {
            bits.bit()?; // separate_colour_plane_flag
        }
        bit_depth_luma = bits.ue()?.saturating_add(8);
        bit_depth_chroma = bits.ue()?.saturating_add(8);
        bits.bit()?; // qpprime_y_zero_transform_bypass_flag
        if bits.bit()? == 1 {
            for list in 0..if chroma_format_idc == 3 { 12 } else { 8 } {
                if bits.bit()? == 1 {
                    skip_scaling_list(&mut bits, if list < 6 { 16 } else { 64 })?;
                }
            }
        }
    }
    bits.ue()?; // log2_max_frame_num_minus4
    match bits.ue()? {
        0 => {
            bits.ue()?;
        }
        1 => {
            bits.bit()?;
            bits.se()?;
            bits.se()?;
            let cycle = bits.ue()?;
            if cycle > 255 {
                refuse!(Corrupt, "num_ref_frames_in_pic_order_cnt_cycle {cycle}");
            }
            for _ in 0..cycle {
                bits.se()?;
            }
        }
        2 => {}
        other => refuse!(Corrupt, "pic_order_cnt_type {other}"),
    }
    bits.ue()?; // max_num_ref_frames
    bits.bit()?; // gaps_in_frame_num_value_allowed_flag
    let width_mbs = u64::from(bits.ue()?) + 1;
    let height_units = u64::from(bits.ue()?) + 1;
    let frame_mbs_only = bits.bit()? == 1;
    if !frame_mbs_only {
        bits.bit()?; // mb_adaptive_frame_field_flag
    }
    bits.bit()?; // direct_8x8_inference_flag
    let (mut crop_left, mut crop_right, mut crop_top, mut crop_bottom) = (0u64, 0u64, 0u64, 0u64);
    if bits.bit()? == 1 {
        crop_left = u64::from(bits.ue()?);
        crop_right = u64::from(bits.ue()?);
        crop_top = u64::from(bits.ue()?);
        crop_bottom = u64::from(bits.ue()?);
    }
    let field = if frame_mbs_only { 1 } else { 2 };
    let (unit_x, unit_y) = match chroma_format_idc {
        0 => (1, field),
        1 => (2, 2 * field),
        2 => (2, field),
        _ => (1, field),
    };
    let coded_width = width_mbs * 16;
    let coded_height = height_units * 16 * field;
    let crop_x = unit_x * (crop_left + crop_right);
    let crop_y = unit_y * (crop_top + crop_bottom);
    if crop_x >= coded_width
        || crop_y >= coded_height
        || coded_width > 16_384
        || coded_height > 16_384
    {
        refuse!(
            Corrupt,
            "the sequence parameter set describes an impossible picture"
        );
    }

    let (mut sar, mut full_range, mut matrix) = ((1, 1), None, None);
    // The VUI is optional, and an encoder may stop writing it after the
    // part read here; what is missing is unspecified.
    if bits.bit().unwrap_or(0) == 1 {
        let vui = (|| -> Result<()> {
            if bits.bit()? == 1 {
                let idc = bits.bits(8)? as usize;
                if idc == 255 {
                    let (x, y) = (bits.bits(16)?, bits.bits(16)?);
                    if x > 0 && y > 0 {
                        sar = (x, y);
                    }
                } else if (1..SAR.len()).contains(&idc) {
                    sar = SAR[idc];
                }
            }
            if bits.bit()? == 1 {
                bits.bit()?; // overscan_appropriate_flag
            }
            if bits.bit()? == 1 {
                bits.bits(3)?; // video_format
                full_range = Some(bits.bit()? == 1);
                if bits.bit()? == 1 {
                    bits.bits(16)?; // colour_primaries, transfer_characteristics
                    matrix = Some(bits.bits(8)? as u8);
                }
            }
            Ok(())
        })();
        let _ = vui;
    }

    Ok(Sps {
        profile_idc,
        chroma_format_idc,
        bit_depth_luma,
        bit_depth_chroma,
        frame_mbs_only,
        width: (coded_width - crop_x) as u32,
        height: (coded_height - crop_y) as u32,
        coded_width: coded_width as u32,
        coded_height: coded_height as u32,
        sar,
        full_range,
        matrix,
    })
}

/// The NAL units of a length-prefixed sample; the prefixes must account for
/// every byte.
pub fn nal_units(sample: &[u8], length_size: usize) -> Result<Vec<&[u8]>> {
    let mut units = Vec::new();
    let mut pos = 0;
    while pos < sample.len() {
        if pos + length_size > sample.len() {
            refuse!(Corrupt, "a NAL unit length runs past its sample");
        }
        let length = sample[pos..pos + length_size]
            .iter()
            .fold(0usize, |value, byte| (value << 8) | usize::from(*byte));
        pos += length_size;
        if length == 0 || length > sample.len() - pos {
            refuse!(Corrupt, "a NAL unit runs past its sample");
        }
        units.push(&sample[pos..pos + length]);
        pos += length;
    }
    if units.is_empty() {
        refuse!(Corrupt, "an empty sample");
    }
    Ok(units)
}

pub fn nal_type(nal: &[u8]) -> u8 {
    nal[0] & 0x1f
}

/// Start codes in front of each unit, the form openh264 reads.
pub fn annex_b<'a>(units: impl IntoIterator<Item = &'a [u8]>) -> Vec<u8> {
    let mut out = Vec::new();
    for unit in units {
        out.extend_from_slice(&[0, 0, 0, 1]);
        out.extend_from_slice(unit);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_high_profile_sps_with_cropping() {
        // x264, High, 96x54 (coded 96x64, cropped by 10 rows): the SPS of
        // fixtures/h264-aac.mp4.
        let sps = [
            0x67, 0x64, 0x00, 0x0a, 0xac, 0xd9, 0x46, 0x27, 0xe6, 0xc0, 0x44, 0x00, 0x00, 0x03,
            0x00, 0x04, 0x00, 0x00, 0x03, 0x00, 0x50, 0x3c, 0x48, 0x96, 0x58,
        ];
        let parsed = parse_sps(&sps).unwrap();
        assert_eq!(parsed.profile_idc, 100);
        assert_eq!(parsed.chroma_format_idc, 1);
        assert_eq!(parsed.bit_depth_luma, 8);
        assert!(parsed.frame_mbs_only);
        assert_eq!((parsed.width, parsed.height), (96, 54));
        assert_eq!((parsed.coded_width, parsed.coded_height), (96, 64));
    }

    #[test]
    fn nal_lengths_must_cover_the_sample() {
        assert_eq!(nal_units(&[0, 0, 0, 2, 0x65, 0x88], 4).unwrap().len(), 1);
        assert!(nal_units(&[0, 0, 0, 3, 0x65, 0x88], 4).is_err());
        assert!(nal_units(&[0, 0, 0, 1, 0x65, 0x88], 4).is_err());
    }
}

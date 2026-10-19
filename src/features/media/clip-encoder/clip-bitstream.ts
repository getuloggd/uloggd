import type { ClipRuleCode } from "./clip-rules";

/**
 * What the server's probe reads from the coded video itself, read the same
 * way in the browser so a clip it would refuse never leaves the page: the VP9
 * profile of each keyframe, and the H.264 parameter sets and IDR pictures.
 * Pure functions over bytes, so the unit tests feed them real headers.
 */

/** Reads bits from the start of a buffer, most significant first. */
class Bits {
  private position = 0;

  constructor(private readonly data: Uint8Array) {}

  bit() {
    const byte = this.position >> 3;
    if (byte >= this.data.length) throw new RangeError("past the end");
    const value = (this.data[byte] >> (7 - (this.position & 7))) & 1;
    this.position += 1;
    return value;
  }

  bits(count: number) {
    let value = 0;
    for (let index = 0; index < count; index++) value = value * 2 + this.bit();
    return value;
  }

  /** An unsigned Exp-Golomb code. */
  ue() {
    let zeros = 0;
    while (this.bit() === 0) {
      zeros += 1;
      if (zeros > 31) throw new RangeError("Exp-Golomb code too long");
    }
    return 2 ** zeros - 1 + this.bits(zeros);
  }

  /** A signed Exp-Golomb code. */
  se() {
    const code = this.ue();
    return code % 2 === 1 ? (code + 1) / 2 : -code / 2;
  }
}

export type Vp9FrameHeader = {
  profile: number;
  /** Whether the frame header says this is a keyframe. */
  key: boolean;
  /** 8 for profiles 0 and 1; 10 or 12 for a profile 2 or 3 keyframe. */
  bitDepth: number | null;
};

/** The start of a VP9 frame's uncompressed header, or null when it is not one. */
export function vp9FrameHeader(data: Uint8Array): Vp9FrameHeader | null {
  try {
    const bits = new Bits(data);
    if (bits.bits(2) !== 2) return null;
    const low = bits.bit();
    const profile = (bits.bit() << 1) | low;
    if (profile === 3 && bits.bit() !== 0) return null;
    const lowDepth = profile < 2 ? 8 : null;
    if (bits.bit() === 1) return { profile, key: false, bitDepth: lowDepth };
    const key = bits.bit() === 0;
    bits.bits(2); // show_frame, error_resilient_mode
    if (!key) return { profile, key, bitDepth: lowDepth };
    if (bits.bits(24) !== 0x498342) return null;
    return {
      profile,
      key,
      bitDepth: lowDepth ?? (bits.bit() === 1 ? 12 : 10),
    };
  } catch {
    return null;
  }
}

/**
 * A packet the container marks as a keyframe, against the server's VP9 rules:
 * a real keyframe, profile 0 (always 8 bits).
 */
export function vp9KeyPacketBroken(data: Uint8Array): ClipRuleCode | null {
  const header = vp9FrameHeader(data);
  if (!header || !header.key) return "clip_corrupt";
  if (header.profile !== 0 || header.bitDepth !== 8) return "clip_codec";
  return null;
}

/** An `avcC` record: the H.264 configuration an MP4 carries. */
export type AvcConfig = {
  /** The size of the length in front of each NAL unit of a sample. */
  lengthSize: number;
  /** Sequence parameter sets, NAL header included. */
  sps: Uint8Array[];
  pictureParameterSets: number;
};

export function avcConfig(record: Uint8Array): AvcConfig | null {
  if (record.length < 7 || record[0] !== 1) return null;
  const lengthSize = (record[4] & 3) + 1;
  let position = 5;
  const sets = (count: number) => {
    const found: Uint8Array[] = [];
    for (let index = 0; index < count; index++) {
      if (position + 2 > record.length) return null;
      const size = (record[position] << 8) | record[position + 1];
      position += 2;
      if (position + size > record.length) return null;
      found.push(record.subarray(position, position + size));
      position += size;
    }
    return found;
  };
  const sps = sets(record[position++] & 0x1f);
  if (!sps || position >= record.length) return null;
  const pps = sets(record[position++]);
  if (!pps) return null;
  return { lengthSize, sps, pictureParameterSets: pps.length };
}

export type SpsInfo = {
  profileIdc: number;
  chromaFormatIdc: number;
  bitDepthLuma: number;
  bitDepthChroma: number;
  /** False for interlaced (field or MBAFF) coding. */
  frameMbsOnly: boolean;
};

/** The emulation prevention bytes removed: 00 00 03 is 00 00 in the payload. */
function rbsp(nal: Uint8Array) {
  const out: number[] = [];
  let zeros = 0;
  for (const byte of nal) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    out.push(byte);
  }
  return Uint8Array.from(out);
}

const HIGH_PROFILES = new Set([
  100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135,
]);

function skipScalingList(bits: Bits, size: number) {
  let last = 8;
  let next = 8;
  for (let index = 0; index < size; index++) {
    if (next !== 0) next = (((last + bits.se() + 256) % 256) + 256) % 256;
    if (next !== 0) last = next;
  }
}

/** A sequence parameter set (with its NAL header), read up to frame_mbs_only_flag. */
export function spsInfo(nal: Uint8Array): SpsInfo | null {
  if (nal.length < 4 || (nal[0] & 0x1f) !== 7 || (nal[0] & 0x80) !== 0)
    return null;
  try {
    const bits = new Bits(rbsp(nal.subarray(1)));
    const profileIdc = bits.bits(8);
    bits.bits(16); // constraint flags, level_idc
    bits.ue(); // seq_parameter_set_id
    let chromaFormatIdc = 1;
    let bitDepthLuma = 8;
    let bitDepthChroma = 8;
    if (HIGH_PROFILES.has(profileIdc)) {
      chromaFormatIdc = bits.ue();
      if (chromaFormatIdc > 3) return null;
      if (chromaFormatIdc === 3) bits.bit(); // separate_colour_plane_flag
      bitDepthLuma = bits.ue() + 8;
      bitDepthChroma = bits.ue() + 8;
      bits.bit(); // qpprime_y_zero_transform_bypass_flag
      if (bits.bit() === 1) {
        const lists = chromaFormatIdc === 3 ? 12 : 8;
        for (let list = 0; list < lists; list++)
          if (bits.bit() === 1) skipScalingList(bits, list < 6 ? 16 : 64);
      }
    }
    bits.ue(); // log2_max_frame_num_minus4
    const pocType = bits.ue();
    if (pocType === 0) bits.ue();
    else if (pocType === 1) {
      bits.bit();
      bits.se();
      bits.se();
      const cycle = bits.ue();
      if (cycle > 255) return null;
      for (let index = 0; index < cycle; index++) bits.se();
    } else if (pocType !== 2) return null;
    bits.ue(); // max_num_ref_frames
    bits.bit(); // gaps_in_frame_num_value_allowed_flag
    bits.ue(); // pic_width_in_mbs_minus1
    bits.ue(); // pic_height_in_map_units_minus1
    const frameMbsOnly = bits.bit() === 1;
    return {
      profileIdc,
      chromaFormatIdc,
      bitDepthLuma,
      bitDepthChroma,
      frameMbsOnly,
    };
  } catch {
    return null;
  }
}

/**
 * An H.264 configuration against the server's rules: Baseline, Main or High,
 * 8-bit 4:2:0, progressive, exactly one sequence parameter set and at least
 * one picture parameter set, NAL lengths of 1, 2 or 4 bytes.
 */
export function avcConfigBroken(config: AvcConfig | null): ClipRuleCode | null {
  if (!config || config.lengthSize === 3) return "clip_corrupt";
  if (config.sps.length !== 1 || config.pictureParameterSets < 1)
    return "clip_codec";
  const sps = spsInfo(config.sps[0]);
  if (!sps) return "clip_corrupt";
  if (
    ![66, 77, 100].includes(sps.profileIdc) ||
    sps.chromaFormatIdc !== 1 ||
    sps.bitDepthLuma !== 8 ||
    sps.bitDepthChroma !== 8 ||
    !sps.frameMbsOnly
  )
    return "clip_codec";
  return null;
}

/** The NAL units of a length-prefixed sample, or null when a length runs past it. */
export function nalUnits(sample: Uint8Array, lengthSize: number) {
  const units: Uint8Array[] = [];
  let position = 0;
  while (position < sample.length) {
    if (position + lengthSize > sample.length) return null;
    let size = 0;
    for (let index = 0; index < lengthSize; index++)
      size = size * 256 + sample[position + index];
    position += lengthSize;
    if (size === 0 || position + size > sample.length) return null;
    units.push(sample.subarray(position, position + size));
    position += size;
  }
  return units.length ? units : null;
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/**
 * A packet the container marks as a keyframe, against the server's H.264
 * rules: it holds an IDR picture, and any parameter set it repeats is the
 * configuration's own.
 */
export function avcKeyPacketBroken(
  data: Uint8Array,
  config: AvcConfig,
): ClipRuleCode | null {
  const units = nalUnits(data, config.lengthSize);
  if (!units) return "clip_corrupt";
  if (
    units.some(
      (unit) => (unit[0] & 0x1f) === 7 && !sameBytes(unit, config.sps[0]),
    )
  )
    return "clip_codec";
  if (!units.some((unit) => (unit[0] & 0x1f) === 5)) return "clip_keyframes";
  return null;
}

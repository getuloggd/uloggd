import assert from "node:assert/strict";
import test from "node:test";
import {
  avcConfig,
  avcConfigBroken,
  avcKeyPacketBroken,
  nalUnits,
  spsInfo,
  vp9FrameHeader,
  vp9KeyPacketBroken,
} from "@/features/media/clip-encoder/clip-bitstream";

/**
 * The coded-stream rules the server's probe applies, read in the browser
 * before an upload: VP9 profile 0 keyframes, and H.264 Baseline, Main or High
 * in 8-bit 4:2:0, progressive, with one parameter set and IDR keyframes. The
 * H.264 records are the `avcC` boxes libx264 writes for each profile.
 */

const hex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));

const AVCC = {
  baseline: hex(
    "0142c00affe100156742c00ada11ec0440000003004000000f03c489a801000468ce0fc8",
  ),
  main: hex(
    "014d400affe10017674d400aeca23d8088000003000800000301e078912cb001000568ebe3cb20",
  ),
  high: hex(
    "0164000affe100186764000aacd9447b0110000003001000000303c0f122596001000668ebe3cb22c0fdf8f800",
  ),
  high10: hex(
    "016e000affe10017676e000aa6cb423d8088000003000800000301e078913501000468ce0fc8fdfafa00",
  ),
  high444: hex(
    "01f4000affe1001767f4000a9196847b0110000003001000000303c0f1226a01000568ce0f1920fff8f800",
  ),
  interlaced: hex(
    "014d4015ffe10016674d4015f4227e5c0440000003004000000f07c50aa801000468de0fc8",
  ),
};

test("the profiles libx264 writes read as the server reads them", () => {
  const read = (record: Uint8Array) => {
    const config = avcConfig(record);
    assert.ok(config);
    return { ...spsInfo(config.sps[0]), sets: config.sps.length };
  };
  assert.deepEqual(read(AVCC.baseline), {
    profileIdc: 66,
    chromaFormatIdc: 1,
    bitDepthLuma: 8,
    bitDepthChroma: 8,
    frameMbsOnly: true,
    sets: 1,
  });
  assert.equal(read(AVCC.main).profileIdc, 77);
  assert.deepEqual(read(AVCC.high), {
    profileIdc: 100,
    chromaFormatIdc: 1,
    bitDepthLuma: 8,
    bitDepthChroma: 8,
    frameMbsOnly: true,
    sets: 1,
  });
  assert.deepEqual(
    [read(AVCC.high10).profileIdc, read(AVCC.high10).bitDepthLuma],
    [110, 10],
  );
  assert.deepEqual(
    [read(AVCC.high444).profileIdc, read(AVCC.high444).chromaFormatIdc],
    [244, 3],
  );
  assert.deepEqual(
    [read(AVCC.interlaced).profileIdc, read(AVCC.interlaced).frameMbsOnly],
    [77, false],
  );
});

test("only 8-bit 4:2:0 progressive Baseline, Main or High with one parameter set passes", () => {
  for (const name of ["baseline", "main", "high"] as const)
    assert.equal(avcConfigBroken(avcConfig(AVCC[name])), null, name);
  for (const name of ["high10", "high444", "interlaced"] as const)
    assert.equal(avcConfigBroken(avcConfig(AVCC[name])), "clip_codec", name);

  // Two sequence parameter sets, or none, are refused like the server does.
  const high = avcConfig(AVCC.high);
  assert.ok(high);
  assert.equal(
    avcConfigBroken({ ...high, sps: [high.sps[0], high.sps[0]] }),
    "clip_codec",
  );
  assert.equal(avcConfigBroken({ ...high, sps: [] }), "clip_codec");
  assert.equal(
    avcConfigBroken({ ...high, pictureParameterSets: 0 }),
    "clip_codec",
  );
  assert.equal(avcConfigBroken({ ...high, lengthSize: 3 }), "clip_corrupt");
  assert.equal(avcConfigBroken(null), "clip_corrupt");
  assert.equal(avcConfig(AVCC.high.subarray(0, 10)), null);
  assert.equal(
    avcConfigBroken(avcConfig(hex("02640000ffe100"))),
    "clip_corrupt",
  );
});

/** Writes bits and Exp-Golomb codes, for parameter sets libx264 never writes. */
function bitWriter() {
  const bits: number[] = [];
  const writer = {
    bits(value: number, count: number) {
      for (let index = count - 1; index >= 0; index--)
        bits.push((value >> index) & 1);
      return writer;
    },
    ue(value: number) {
      const code = value + 1;
      const length = Math.floor(Math.log2(code));
      return writer.bits(0, length).bits(code, length + 1);
    },
    se(value: number) {
      return writer.ue(value > 0 ? 2 * value - 1 : -2 * value);
    },
    nal() {
      const out = [0x67];
      for (let index = 0; index < bits.length; index += 8) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++)
          byte = (byte << 1) | (bits[index + bit] ?? 0);
        out.push(byte);
      }
      return Uint8Array.from(out);
    },
  };
  return writer;
}

function highSps(frameMbsOnly: boolean) {
  const sps = bitWriter()
    .bits(100, 8)
    .bits(0, 8)
    .bits(30, 8)
    .ue(0) // seq_parameter_set_id
    .ue(1) // chroma_format_idc: 4:2:0
    .ue(0)
    .ue(0) // 8 bits
    .bits(0, 1)
    .bits(1, 1); // seq_scaling_matrix_present_flag
  // The first 4x4 list carries values; the 8x8 ones end early with a zero.
  sps.bits(1, 1);
  for (let index = 0; index < 16; index++) sps.se(index % 2 ? -3 : 5);
  for (let list = 1; list < 6; list++) sps.bits(0, 1);
  sps.bits(1, 1).se(-8);
  sps.bits(0, 1);
  return sps
    .ue(0) // log2_max_frame_num_minus4
    .ue(1) // pic_order_cnt_type 1
    .bits(0, 1)
    .se(-2)
    .se(3)
    .ue(2)
    .se(1)
    .se(-1)
    .ue(4) // max_num_ref_frames
    .bits(0, 1)
    .ue(119) // 1920 wide
    .ue(67) // 1088 high
    .bits(frameMbsOnly ? 1 : 0, 1)
    .bits(0, 7)
    .nal();
}

test("scaling lists and the second picture order type are read past, to the frame coding flag", () => {
  assert.deepEqual(spsInfo(highSps(true)), {
    profileIdc: 100,
    chromaFormatIdc: 1,
    bitDepthLuma: 8,
    bitDepthChroma: 8,
    frameMbsOnly: true,
  });
  assert.equal(spsInfo(highSps(false))?.frameMbsOnly, false);
  // Cut short, or not a parameter set at all.
  assert.equal(spsInfo(highSps(true).subarray(0, 6)), null);
  assert.equal(spsInfo(hex("6864000a")), null);
});

const length = (unit: number[]) => [0, 0, 0, unit.length, ...unit];

test("an H.264 keyframe holds an IDR picture and repeats only its own parameter set", () => {
  const config = avcConfig(AVCC.high);
  assert.ok(config);
  const sps = [...config.sps[0]];
  const idr = [0x65, 0x88, 0x84];
  const sei = [0x06, 0x05, 0x01];
  const slice = [0x41, 0x9a, 0x02];
  assert.equal(
    avcKeyPacketBroken(
      Uint8Array.from([...length(sei), ...length(idr)]),
      config,
    ),
    null,
  );
  assert.equal(
    avcKeyPacketBroken(
      Uint8Array.from([...length(sps), ...length(idr)]),
      config,
    ),
    null,
  );
  // A sync sample that is a plain slice is not a keyframe to the server.
  assert.equal(
    avcKeyPacketBroken(Uint8Array.from(length(slice)), config),
    "clip_keyframes",
  );
  const other = [...sps];
  other[other.length - 1] ^= 1;
  assert.equal(
    avcKeyPacketBroken(
      Uint8Array.from([...length(other), ...length(idr)]),
      config,
    ),
    "clip_codec",
  );
  // A length that runs past the sample.
  assert.equal(
    avcKeyPacketBroken(Uint8Array.from([0, 0, 0, 9, ...idr]), config),
    "clip_corrupt",
  );
  assert.deepEqual(
    nalUnits(Uint8Array.from([0, 2, 0x65, 1, 0, 1, 0x06]), 2)?.map((unit) => [
      ...unit,
    ]),
    [[0x65, 1], [0x06]],
  );
});

test("VP9 keyframes are profile 0 at 8 bits", () => {
  // frame_marker 2, profile bits, show_existing_frame, frame_type, show_frame,
  // error_resilient_mode, then the keyframe sync code 49 83 42.
  const profile0 = hex("8249834200");
  const profile1 = hex("a249834200");
  const profile2 = hex("9249834200");
  const inter = hex("8600");
  assert.deepEqual(vp9FrameHeader(profile0), {
    profile: 0,
    key: true,
    bitDepth: 8,
  });
  assert.deepEqual(vp9FrameHeader(profile2), {
    profile: 2,
    key: true,
    bitDepth: 10,
  });
  assert.deepEqual(vp9FrameHeader(hex("9249834280")), {
    profile: 2,
    key: true,
    bitDepth: 12,
  });
  assert.equal(vp9FrameHeader(inter)?.key, false);
  assert.equal(vp9FrameHeader(hex("0249834200")), null);
  assert.equal(vp9FrameHeader(hex("8249830000")), null);

  assert.equal(vp9KeyPacketBroken(profile0), null);
  assert.equal(vp9KeyPacketBroken(profile1), "clip_codec");
  assert.equal(vp9KeyPacketBroken(profile2), "clip_codec");
  // A packet the container calls a keyframe that is not one.
  assert.equal(vp9KeyPacketBroken(inter), "clip_corrupt");
  assert.equal(vp9KeyPacketBroken(hex("00")), "clip_corrupt");
});

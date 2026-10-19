import assert from "node:assert/strict";
import test from "node:test";
import { readMp4Layout } from "@/features/media/clip-encoder/clip-mp4";

/**
 * The MP4 layout the server's probe takes, read in the browser: an ISO brand,
 * no fragments, nothing unexpected at the top level, and per track no edit
 * list, one plain edit, or one empty edit before it (the server allows that
 * one up to 250 ms; the encoder's own clips never have it). The files are
 * built box by box here.
 */

function box(name: string, ...parts: Uint8Array[]) {
  const size = 8 + parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(Buffer.from(name, "latin1"), 4);
  let at = 8;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function words(...values: number[]) {
  const out = new Uint8Array(values.length * 4);
  values.forEach((value, index) =>
    new DataView(out.buffer).setInt32(index * 4, value),
  );
  return out;
}

const ftyp = (major = "isom", ...compatible: string[]) =>
  box(
    "ftyp",
    Buffer.from(major, "latin1"),
    words(0x200),
    ...compatible.map((brand) => Buffer.from(brand, "latin1")),
  );
/** Version 0: timescale 1000, the duration in milliseconds. */
const mvhd = (durationMs: number) =>
  box("mvhd", words(0, 0, 0, 1000, durationMs), new Uint8Array(80));
/** Entries of [segment duration in movie ticks, media time, rate 16.16]. */
const elst = (...entries: [number, number, number?][]) =>
  box(
    "edts",
    box(
      "elst",
      words(0, entries.length),
      ...entries.map(([duration, mediaTime, rate = 0x10000]) =>
        words(duration, mediaTime, rate),
      ),
    ),
  );
const trak = (...parts: Uint8Array[]) =>
  box("trak", box("tkhd", new Uint8Array(84)), ...parts, box("mdia"));
const mdat = box("mdat", new Uint8Array(32));

function file(...parts: Uint8Array[]) {
  const bytes = Buffer.concat(parts);
  return readMp4Layout(
    async (start, end) => Uint8Array.from(bytes.subarray(start, end)),
    bytes.length,
  );
}

test("a plain MP4 declares its duration and opens with no empty edit", async () => {
  assert.deepEqual(
    await file(ftyp(), box("moov", mvhd(10_040), trak(), trak()), mdat),
    { refused: null, declaredDurationMs: 10_040, leadingEmptyEditMs: 0 },
  );
  // Fast start or not, free space and metadata boxes around it, brands
  // listed only among the compatible ones.
  assert.equal(
    (
      await file(
        ftyp("M4A ", "mp42"),
        box("free"),
        mdat,
        box("moov", mvhd(5_000), trak(elst([5_000, 1024]))),
        box("udta"),
      )
    ).refused,
    null,
  );
});

test("one empty edit before the plain one is measured, any other shape refused", async () => {
  // What Mediabunny wrote when the cut started 21 ms before the video.
  const late = await file(
    ftyp(),
    box("moov", mvhd(10_041), trak(elst([21, -1], [10_020, 0])), trak()),
    mdat,
  );
  assert.deepEqual(late, {
    refused: null,
    declaredDurationMs: 10_041,
    leadingEmptyEditMs: 21,
  });
  for (const edits of [
    [
      [21, -1],
      [5_000, 0],
      [5_000, 9_000],
    ],
    [
      [5_000, 0],
      [21, -1],
    ],
    [
      [5_000, 0],
      [5_000, 6_000],
    ],
    [[21, -1]],
    [[5_000, 0, 0x20000]],
    [[5_000, -2]],
  ] as [number, number, number?][][])
    assert.equal(
      (await file(ftyp(), box("moov", mvhd(5_000), trak(elst(...edits))), mdat))
        .refused,
      "an edit list other than one plain edit",
      JSON.stringify(edits),
    );
});

test("QuickTime, brandless, fragmented and odd layouts are refused", async () => {
  const movie = box("moov", mvhd(5_000), trak());
  const refused = async (...parts: Uint8Array[]) =>
    (await file(...parts)).refused;
  assert.equal(await refused(ftyp("qt  "), movie, mdat), "a QuickTime movie");
  assert.equal(await refused(ftyp("3gp4"), movie, mdat), "no MP4 brand");
  assert.equal(
    await refused(ftyp(), movie, box("moof"), mdat),
    "a fragmented MP4",
  );
  assert.equal(
    await refused(ftyp(), box("moov", mvhd(5_000), box("mvex"), trak()), mdat),
    "a fragmented MP4",
  );
  assert.equal(await refused(movie, mdat), "not an MP4 file");
  assert.equal(await refused(ftyp(), mdat), "no movie box");
  assert.equal(await refused(ftyp(), movie), "no media data");
  assert.equal(
    await refused(ftyp(), movie, mdat, box("junk")),
    "box junk at the top level",
  );
  assert.equal(
    await refused(ftyp(), movie, mdat, new Uint8Array(3)),
    "stray bytes at the end",
  );
  const cut = Buffer.concat([ftyp(), movie, mdat]).subarray(0, -4);
  assert.match(String(await refused(cut)), /runs past the end/);
  assert.equal(
    await refused(ftyp(), box("moov", trak()), mdat),
    "no movie header",
  );
});

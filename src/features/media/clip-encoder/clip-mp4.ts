/**
 * The shape of an MP4 file as the server's probe reads it, read from a Blob
 * in the browser: the top-level boxes, the movie's declared duration and each
 * track's edit list. Mediabunny applies edit lists and plays fragmented files
 * without saying so; the server refuses both but one plain edit (or one
 * leading empty edit of at most 250 ms), so the encoder reads them itself.
 */

/** The brands the server takes as MP4, one of which the file must list. */
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "iso7",
  "iso8",
  "iso9",
  "mp41",
  "mp42",
  "avc1",
  "M4V ",
]);
/** Free space and metadata kept outside the movie, which the server drops. */
const SKIPPED = new Set(["free", "skip", "wide", "uuid", "meta", "udta"]);
const FRAGMENTS = new Set([
  "moof",
  "mfra",
  "sidx",
  "styp",
  "emsg",
  "ssix",
  "prft",
]);

export type Mp4Layout = {
  /**
   * Null when the server takes the layout; otherwise why not: a QuickTime or
   * brandless file, a fragmented one, a box it does not expect at the top
   * level, bytes past the last box, or an edit list of another shape.
   */
  refused: string | null;
  /** What the movie header declares, null when it does not parse. */
  declaredDurationMs: number | null;
  /** The longest empty edit a track opens with; 0 without one. */
  leadingEmptyEditMs: number;
};

/** Reads `end - start` bytes from the file. */
export type ByteReader = (start: number, end: number) => Promise<Uint8Array>;

export function blobReader(blob: Blob): ByteReader {
  return async (start, end) =>
    new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

type Box = { name: string; start: number; end: number };

function name(bytes: Uint8Array, at: number) {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The boxes inside `bytes[start, end)`; null when one runs past its parent. */
function children(bytes: Uint8Array, start: number, end: number) {
  const boxes: Box[] = [];
  const data = view(bytes);
  let position = start;
  while (position + 8 <= end) {
    let size = data.getUint32(position);
    let header = 8;
    if (size === 1) {
      if (position + 16 > end) return null;
      size = Number(data.getBigUint64(position + 8));
      header = 16;
    } else if (size === 0) size = end - position;
    if (size < header || position + size > end) return null;
    boxes.push({
      name: name(bytes, position + 4),
      start: position + header,
      end: position + size,
    });
    position += size;
  }
  return position === end ? boxes : null;
}

function refuse(reason: string): Mp4Layout {
  return {
    refused: reason,
    declaredDurationMs: null,
    leadingEmptyEditMs: 0,
  };
}

/**
 * One track's edit list against the server's rule: none, one plain edit
 * (media time from 0 up, rate 1), or one empty edit before it. Returns the
 * empty edit's length in movie ticks, or null for any other shape.
 */
function leadingEmptyEdit(bytes: Uint8Array, elst: Box) {
  const data = view(bytes);
  if (elst.end - elst.start < 8) return null;
  const version = bytes[elst.start];
  const count = data.getUint32(elst.start + 4);
  const entrySize = version === 1 ? 20 : 12;
  if (count > 2 || elst.start + 8 + count * entrySize > elst.end) return null;
  const entries = Array.from({ length: count }, (_, index) => {
    const at = elst.start + 8 + index * entrySize;
    return version === 1
      ? {
          duration: Number(data.getBigUint64(at)),
          mediaTime: Number(data.getBigInt64(at + 8)),
          rate: data.getUint32(at + 16),
        }
      : {
          duration: data.getUint32(at),
          mediaTime: data.getInt32(at + 4),
          rate: data.getUint32(at + 8),
        };
  });
  const plain = (entry: (typeof entries)[number] | undefined) =>
    entry !== undefined && entry.mediaTime >= 0 && entry.rate === 0x10000;
  if (count === 0) return 0;
  if (count === 1) return plain(entries[0]) ? 0 : null;
  return entries[0].mediaTime === -1 && plain(entries[1])
    ? entries[0].duration
    : null;
}

/** The movie's timescale and duration from its `mvhd`, or null. */
function movieHeader(bytes: Uint8Array, mvhd: Box) {
  const data = view(bytes);
  const version = bytes[mvhd.start];
  const at = mvhd.start + (version === 1 ? 20 : 12);
  if (at + (version === 1 ? 12 : 8) > mvhd.end) return null;
  const timescale = data.getUint32(at);
  const duration =
    version === 1 ? Number(data.getBigUint64(at + 4)) : data.getUint32(at + 4);
  return timescale > 0 ? { timescale, duration } : null;
}

/** Reads the file's top level and its movie box, as the server's probe does. */
export async function readMp4Layout(
  read: ByteReader,
  size: number,
): Promise<Mp4Layout> {
  const top: Box[] = [];
  let position = 0;
  while (position < size) {
    if (size - position < 8) return refuse("stray bytes at the end");
    const head = await read(position, Math.min(size, position + 16));
    const size32 = view(head).getUint32(0);
    const box = name(head, 4);
    let header = 8;
    let length = size32;
    if (size32 === 1) {
      if (head.length < 16) return refuse("a box header is cut short");
      length = Number(view(head).getBigUint64(8));
      header = 16;
    } else if (size32 === 0) {
      if (box !== "mdat") return refuse("a box without a size");
      length = size - position;
    }
    if (box === "uuid") header += 16;
    if (length < header || length > size - position)
      return refuse(`box ${box} runs past the end`);
    top.push({ name: box, start: position + header, end: position + length });
    position += length;
  }

  const [ftyp] = top;
  if (ftyp?.name !== "ftyp") return refuse("not an MP4 file");
  const brands = await read(ftyp.start, ftyp.end);
  if (brands.length < 8) return refuse("an ftyp box that does not parse");
  if (name(brands, 0) === "qt  ") return refuse("a QuickTime movie");
  const listed = [name(brands, 0)];
  for (let at = 8; at + 4 <= brands.length; at += 4)
    listed.push(name(brands, at));
  if (!listed.some((brand) => MP4_BRANDS.has(brand)))
    return refuse("no MP4 brand");

  let moov: Box | null = null;
  let media = false;
  for (const box of top.slice(1)) {
    if (box.name === "moov" && !moov) moov = box;
    else if (box.name === "mdat") media = true;
    else if (FRAGMENTS.has(box.name)) return refuse("a fragmented MP4");
    else if (!SKIPPED.has(box.name))
      return refuse(`box ${box.name} at the top level`);
  }
  if (!moov) return refuse("no movie box");
  if (!media) return refuse("no media data");

  const movie = await read(moov.start, moov.end);
  const boxes = children(movie, 0, movie.length);
  if (!boxes) return refuse("the movie box does not parse");
  if (boxes.some((box) => box.name === "mvex"))
    return refuse("a fragmented MP4");
  const mvhd = boxes.find((box) => box.name === "mvhd");
  const header = mvhd ? movieHeader(movie, mvhd) : null;
  if (!header) return refuse("no movie header");

  let leadingTicks = 0;
  for (const trak of boxes.filter((box) => box.name === "trak")) {
    const parts = children(movie, trak.start, trak.end);
    if (!parts) return refuse("a track box does not parse");
    for (const edts of parts.filter((box) => box.name === "edts")) {
      const lists = children(movie, edts.start, edts.end);
      if (!lists) return refuse("an edit box does not parse");
      for (const elst of lists.filter((box) => box.name === "elst")) {
        const empty = leadingEmptyEdit(movie, elst);
        if (empty === null)
          return refuse("an edit list other than one plain edit");
        leadingTicks = Math.max(leadingTicks, empty);
      }
    }
  }
  return {
    refused: null,
    declaredDurationMs: Math.round((header.duration * 1000) / header.timescale),
    leadingEmptyEditMs: Math.round((leadingTicks * 1000) / header.timescale),
  };
}

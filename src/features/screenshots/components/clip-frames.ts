/**
 * Stills from a picked video, for the trim editor's filmstrip and its poster:
 * a hidden `<video>` seeks to each time and a small canvas copies the frame.
 * The browser's own media pipeline decodes, as it does for the preview, so
 * nothing is decoded in script on the page's thread; the encoder works in its
 * own worker.
 *
 * Best effort: a browser that cannot play the file, or one that does not
 * draw a video it has not played (Safari on a phone, at times), gives no
 * stills, and the editor works without them.
 */

/**
 * Filmstrips are made one at a time across the page: ten clips dropped at
 * once would otherwise have ten videos seeking together.
 */
let filmstrips: Promise<unknown> = Promise.resolve();

const SEEK_TIMEOUT_MS = 4_000;
const READY_TIMEOUT_MS = 10_000;

export type FrameGrabber = {
  /** A still at `ms`, `width` pixels wide, as a blob address; null when none could be made. */
  grab(ms: number, width: number): Promise<string | null>;
  /**
   * Stills at each time, in order, for a filmstrip; waits for the page's
   * other strips. Each is handed to `onFrame` as it is made: a phone
   * recording keyframes rarely, so a seek can take a second, and the strip
   * fills in rather than appearing all at once.
   */
  strip(
    times: number[],
    width: number,
    onFrame?: (index: number, address: string | null) => void,
  ): Promise<(string | null)[]>;
  dispose(): void;
};

export function createFrameGrabber(url: string): FrameGrabber {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  const canvas = document.createElement("canvas");
  let disposed = false;
  const made = new Set<string>();
  // One seek at a time on this video: a grab waits for the one before it.
  let chain: Promise<unknown> = Promise.resolve();
  // What is waiting on the video right now. Emptying it fires none of the
  // events they wait for, so `dispose` ends them itself: left to their
  // timeouts, a clip removed while its video loaded would hold every other
  // clip's filmstrip for ten seconds.
  const waiting = new Set<() => void>();

  /**
   * Waits for `event` on the video, failing on its error, after `ms`, or
   * when the grabber is disposed. `start` runs once it is listening, so an
   * event it causes is not missed.
   */
  function waitFor(
    event: "loadeddata" | "seeked",
    ms: number,
    start?: () => void,
  ) {
    return new Promise<void>((resolve, reject) => {
      if (disposed) {
        reject(new Error("disposed"));
        return;
      }
      const finish = (error?: Error) => {
        clearTimeout(timer);
        waiting.delete(cancel);
        video.removeEventListener(event, arrived);
        video.removeEventListener("error", failed);
        if (error) reject(error);
        else resolve();
      };
      const arrived = () => finish();
      const failed = () => finish(new Error("unreadable"));
      const cancel = () => finish(new Error("disposed"));
      const timer = setTimeout(() => finish(new Error(`no ${event}`)), ms);
      waiting.add(cancel);
      video.addEventListener(event, arrived);
      video.addEventListener("error", failed);
      start?.();
    });
  }

  const ready =
    video.readyState >= 2
      ? Promise.resolve()
      : waitFor("loadeddata", READY_TIMEOUT_MS);
  // A rejection nobody waits on yet is not an unhandled one.
  ready.catch(() => {});

  function seek(ms: number) {
    return waitFor("seeked", SEEK_TIMEOUT_MS, () => {
      video.currentTime = Math.max(0, ms / 1000);
    });
  }

  async function still(width: number) {
    const ratio =
      video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : 16 / 9;
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(width / ratio));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.72),
    );
    if (!blob || disposed) return null;
    const address = URL.createObjectURL(blob);
    made.add(address);
    return address;
  }

  function grab(ms: number, width: number) {
    const next = chain.then(async () => {
      if (disposed) return null;
      try {
        await ready;
        await seek(ms);
        return disposed ? null : await still(width);
      } catch {
        return null;
      }
    });
    chain = next;
    return next;
  }

  function strip(
    times: number[],
    width: number,
    onFrame?: (index: number, address: string | null) => void,
  ) {
    const run = filmstrips.then(async () => {
      const frames: (string | null)[] = [];
      for (const [index, time] of times.entries()) {
        if (disposed) break;
        const frame = await grab(time, width);
        frames.push(frame);
        if (!disposed) onFrame?.(index, frame);
      }
      return frames;
    });
    filmstrips = run.catch(() => {});
    return run;
  }

  function dispose() {
    disposed = true;
    for (const cancel of [...waiting]) cancel();
    video.removeAttribute("src");
    video.load();
    for (const address of made) URL.revokeObjectURL(address);
    made.clear();
  }

  return { grab, strip, dispose };
}

/** Lets go of a still the editor no longer shows. */
export function releaseStill(address: string | null | undefined) {
  if (address?.startsWith("blob:")) URL.revokeObjectURL(address);
}

import "server-only";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * uloggd-media's Node-API module (media-native/), loaded once per process:
 * clip validation, metadata-free remuxing and keyframe decoding.
 *
 * The module is `media-native/node/index.js`, which picks the binary for the
 * platform (`uloggd-media.linux-x64-gnu.node` on the server,
 * `uloggd-media.win32-x64-msvc.node` in development, both written by `npm
 * run media:native:build`). It sits beside the standalone server in
 * production (scripts/deploy/package-square.sh) and in the repository in
 * development: `media-native/node` under the working directory either way,
 * or `MEDIA_NATIVE_DIR` when whoever runs the server says so. Never a path
 * from a request.
 *
 * Loading runs the module's self test, both decoders on two clips built
 * into it: a module that loads but cannot decode on this machine fails
 * here, once, and the replica's health says so (checks.clips), instead of
 * failing someone's upload.
 *
 * `webpackIgnore`: a native module is loaded at run time by Node, never
 * bundled.
 */
export type MediaNative = typeof import("../../../media-native/node/index.js");
export type { ClipFrame, ClipProbe } from "../../../media-native/node/index.js";

let loading: Promise<MediaNative> | null = null;

export function loadMediaNative(): Promise<MediaNative> {
  loading ??= (async () => {
    const directory =
      process.env.MEDIA_NATIVE_DIR ||
      join(process.cwd(), "media-native", "node");
    const loaded = (await import(
      /* webpackIgnore: true */ pathToFileURL(join(directory, "index.js")).href
    )) as MediaNative & { default?: MediaNative };
    const native = loaded.default ?? loaded;
    for (const name of [
      "probeClip",
      "sanitizeClip",
      "clipFrames",
      "selfTest",
    ] as const)
      if (typeof native[name] !== "function")
        throw new Error(
          "the uloggd-media module does not expose the expected API",
        );
    native.selfTest();
    return native;
  })();
  // A module that is not there will not appear later in this process: the
  // failure is kept, and every caller learns it without retrying the load.
  return loading;
}

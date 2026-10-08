import "server-only";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Qirvox's Node-API module (napi-rs), loaded once per process.
 *
 * The module is the loader napi-rs generates (`qirvox/node/index.js`), which
 * picks the binary for the platform (`qirvox.linux-x64-gnu.node` on the
 * server, `qirvox.win32-x64-msvc.node` in development). It sits beside the
 * standalone server in production (scripts/deploy/package-square.sh) and in
 * the repository in development: `qirvox/node` under the working directory
 * either way, or `QIRVOX_NATIVE_DIR` when whoever runs the server says so.
 * Never a path from a request.
 *
 * `webpackIgnore`: a native module is loaded at run time by Node, never
 * bundled.
 */
export type QirvoxNative = typeof import("../../../qirvox/node/index.js");
export type QirvoxEngine = InstanceType<QirvoxNative["Engine"]>;

let loading: Promise<QirvoxNative> | null = null;

export function loadQirvox(): Promise<QirvoxNative> {
  loading ??= (async () => {
    const directory =
      process.env.QIRVOX_NATIVE_DIR || join(process.cwd(), "qirvox", "node");
    const loaded = (await import(
      /* webpackIgnore: true */ pathToFileURL(join(directory, "index.js")).href
    )) as QirvoxNative & { default?: QirvoxNative };
    const native = loaded.default ?? loaded;
    if (typeof native.Engine?.openAsync !== "function")
      throw new Error("the Qirvox module does not expose the expected API");
    return native;
  })();
  // A module that is not there will not appear later in this process: the
  // failure is kept, and every caller learns it without retrying the load.
  return loading;
}

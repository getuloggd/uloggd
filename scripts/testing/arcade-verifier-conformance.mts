import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  createHmac,
  generateKeyPairSync,
  sign,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { signArcadeToken } from "../../src/features/arcade/server/identity-keys";
import {
  describeFailure,
  KIDS,
  runScenario,
  SCENARIOS,
  type JwksControl,
  type JwksResponse,
  type KeyName,
  type RunnerReply,
  type RunnerRequest,
  type RunnerTarget,
  type ScenarioSigner,
  type UloggdKey,
} from "./arcade-verifier-scenarios.mts";

/**
 * npm run arcade-sdk:examples: holds the Python, Go and C# verifiers in
 * packages/arcade-sdk/examples to every scenario of
 * arcade-verifier-scenarios.mts, which the unit tests prove are the Node
 * verifier's own answers.
 *
 *   npm run arcade-sdk:examples
 *   npm run arcade-sdk:examples -- --only=python,go --require=go
 *
 * Tokens come from uloggd's own signArcadeToken, with P-256 keys made here
 * for this run: ARCADE_ID_KEYS is set in this process only, and ULOGGD_E2E
 * is removed so the issuer is https://uloggd.com. No .env file is read and
 * no credential is needed. The key sets are served on a loopback port, one
 * path per language and scenario, counting the requests each scenario
 * expects.
 *
 * Every toolchain is found and built, into the system's temporary
 * directory, before anything is signed. A language counts only when it can
 * build: Python 3.10 or newer with the cryptography package, Go no older
 * than go.mod asks, a .NET SDK 8 or newer. One that cannot is skipped with
 * the reason, never installed (no pip, go get or restore from a feed), and
 * --require turns that skip into a failure (and a required language left out
 * of --only is refused before anything runs). Code that does not build or
 * answers differently is a failure. The runners get an allowlisted
 * environment, never this process's own.
 */

const ROOT = process.cwd();
const EXAMPLES = path.join(ROOT, "packages/arcade-sdk/examples");
const PYTHON_DIR = path.join(EXAMPLES, "python");
const GO_DIR = path.join(EXAMPLES, "go");
const DOTNET_DIR = path.join(EXAMPLES, "dotnet");
const REPLY_TIMEOUT_MS = 10_000;
const LANGUAGES = ["python", "go", "dotnet"] as const;
type Language = (typeof LANGUAGES)[number];

type Prepared =
  | {
      state: "ready";
      command: string;
      args: string[];
      cwd: string;
      label: string;
    }
  | { state: "skipped"; reason: string }
  | { state: "failed"; reason: string };

// ---------------------------------------------------------------------------
// Flags

function listFlag(name: string): string[] | null {
  const flag = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return flag
    ? flag
        .slice(name.length + 3)
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
    : null;
}

const only = listFlag("only") ?? [...LANGUAGES];
const required = listFlag("require") ?? [];
for (const name of [...only, ...required])
  if (!(LANGUAGES as readonly string[]).includes(name)) {
    console.error(
      `unknown language "${name}"; use ${LANGUAGES.join(", ")} in --only and --require`,
    );
    process.exit(2);
  }
// A language required but left out would be neither run nor skipped, so the
// run would pass without the proof it was asked for.
for (const name of required)
  if (!only.includes(name)) {
    console.error(
      `"${name}" is in --require but not in --only; a required language must run`,
    );
    process.exit(2);
  }

// ---------------------------------------------------------------------------
// Processes

/**
 * What the toolchains and runners may see: where programs, caches and
 * temporary files are, and nothing else, so neither ARCADE_ID_KEYS nor any
 * secret this shell holds reaches them. The Windows system locations are
 * there for the .NET SDK and Python, which look for them.
 */
const PASSED_THROUGH = [
  "PATH",
  "SystemRoot",
  "windir",
  "ComSpec",
  "PATHEXT",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "ProgramData",
  "TEMP",
  "TMP",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "GOCACHE",
  "GOPATH",
  "GOROOT",
  "DOTNET_ROOT",
];

function runnerEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: Record<string, string> = {};
  for (const name of PASSED_THROUGH) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  Object.assign(env, {
    DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    DOTNET_NOLOGO: "1",
    NO_PROXY: "127.0.0.1,localhost,::1",
    no_proxy: "127.0.0.1,localhost,::1",
    ...extra,
  });
  // Not this process's environment: NODE_ENV is deliberately absent.
  return env as NodeJS.ProcessEnv;
}

interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
  missing: boolean;
}

function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number } = {},
): Promise<Ran> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const child = spawn(command, args, {
      cwd: options.cwd ?? ROOT,
      env: options.env ?? runnerEnv(),
      windowsHide: true,
    });
    const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 60_000);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr, missing: error.code === "ENOENT" });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, missing: false });
    });
  });
}

const tail = (text: string) =>
  text.trim().split(/\r?\n/).slice(-6).join(" | ").slice(0, 600);

async function findFile(
  directory: string,
  name: string,
): Promise<string | null> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isFile() && entry.name === name) return file;
    if (entry.isDirectory()) {
      const found = await findFile(file, name);
      if (found) return found;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Toolchains, built before anything is signed

async function preparePython(work: string): Promise<Prepared> {
  const named = process.env.ARCADE_EXAMPLES_PYTHON;
  const candidates = named
    ? [[named]]
    : [["python3"], ["python"], ["py", "-3"]];
  for (const [command, ...prefix] of candidates) {
    const label = [command, ...prefix].join(" ");
    const version = await run(command, [
      ...prefix,
      "-c",
      "import sys; print('%d.%d' % sys.version_info[:2])",
    ]);
    const match = /^(\d+)\.(\d+)$/.exec(version.stdout.trim());
    if (version.code !== 0 || !match) continue;
    const [major, minor] = [Number(match[1]), Number(match[2])];
    if (major < 3 || (major === 3 && minor < 10)) continue;
    const found = await run(command, [...prefix, "-c", "import cryptography"]);
    if (found.code !== 0)
      return {
        state: "skipped",
        reason:
          `${label} (Python ${major}.${minor}) has no cryptography package: ` +
          "pip install -r packages/arcade-sdk/examples/python/requirements.txt, " +
          "or name another interpreter in ARCADE_EXAMPLES_PYTHON",
      };
    // Compiled into the temporary directory, so nothing lands beside the
    // sources; app.py too, though Flask is not installed to run it.
    for (const file of ["uloggd_arcade.py", "conformance.py", "app.py"]) {
      const compiled = await run(command, [
        ...prefix,
        "-B",
        "-c",
        "import py_compile, sys; py_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True)",
        path.join(PYTHON_DIR, file),
        path.join(work, `${file}c`),
      ]);
      if (compiled.code !== 0)
        return {
          state: "failed",
          reason: `${file} does not compile: ${tail(compiled.stderr)}`,
        };
    }
    return {
      state: "ready",
      command,
      args: [...prefix, "-B", path.join(PYTHON_DIR, "conformance.py")],
      cwd: PYTHON_DIR,
      label: `${label}, Python ${major}.${minor}`,
    };
  }
  return {
    state: "skipped",
    reason: named
      ? `ARCADE_EXAMPLES_PYTHON (${named}) is not Python 3.10 or newer`
      : "no Python 3.10 or newer as python3, python or py -3 (ARCADE_EXAMPLES_PYTHON names one)",
  };
}

const versionOf = (text: string) =>
  /(\d+)\.(\d+)/.exec(text)?.slice(1).map(Number) ?? null;

async function prepareGo(work: string): Promise<Prepared> {
  // Only the toolchain on PATH, and nothing fetched: the module has no
  // dependencies.
  const env = runnerEnv({
    GOTOOLCHAIN: "local",
    GOPROXY: "off",
    GOWORK: "off",
    GOFLAGS: "",
    CGO_ENABLED: "0",
  });
  const version = await run("go", ["version"], { env, cwd: work });
  if (version.missing) return { state: "skipped", reason: "go is not on PATH" };
  const installed = versionOf(/go(\d+\.\d+)/.exec(version.stdout)?.[1] ?? "");
  const wanted = versionOf(
    /^go\s+(\d+\.\d+)/m.exec(
      await readFile(path.join(GO_DIR, "go.mod"), "utf8"),
    )?.[1] ?? "",
  );
  if (!installed || !wanted)
    return {
      state: "skipped",
      reason: `go version said: ${tail(version.stdout + version.stderr)}`,
    };
  if (installed[0] * 1000 + installed[1] < wanted[0] * 1000 + wanted[1])
    return {
      state: "skipped",
      reason: `go ${installed.join(".")} is older than go.mod's go ${wanted.join(".")}`,
    };
  const goroot = (
    await run("go", ["env", "GOROOT"], { env, cwd: work })
  ).stdout.trim();
  const gofmt = path.join(
    goroot,
    "bin",
    process.platform === "win32" ? "gofmt.exe" : "gofmt",
  );
  const unformatted = await run(gofmt, ["-l", "."], { env, cwd: GO_DIR });
  if (unformatted.code !== 0 || unformatted.stdout.trim())
    return {
      state: "failed",
      reason: `gofmt -l: ${tail(unformatted.stdout + unformatted.stderr)}`,
    };
  const vet = await run("go", ["vet", "./..."], {
    env,
    cwd: GO_DIR,
    timeoutMs: 600_000,
  });
  if (vet.code !== 0)
    return {
      state: "failed",
      reason: `go vet: ${tail(vet.stdout + vet.stderr)}`,
    };
  const exe = process.platform === "win32" ? ".exe" : "";
  for (const command of ["conformance", "server"]) {
    const built = await run(
      "go",
      ["build", "-o", path.join(work, `${command}${exe}`), `./cmd/${command}`],
      { env, cwd: GO_DIR, timeoutMs: 600_000 },
    );
    if (built.code !== 0)
      return {
        state: "failed",
        reason: `go build ./cmd/${command}: ${tail(built.stdout + built.stderr)}`,
      };
  }
  return {
    state: "ready",
    command: path.join(work, `conformance${exe}`),
    args: [],
    cwd: work,
    label: `go ${installed.join(".")}`,
  };
}

async function prepareDotnet(work: string): Promise<Prepared> {
  const env = runnerEnv();
  const sdks = await run("dotnet", ["--list-sdks"], { env, cwd: work });
  if (sdks.missing)
    return { state: "skipped", reason: "dotnet is not on PATH" };
  const majors = [...sdks.stdout.matchAll(/^(\d+)\.\d+\.\d+/gm)]
    .map((match) => Number(match[1]))
    .filter((major) => major >= 8);
  if (sdks.code !== 0 || majors.length === 0)
    return { state: "skipped", reason: "no .NET SDK 8 or newer" };
  // The installed major, so the build needs no targeting pack from a feed.
  const major = Math.max(...majors);
  const artifacts = path.join(work, "dotnet");
  for (const project of [
    "Conformance/Conformance.csproj",
    "Server/Server.csproj",
  ]) {
    const built = await run(
      "dotnet",
      [
        "build",
        path.join(DOTNET_DIR, project),
        "-c",
        "Release",
        "--nologo",
        "-v",
        "q",
        "--disable-build-servers",
        "--artifacts-path",
        artifacts,
        `-p:TargetFramework=net${major}.0`,
        "-p:NuGetAudit=false",
      ],
      { env, cwd: work, timeoutMs: 600_000 },
    );
    if (built.code !== 0)
      return {
        state: "failed",
        reason: `dotnet build ${project}: ${tail(built.stdout + built.stderr)}`,
      };
  }
  const dll = await findFile(path.join(artifacts, "bin"), "Conformance.dll");
  if (!dll) return { state: "failed", reason: "Conformance.dll was not built" };
  return {
    state: "ready",
    command: "dotnet",
    args: [dll],
    cwd: work,
    label: `.NET ${major}`,
  };
}

// ---------------------------------------------------------------------------
// Signing, with uloggd's signer and keys of this run only

function p256() {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { ...pair, jwk: pair.privateKey.export({ format: "jwk" }) };
}

function makeSigner(): ScenarioSigner {
  const keys: Record<
    KeyName,
    { privateKey: KeyObject; publicKey: KeyObject; jwk: JsonWebKey }
  > = { a: p256(), b: p256(), x: p256(), m: p256() };
  const p384 = generateKeyPairSync("ec", { namedCurve: "P-384" });
  const entry = (name: UloggdKey, state: "sign" | "verify") => ({
    kid: KIDS[name],
    d: keys[name].jwk.d,
    x: keys[name].jwk.x,
    y: keys[name].jwk.y,
    state,
  });
  return {
    issue: (typ, claims) => signArcadeToken(typ, claims),
    useKeys(signing, verifying) {
      process.env.ARCADE_ID_KEYS = JSON.stringify([
        entry(signing, "sign"),
        ...verifying.map((name) => entry(name, "verify")),
      ]);
    },
    es256: (key, input, encoding = "ieee-p1363") =>
      sign("sha256", Buffer.from(input), {
        key: keys[key].privateKey,
        dsaEncoding: encoding,
      }),
    es384: (input) =>
      sign("sha384", Buffer.from(input), {
        key: p384.privateKey,
        dsaEncoding: "ieee-p1363",
      }),
    hs256: (secret, input) =>
      createHmac("sha256", secret).update(input).digest(),
    publicKey: (key) => ({
      x: keys[key].jwk.x!,
      y: keys[key].jwk.y!,
      pem: keys[key].publicKey
        .export({ format: "pem", type: "spki" })
        .toString(),
    }),
    p384PublicKey: () => {
      const jwk = p384.publicKey.export({ format: "jwk" });
      return { x: jwk.x!, y: jwk.y! };
    },
  };
}

// ---------------------------------------------------------------------------
// The key sets, on loopback

interface Route {
  response: JwksResponse;
  requests: number;
  strays: number;
}

const routes = new Map<string, Route>();

const server = http.createServer((request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://127.0.0.1");
  const match = /^\/([a-z]+)\/([a-z0-9-]+)\/(.*)$/.exec(pathname);
  const route = match ? routes.get(`${match[1]}/${match[2]}`) : undefined;
  if (!match || !route) {
    response.writeHead(404).end();
    return;
  }
  if (match[3] !== "api/v1/arcade/jwks") {
    route.strays++;
    response.writeHead(404).end();
    return;
  }
  route.requests++;
  // A verifier that does not ask for JSON with a GET gets an answer it
  // must refuse, and its scenario fails on the outcome.
  if (
    request.method !== "GET" ||
    !String(request.headers.accept ?? "").includes("application/json")
  ) {
    response.writeHead(406).end();
    return;
  }
  const { status, cacheControl, body, redirect } = route.response;
  if (redirect) {
    response
      .writeHead(302, { location: `/${match[1]}/${match[2]}/moved` })
      .end();
    return;
  }
  response.setHeader("content-type", "application/json");
  // Several values are sent as several Cache-Control lines.
  if (cacheControl.length > 0)
    response.setHeader("cache-control", cacheControl);
  const withBody = status !== 204 && status !== 304;
  if (withBody) response.setHeader("content-length", Buffer.byteLength(body));
  response.writeHead(status);
  response.end(withBody ? body : undefined);
});

function jwksFor(language: Language, origin: string): JwksControl {
  const key = (scenario: string) => `${language}/${scenario}`;
  return {
    locate: (scenario) => ({
      jwksUrl: `${origin}/${language}/${scenario}/api/v1/arcade/jwks`,
      origin,
    }),
    serve(scenario, response) {
      const route = routes.get(key(scenario));
      if (route) route.response = response;
      else routes.set(key(scenario), { response, requests: 0, strays: 0 });
    },
    requests: (scenario) => routes.get(key(scenario))?.requests ?? 0,
    strays: (scenario) => routes.get(key(scenario))?.strays ?? 0,
  };
}

// ---------------------------------------------------------------------------
// The runners

/** JSON with every character beyond ASCII escaped, whatever a console's code page. */
const asciiJson = (value: unknown) =>
  JSON.stringify(value).replace(
    /[^\x00-\x7f]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

class Runner implements RunnerTarget {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly lines: string[] = [];
  private buffer = "";
  private waiting: ((line: string | null) => void) | null = null;
  private exited = false;
  stderr = "";

  constructor(command: string, args: string[], cwd: string) {
    this.child = spawn(command, args, {
      cwd,
      env: runnerEnv(),
      windowsHide: true,
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      for (
        let at = this.buffer.indexOf("\n");
        at >= 0;
        at = this.buffer.indexOf("\n")
      ) {
        const line = this.buffer.slice(0, at).replace(/\r$/, "");
        this.buffer = this.buffer.slice(at + 1);
        this.deliver(line);
      }
    });
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    this.child.stdin.on("error", () => {
      // The runner died; its exit is reported by the next reply.
    });
    this.child.on("error", (error) => {
      this.stderr += error.message;
      this.exit();
    });
    this.child.on("close", () => this.exit());
  }

  private exit() {
    this.exited = true;
    this.deliver(null);
  }

  private deliver(line: string | null) {
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting) waiting(line);
    else if (line !== null) this.lines.push(line);
  }

  async send(request: RunnerRequest): Promise<RunnerReply> {
    if (this.exited) return { crash: "the runner has exited" };
    this.child.stdin.write(`${asciiJson(request)}\n`);
    const line =
      this.lines.shift() ??
      (await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => {
          this.waiting = null;
          resolve(null);
        }, REPLY_TIMEOUT_MS);
        this.waiting = (value) => {
          clearTimeout(timer);
          resolve(value);
        };
      }));
    if (line === null)
      return {
        crash: this.exited
          ? "the runner exited"
          : `no reply within ${REPLY_TIMEOUT_MS / 1000} s`,
      };
    try {
      return JSON.parse(line) as RunnerReply;
    } catch {
      return { crash: `not a JSON line: ${line.slice(0, 200)}` };
    }
  }

  close() {
    this.child.stdin.end();
    this.child.kill();
  }
}

async function prove(
  language: Language,
  prepared: Extract<Prepared, { state: "ready" }>,
  signer: ScenarioSigner,
  origin: string,
): Promise<{ passed: boolean; line: string }> {
  const runner = new Runner(prepared.command, prepared.args, prepared.cwd);
  const control = jwksFor(language, origin);
  let steps = 0;
  try {
    for (const scenario of SCENARIOS) {
      const result = await runScenario(scenario, runner, signer, control);
      if (!result.passed) {
        const stderr = runner.stderr.trim()
          ? ` [stderr: ${tail(runner.stderr)}]`
          : "";
        return {
          passed: false,
          line: `failed at ${describeFailure(scenario, result)}${stderr}`,
        };
      }
      steps += result.steps;
    }
    return {
      passed: true,
      line: `passed ${steps} steps in ${SCENARIOS.length} scenarios (${prepared.label})`,
    };
  } finally {
    runner.close();
  }
}

// ---------------------------------------------------------------------------

delete process.env.ULOGGD_E2E;
const work = await mkdtemp(path.join(tmpdir(), "uloggd-arcade-verifiers-"));
const outcomes = new Map<
  Language,
  { passed: boolean; skipped: boolean; line: string }
>();
let exitCode = 0;
try {
  const prepared = new Map<Language, Prepared>();
  const preparers: Record<Language, (work: string) => Promise<Prepared>> = {
    python: preparePython,
    go: prepareGo,
    dotnet: prepareDotnet,
  };
  for (const language of LANGUAGES) {
    if (!only.includes(language)) continue;
    const directory = path.join(work, language);
    await mkdir(directory, { recursive: true });
    prepared.set(
      language,
      await preparers[language](directory).catch(
        (error: unknown): Prepared => ({
          state: "failed",
          reason: `could not be prepared: ${String(error)}`,
        }),
      ),
    );
  }

  const signer = makeSigner();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;

  for (const [language, state] of prepared) {
    if (state.state === "skipped")
      outcomes.set(language, {
        passed: true,
        skipped: true,
        line: `skipped: ${state.reason}`,
      });
    else if (state.state === "failed")
      outcomes.set(language, {
        passed: false,
        skipped: false,
        line: `failed: ${state.reason}`,
      });
    else
      outcomes.set(language, {
        ...(await prove(language, state, signer, origin)),
        skipped: false,
      });
  }
} finally {
  server.close();
  server.closeAllConnections();
  await rm(work, { recursive: true, force: true }).catch(() => {});
}

console.log(
  `Arcade verifier examples against the Node verifier's ${SCENARIOS.length} scenarios:`,
);
for (const [language, outcome] of outcomes) {
  console.log(`  ${language.padEnd(6)}  ${outcome.line}`);
  if (!outcome.passed) exitCode = 1;
  if (outcome.skipped && required.includes(language)) {
    console.log(
      `  ${language.padEnd(6)}  is required (--require), and was skipped`,
    );
    exitCode = 1;
  }
}
process.exitCode = exitCode;

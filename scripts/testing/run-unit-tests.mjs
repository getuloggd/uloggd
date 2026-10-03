import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";

// Explicit discovery works the same way in PowerShell, bash and Node 22 CI.
async function discover(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = join(directory, entry.name);
      return entry.isDirectory()
        ? discover(file)
        : entry.name.endsWith(".test.mts")
          ? [file]
          : [];
    }),
  );
  return nested.flat().sort();
}

const files = await discover("tests/unit");
if (!files.length) throw new Error("No unit tests discovered");
console.log(`Discovered ${files.length} unit test files`);
const child = spawn(
  process.execPath,
  ["--import", "tsx", "--test", ...process.argv.slice(2), ...files],
  { stdio: "inherit" },
);
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});

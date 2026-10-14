/**
 * Runs `src/features/arcade/server/identity-keys.ts` for the unit test, in a
 * child process: the module is `server-only`, and the marker only resolves
 * under the react-server condition. Each case sets the environment, calls one
 * function and records the answer or the error, plus whatever the module
 * logged. The cases arrive in `PROBE_CASES`; the answers leave as one JSON
 * line on stdout.
 */
type Case = {
  name: string;
  env: Record<string, string | undefined>;
  calls: (
    | { op: "available" }
    | { op: "jwks" }
    | { op: "sign"; typ: string; claims: Record<string, unknown> }
  )[];
};

const logged: string[] = [];
console.error = (...parts: unknown[]) => {
  logged.push(parts.map(String).join(" "));
};

const keys = await import("../../../src/features/arcade/server/identity-keys");
const cases = JSON.parse(process.env.PROBE_CASES ?? "[]") as Case[];
const answers: Record<string, unknown> = {};

for (const { name, env, calls } of cases) {
  for (const [key, value] of Object.entries(env))
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  logged.length = 0;
  const results = calls.map((call) => {
    try {
      if (call.op === "available")
        return { value: keys.arcadeSigningAvailable() };
      if (call.op === "jwks") return { value: keys.arcadeJwks() };
      return {
        value: keys.signArcadeToken(
          call.typ as Parameters<typeof keys.signArcadeToken>[0],
          call.claims,
        ),
      };
    } catch (error) {
      return {
        error: (error as Error).message,
        errorName: (error as Error).name,
      };
    }
  });
  answers[name] = { results, logged: [...logged] };
}

process.stdout.write(JSON.stringify(answers) + "\n");

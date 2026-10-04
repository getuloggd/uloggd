import type { CatalogRedis } from "../../src/integrations/redis/redis-catalog-cache";

/** Command-level mock; atomic Lua correctness is tested separately against Redis. */
export function catalogRedisFixture() {
  let clock = 100000;
  let reads = 0;
  const data = new Map<string, string>();
  const leases = new Map<
    string,
    { token: string; untilAt: number; error?: string }
  >();
  const redis: CatalogRedis = {
    async hmGet(key, fields) {
      reads++;
      return fields.map((field) =>
        key.endsWith(":leases")
          ? leases.has(field)
            ? JSON.stringify(leases.get(field))
            : null
          : (data.get(field) ?? null),
      );
    },
    async eval(script, { arguments: args }) {
      if (script.includes("local result = {}")) {
        const now = Number(args[0]),
          ttl = Number(args[1]);
        const result: string[] = [];
        for (let i = 2; i < args.length; i += 2) {
          const key = args[i],
            token = args[i + 1];
          const entry = data.has(key) ? JSON.parse(data.get(key)!) : null;
          if (
            (leases.get(key)?.untilAt ?? 0) > now ||
            (entry && now - entry.fetchedAt < ttl)
          )
            continue;
          leases.set(key, { token, untilAt: now + 120000 });
          result.push(key, token);
        }
        return result;
      }
      if (script.includes("local now, code")) {
        for (let i = 2; i < args.length; i += 2)
          if (leases.get(args[i])?.token === args[i + 1])
            leases.set(args[i], {
              token: args[i + 1],
              untilAt: Number(args[0]) + 30000,
              error: args[1],
            });
        return 1;
      }
      if (script.includes("for i=1,#ARGV,2")) {
        for (let i = 0; i < args.length; i += 2)
          if (leases.get(args[i])?.token === args[i + 1])
            leases.delete(args[i]);
        return 1;
      }
      for (let i = 5; i < args.length; i += 2) {
        const entry = JSON.parse(args[i + 1]);
        if (entry.claimToken && leases.get(args[i])?.token !== entry.claimToken)
          continue;
        delete entry.claimToken;
        data.set(args[i], JSON.stringify(entry));
        leases.delete(args[i]);
      }
      return 1;
    },
  };
  return {
    redis,
    data,
    leases,
    now: () => clock,
    advance: (ms: number) => {
      clock += ms;
    },
    get reads() {
      return reads;
    },
  };
}

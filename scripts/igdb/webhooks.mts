/**
 * IGDB webhooks for the catalogue: games and companies, create/update/delete.
 *
 *   npm run igdb:webhooks:status
 *   npm run igdb:webhooks:sync [-- --apply]
 *   npm run igdb:webhooks:test [-- --apply] [--entity=1942]
 *
 * Dry run unless --apply. Registers only what is missing, never duplicates,
 * and never deletes a webhook it did not register (one pointing elsewhere is
 * reported and left alone). The secret comes from IGDB_WEBHOOK_SECRET and is
 * never printed; IGDB's listing echoes secrets, which are dropped from output.
 *
 * Before --apply, the production route must already know the secret, or
 * every delivery would be refused and IGDB would disable the hook: `status`
 * checks that by asking the route, which answers 503 without a secret and
 * 401 with one.
 */
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true);
const apply = process.argv.includes("--apply");
const command = process.argv[2] ?? "status";
const site = (
  process.env.IGDB_WEBHOOK_BASE_URL ??
  process.env.BETTER_AUTH_URL ??
  "https://uloggd.com"
).replace(/\/$/, "");
const clientId = process.env.TWITCH_CLIENT_ID;
const clientSecret = process.env.TWITCH_CLIENT_SECRET;
const secret = process.env.IGDB_WEBHOOK_SECRET;
if (!clientId || !clientSecret) throw new Error("Twitch credentials missing");

const ENDPOINTS = ["games", "companies"] as const;
const METHODS = ["create", "update", "delete"] as const;
/** IGDB's numbering of webhook methods in its listing. */
const SUB_CATEGORY: Record<number, (typeof METHODS)[number]> = {
  0: "create",
  1: "delete",
  2: "update",
};

const wantedUrl = (endpoint: string, method: string) =>
  `${site}/api/integrations/igdb/webhook?endpoint=${endpoint}&operation=${method}`;

async function token() {
  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId!,
      client_secret: clientSecret!,
      grant_type: "client_credentials",
    }),
  });
  if (!response.ok) throw new Error(`Twitch token failed (${response.status})`);
  return ((await response.json()) as { access_token: string }).access_token;
}
const bearer = await token();
const headers = { "Client-ID": clientId, Authorization: `Bearer ${bearer}` };

type Hook = {
  id: number;
  url: string;
  category: number;
  sub_category: number;
  active: boolean;
  created_at?: number;
};

async function list(): Promise<Hook[]> {
  const response = await fetch("https://api.igdb.com/v4/webhooks/", {
    headers,
  });
  if (!response.ok)
    throw new Error(`IGDB webhook list failed (${response.status})`);
  const rows = (await response.json()) as (Hook & { secret?: string })[];
  return rows.map(
    ({ id, url, category, sub_category, active, created_at }) => ({
      id,
      url,
      category,
      sub_category,
      active,
      created_at,
    }),
  );
}

async function routeReadiness() {
  try {
    const response = await fetch(
      `${site}/api/integrations/igdb/webhook?endpoint=games&operation=update`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "uloggd-webhook-check",
        },
        body: JSON.stringify({ id: 1 }),
      },
    );
    return response.status === 401
      ? "configured"
      : response.status === 503
        ? "secret_missing_in_production"
        : `unexpected_${response.status}`;
  } catch {
    return "unreachable";
  }
}

const hooks = await list();
const ours = (hook: Hook) =>
  hook.url.startsWith(`${site}/api/integrations/igdb/webhook`);
const describe = (hook: Hook) => {
  const url = new URL(hook.url);
  return {
    id: hook.id,
    endpoint: url.searchParams.get("endpoint"),
    operation: url.searchParams.get("operation"),
    method: SUB_CATEGORY[hook.sub_category] ?? hook.sub_category,
    active: hook.active,
    ours: ours(hook),
  };
};

if (command === "status") {
  console.log(
    JSON.stringify(
      {
        site,
        route: await routeReadiness(),
        secretConfiguredLocally: Boolean(secret && secret.length >= 24),
        registered: hooks.filter(ours).map(describe),
        foreign: hooks
          .filter((hook) => !ours(hook))
          .map((hook) => ({ id: hook.id, active: hook.active })),
        missing: ENDPOINTS.flatMap((endpoint) =>
          METHODS.filter(
            (method) =>
              !hooks.some((hook) => hook.url === wantedUrl(endpoint, method)),
          ).map((method) => `${endpoint}:${method}`),
        ),
      },
      null,
      2,
    ),
  );
} else if (command === "sync") {
  if (!secret || secret.length < 24)
    throw new Error("IGDB_WEBHOOK_SECRET missing or too short");
  const route = await routeReadiness();
  const plan = ENDPOINTS.flatMap((endpoint) =>
    METHODS.filter(
      (method) =>
        !hooks.some((hook) => hook.url === wantedUrl(endpoint, method)),
    ).map((method) => ({ endpoint, method })),
  );
  if (!apply) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          route,
          wouldRegister: plan.map((p) => `${p.endpoint}:${p.method}`),
        },
        null,
        2,
      ),
    );
  } else {
    if (route !== "configured")
      throw new Error(
        `The production route is not ready (${route}); set IGDB_WEBHOOK_SECRET there first`,
      );
    const created: unknown[] = [];
    for (const { endpoint, method } of plan) {
      const response = await fetch(
        `https://api.igdb.com/v4/${endpoint}/webhooks/`,
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            url: wantedUrl(endpoint, method),
            method,
            secret,
          }),
        },
      );
      if (!response.ok)
        throw new Error(
          `Registering ${endpoint}:${method} failed (${response.status})`,
        );
      const answer = (await response.json()) as Hook | Hook[];
      const hook = Array.isArray(answer) ? answer[0] : answer;
      created.push({ endpoint, method, id: hook?.id, active: hook?.active });
    }
    console.log(JSON.stringify({ registered: created }, null, 2));
  }
} else if (command === "test") {
  const entity = Number(
    process.argv
      .find((value) => value.startsWith("--entity="))
      ?.split("=")[1] ?? 1942,
  );
  const targets = hooks.filter(ours).map(describe);
  if (!apply) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          wouldTest: targets.map((t) => `${t.endpoint}:${t.operation}#${t.id}`),
          entity,
        },
        null,
        2,
      ),
    );
  } else {
    const results: unknown[] = [];
    for (const target of targets) {
      const response = await fetch(
        `https://api.igdb.com/v4/${target.endpoint}/webhooks/test/${target.id}?entityId=${entity}`,
        { method: "POST", headers },
      );
      results.push({
        id: target.id,
        endpoint: target.endpoint,
        operation: target.operation,
        status: response.status,
      });
    }
    console.log(JSON.stringify({ tested: results }, null, 2));
  }
} else {
  throw new Error(`Unknown command ${command}`);
}

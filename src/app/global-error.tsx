"use client";

import { useEffect, useSyncExternalStore } from "react";

const COPY = {
  "pt-BR": {
    code: "Erro",
    title: "O uloggd não conseguiu carregar",
    body: "Foi um problema do nosso lado. Recarregue a página; se continuar, volte em alguns minutos.",
    reload: "Recarregar",
    home: "Ir para o início",
    digest: "Código do erro",
  },
  en: {
    code: "Error",
    title: "uloggd could not load",
    body: "The problem was on our side. Reload the page; if it keeps happening, come back in a few minutes.",
    reload: "Reload",
    home: "Go home",
    digest: "Error code",
  },
  es: {
    code: "Error",
    title: "uloggd no pudo cargar",
    body: "El problema fue de nuestro lado. Recarga la página; si sigue pasando, vuelve en unos minutos.",
    reload: "Recargar",
    home: "Ir al inicio",
    digest: "Código del error",
  },
} as const;

/*
 * Self-contained because nothing else is: this replaces the whole document
 * when the root layout fails, so the site's stylesheet may never have loaded.
 * The same layout as the route error screen, in the same palette, light or
 * dark by the system setting.
 */
const STYLES = `
:root { color-scheme: light dark; --bg:#f4f4f6; --fg:#16161c; --dim:#4c4c57; --muted:#7c7c88;
  --line:rgb(24 27 35 / 12%); --hover:rgb(24 27 35 / 6%); --inset:rgb(24 27 35 / 5%); --brand:#5865f2; }
@media (prefers-color-scheme: dark) { :root { --bg:#0f0e11; --fg:#f4f2f6; --dim:#c9c5cf;
  --muted:#8d8894; --line:rgb(255 255 255 / 10%); --hover:rgb(255 255 255 / 6%); --inset:rgb(255 255 255 / 5%); } }
* { box-sizing: border-box; }
body { margin:0; min-height:100dvh; display:flex; align-items:center; background:var(--bg); color:var(--fg);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
main { width:min(560px,100%); margin:0 auto; padding:48px 24px; }
.code { margin:0 0 14px; color:var(--muted); opacity:.32; font-size:clamp(4rem,11vw,6.5rem); font-weight:700;
  letter-spacing:-.06em; line-height:.85; user-select:none; }
h1 { margin:0; font-size:clamp(1.5rem,3.4vw,2rem); font-weight:680; letter-spacing:-.035em; line-height:1.15; }
p.body { margin:12px 0 0; color:var(--dim); font-size:.9375rem; line-height:1.6; }
.actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:28px; }
.actions button, .actions a { display:inline-flex; align-items:center; height:44px; padding:0 18px;
  border-radius:10px; font:inherit; font-size:.8125rem; font-weight:640; text-decoration:none; cursor:pointer; }
.actions button { border:0; background:var(--brand); color:#fff; }
.actions button:hover { filter:brightness(1.08); }
.actions a { border:1px solid var(--line); color:var(--dim); }
.actions a:hover { background:var(--hover); color:var(--fg); }
.digest { margin:16px 0 0; color:var(--muted); font-size:.75rem; }
.digest code { padding:2px 6px; border-radius:5px; background:var(--inset); font-size:.6875rem; user-select:all; }
:focus-visible { outline:2px solid rgb(121 131 245 / 82%); outline-offset:3px; }
`;

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // The server render cannot know the path; Portuguese is what it would
  // have picked anyway, and the browser's own path decides after that.
  const lang = useSyncExternalStore(
    () => () => {},
    (): keyof typeof COPY => {
      const segment = window.location.pathname.split("/")[1];
      return segment === "en" || segment === "es" ? segment : "pt-BR";
    },
    (): keyof typeof COPY => "pt-BR",
  );
  useEffect(() => {
    void fetch("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Global error: ${String(error.message ?? error).slice(0, 460)}`,
        digest: error.digest,
        stack: error.stack?.slice(0, 4000),
        path:
          typeof window !== "undefined" ? window.location.pathname : undefined,
      }),
      keepalive: true,
    }).catch(() => undefined);
  }, [error]);
  const t = COPY[lang];

  return (
    <html lang={lang}>
      <head>
        <title>uloggd</title>
        <style>{STYLES}</style>
      </head>
      <body>
        <main>
          <p className="code" aria-hidden>
            {t.code}
          </p>
          <h1>{t.title}</h1>
          <p className="body">{t.body}</p>
          <div className="actions">
            <button type="button" onClick={() => window.location.reload()}>
              {t.reload}
            </button>
            {/* A plain anchor: the router may be what failed. */}
            <a href={`/${lang}`}>{t.home}</a>
          </div>
          {error.digest && (
            <p className="digest">
              {t.digest} <code>{error.digest}</code>
            </p>
          )}
        </main>
      </body>
    </html>
  );
}

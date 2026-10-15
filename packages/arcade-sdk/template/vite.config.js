import { defineConfig } from "vite";

// The headers the game should always be served with: only uloggd.com (and
// the game itself) may frame it.
const headers = {
  "Content-Security-Policy": "frame-ancestors https://uloggd.com 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export default defineConfig({
  server: {
    headers,
    // Testing through an HTTPS tunnel (README, "Test inside uloggd"): Vite
    // answers only the hosts it knows, so name the tunnel's, for example
    // allowedHosts: [".trycloudflare.com"],

    // `npm run dev:server` answers these; Vite forwards them, so the game
    // and its server share one origin, as in production.
    proxy: {
      "/session": "http://localhost:8787",
      "/uloggd-events": "http://localhost:8787",
    },
  },
  preview: { headers },
});

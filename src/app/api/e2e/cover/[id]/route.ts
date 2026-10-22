export const runtime = "nodejs";

/**
 * A fixture game's cover under the end-to-end harness (`e2eCoverUrl` and
 * `e2eCoverSvg` in `integrations/igdb/igdb-e2e.ts`): a gradient with the
 * game's number, so a shelf of fixtures reads as different games without a
 * file in `public/` or a request leaving the machine. Every other deployment
 * answers 404, as for anything under /api/e2e, and never loads the fixtures.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (process.env.ULOGGD_E2E !== "1")
    return new Response(null, { status: 404 });
  const { id } = await params;
  const { e2eCoverSvg } = await import("@/integrations/igdb/igdb-e2e");
  const svg = /^[1-9][0-9]{0,8}$/.test(id) ? e2eCoverSvg(Number(id)) : null;
  if (!svg) return new Response(null, { status: 404 });
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      // Opened on its own (the viewer's link to the original), an SVG is a
      // document of this origin; this one may run and load nothing.
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

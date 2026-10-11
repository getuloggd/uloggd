/**
 * The run a new session most likely belongs to, for the game page's "Jogando
 * agora" and its diary to open on.
 *
 * It used to be the first run in the list, which is the oldest: somebody on
 * their second playthrough logged every session of it into the first one
 * unless they remembered to switch. The order now:
 *
 *   1. A run its player marked "Em andamento" (status PLAYING): what they
 *      said beats anything worked out from their sessions. Among several,
 *      the one written to most recently, else the newest of them.
 *   2. The newest run while it has no sessions yet. Creating a run and then
 *      pressing play is how a replay starts.
 *   3. A run still going (sessions, none marking the finish), the one written
 *      to most recently.
 *   4. Otherwise the run written to most recently.
 *   5. Otherwise the newest run.
 *
 * "Most recently" is when the session was written, not the day it is about:
 * filling in last month's evening is still working on that run now.
 *
 * `runs` is in creation order, oldest first, the order the page lists them.
 * `status` is optional: a caller that does not have it gets rules 2 to 5.
 */
export function defaultJourneyId(
  runs: readonly { id: string; status?: string | null }[],
  sessions: readonly {
    journeyId: string | null;
    createdAt: string;
    marksFinish: boolean;
  }[],
): string | null {
  if (!runs.length) return null;
  // Compared as instants: a row from the server and one just saved by the
  // browser can spell the same moment differently ("+00:00" or "Z").
  const latest = new Map<string, number>();
  const finished = new Set<string>();
  for (const session of sessions) {
    if (!session.journeyId) continue;
    const written = Date.parse(session.createdAt) || 0;
    if (written >= (latest.get(session.journeyId) ?? -1))
      latest.set(session.journeyId, written);
    if (session.marksFinish) finished.add(session.journeyId);
  }
  // Newest first before sorting, so a tie goes to the later run; a run with
  // no sessions sorts after every run that has one.
  const byRecency = (list: readonly { id: string }[]) =>
    [...list]
      .reverse()
      .sort((a, b) => (latest.get(b.id) ?? -1) - (latest.get(a.id) ?? -1));

  const marked = runs.filter((run) => run.status === "PLAYING");
  if (marked.length) return byRecency(marked)[0].id;

  const newest = runs[runs.length - 1];
  if (!latest.has(newest.id)) return newest.id;
  const written = byRecency(runs.filter((run) => latest.has(run.id)));
  return (
    written.find((run) => !finished.has(run.id))?.id ??
    written[0]?.id ??
    newest.id
  );
}

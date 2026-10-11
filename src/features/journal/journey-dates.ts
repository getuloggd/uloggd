/**
 * When a run started and when it finished, by one rule wherever it is shown.
 *
 * A run can say it twice: the dates written on the run itself (its dialog on
 * the run's page), and the sessions marked "started here" or "finished here"
 * in the diary. The diary summary read only the marks and the run page read
 * only the run's dates, so the same run showed two different starts. The
 * order now, in both places:
 *
 *   1. The date written on the run, because somebody typed it on purpose.
 *   2. The session marked as the start, or the last one marked as the finish.
 *   3. For the start only, the first session: a run began when it was first
 *      played even if nobody said so. A finish is never guessed.
 */
export function journeyStartFinish(
  declared: { startedOn?: string | null; finishedOn?: string | null },
  sessions: readonly {
    start: string;
    marksStart: boolean;
    marksFinish: boolean;
  }[],
): { started: string | null; finished: string | null } {
  const ordered = [...sessions].sort((a, b) => a.start.localeCompare(b.start));
  const lastFinish = [...ordered]
    .reverse()
    .find((session) => session.marksFinish);
  return {
    started:
      declared.startedOn ||
      ordered.find((session) => session.marksStart)?.start ||
      ordered[0]?.start ||
      null,
    finished: declared.finishedOn || lastFinish?.start || null,
  };
}

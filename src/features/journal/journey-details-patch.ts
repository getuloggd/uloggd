/**
 * What the run dialog says about a run, as the form holds it: an empty string
 * is a box left empty, which for a run that had something there means "take
 * it away".
 */
export type JourneyDetailsFields = {
  status: string;
  startedOn: string;
  finishedOn: string;
  difficulty: string;
  progress: string;
  replay: boolean;
  mastered: boolean;
};

/** The details the dialog can empty, by the name the API takes in `clear`. */
export type JourneyClearable =
  "status" | "started_on" | "finished_on" | "difficulty" | "progress";

/**
 * The body of the PATCH that turns `before` into `after`.
 *
 * A field left out of the body stays as it was, which is what lets the dialog
 * save one change without restating the rest, and it is also why emptying a
 * box used to do nothing: the empty box was left out like an untouched one.
 * A box that held something and is now empty goes in `clear` instead, and a
 * field is never both set and cleared, which the database refuses.
 */
export function journeyDetailsBody(
  before: JourneyDetailsFields,
  after: JourneyDetailsFields,
) {
  const body: Record<string, string | boolean | JourneyClearable[]> = {};
  const clear: JourneyClearable[] = [];
  const fields: [JourneyClearable, string, string][] = [
    ["status", before.status, after.status],
    ["started_on", before.startedOn, after.startedOn],
    ["finished_on", before.finishedOn, after.finishedOn],
    ["difficulty", before.difficulty.trim(), after.difficulty.trim()],
    ["progress", before.progress.trim(), after.progress.trim()],
  ];
  for (const [field, was, now] of fields) {
    if (now) body[field] = now;
    else if (was) clear.push(field);
  }
  body.replay = after.replay;
  body.mastered = after.mastered;
  if (clear.length) body.clear = clear;
  return body;
}

/** A finish before the start, which the database would refuse. */
export function finishedBeforeStarted(
  fields: Pick<JourneyDetailsFields, "startedOn" | "finishedOn">,
) {
  return Boolean(
    fields.startedOn &&
    fields.finishedOn &&
    fields.finishedOn < fields.startedOn,
  );
}

/** Whether the form says anything the run does not, ignoring stray spaces. */
export function journeyDetailsChanged(
  before: JourneyDetailsFields,
  after: JourneyDetailsFields,
) {
  return (
    before.status !== after.status ||
    before.startedOn !== after.startedOn ||
    before.finishedOn !== after.finishedOn ||
    before.difficulty.trim() !== after.difficulty.trim() ||
    before.progress.trim() !== after.progress.trim() ||
    before.replay !== after.replay ||
    before.mastered !== after.mastered
  );
}

import assert from "node:assert/strict";
import test from "node:test";
import { trailingCall, type Timers } from "@/features/moderation/trailing-call";

/**
 * Stepping through the queue with j and k draws each case from its row at
 * once, and used to write each into the address too: a read of the whole
 * console per key repeat while j was held, every one but the last thrown
 * away. The write now waits until the stepping stops; a click writes at once.
 */

/** A clock the test moves by hand. */
function fakeTimers() {
  let clock = 0;
  let last = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    set: (run, wait) => {
      last += 1;
      due.set(last, { at: clock + wait, run });
      return last;
    },
    clear: (handle) => {
      due.delete(handle as number);
    },
  };
  function advance(ms: number) {
    clock += ms;
    const ready = [...due]
      .filter(([, timer]) => timer.at <= clock)
      .sort((a, b) => a[1].at - b[1].at);
    for (const [id, timer] of ready) {
      due.delete(id);
      timer.run();
    }
  }
  return { timers, advance, pending: () => due.size };
}

const WAIT = 250;

test("holding j writes the address once, for the case it stops on", () => {
  const { timers, advance, pending } = fakeTimers();
  const written: (string | null)[] = [];
  const writer = trailingCall<string | null>(
    WAIT,
    (key) => written.push(key),
    timers,
  );
  // A key repeat every 30 ms over ten rows.
  for (let row = 0; row < 10; row++) {
    writer.schedule(`case-${row}`);
    advance(30);
  }
  assert.deepEqual(written, []);
  assert.equal(writer.waiting(), true);
  // Only one timer is ever waiting.
  assert.equal(pending(), 1);
  advance(WAIT);
  assert.deepEqual(written, ["case-9"]);
  assert.equal(writer.waiting(), false);
  assert.equal(pending(), 0);
  // Steps slower than the wait each write.
  writer.schedule("a");
  advance(WAIT + 50);
  writer.schedule("b");
  advance(WAIT + 50);
  assert.deepEqual(written, ["case-9", "a", "b"]);
});

test("a click writes at once and drops a step still waiting", () => {
  const { timers, advance } = fakeTimers();
  const written: (string | null)[] = [];
  const writer = trailingCall<string | null>(
    WAIT,
    (key) => written.push(key),
    timers,
  );
  writer.schedule("stepped");
  writer.now("clicked");
  assert.deepEqual(written, ["clicked"]);
  assert.equal(writer.waiting(), false);
  advance(WAIT * 4);
  assert.deepEqual(written, ["clicked"]);
  // Closing the case (null) is written like any other.
  writer.schedule(null);
  advance(WAIT);
  assert.deepEqual(written, ["clicked", null]);
});

test("a step another navigation carried is never written after it", () => {
  const { timers, advance } = fakeTimers();
  const written: (string | null)[] = [];
  const writer = trailingCall<string | null>(
    WAIT,
    (key) => written.push(key),
    timers,
  );
  writer.schedule("stepped");
  // A tab clicked meanwhile carries the step in its own address.
  assert.equal(writer.waiting(), true);
  writer.cancel();
  advance(WAIT * 4);
  assert.deepEqual(written, []);
  // Cancelling with nothing waiting does nothing.
  writer.cancel();
  assert.equal(writer.waiting(), false);
});

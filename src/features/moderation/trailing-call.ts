/**
 * A call made once its value has stopped changing for `wait` ms: the last
 * value wins, and the ones before it are never made.
 *
 * Stepping through the queue with j and k draws each case at once, from its
 * row; writing each into the address read the whole console again per row,
 * a read per key repeat while j was held, every one but the last thrown
 * away. The address is written once the stepping stops. A click writes at
 * once (`now`), dropping a step still waiting.
 *
 * A plain module, with the clock injectable, so the timing can be tested.
 */
export type Timers = {
  set: (run: () => void, wait: number) => unknown;
  clear: (handle: unknown) => void;
};

const browserTimers: Timers = {
  set: (run, wait) => setTimeout(run, wait),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function trailingCall<T>(
  wait: number,
  run: (value: T) => void,
  timers: Timers = browserTimers,
) {
  let handle: unknown = null;
  let value: T;
  function cancel() {
    if (handle !== null) timers.clear(handle);
    handle = null;
  }
  return {
    /** Makes the call with this value once nothing newer comes for `wait`. */
    schedule(next: T) {
      value = next;
      cancel();
      handle = timers.set(() => {
        handle = null;
        run(value);
      }, wait);
    },
    /** Makes the call now, dropping one still waiting. */
    now(next: T) {
      cancel();
      run(next);
    },
    /** Drops a call still waiting. */
    cancel,
    /** Whether a call is waiting. */
    waiting() {
      return handle !== null;
    },
  };
}

/**
 * A value the editor's extensions read when they run, set by the component
 * after each render. An editor is made once, with its extensions' options
 * (the limit, what Ctrl+K opens, where Enter sends), so the options read
 * through one of these rather than holding a value, and a ref read inside
 * them would be a ref handed to code made during render.
 */
export type Holder<T> = { get: () => T; set: (next: T) => void };

export function createHolder<T>(initial: T): Holder<T> {
  let value = initial;
  return {
    get: () => value,
    set: (next) => {
      value = next;
    },
  };
}

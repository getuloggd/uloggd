import type { IgdbPriority } from "./igdb-gate";
export function createIgdbClient(options?: { limit?: number }): {
  acquire(priority?: IgdbPriority): Promise<() => void>;
  hold(ms: number): void;
};

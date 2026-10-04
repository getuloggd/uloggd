export type IgdbLease = { at: number; release: () => void };
export type IgdbPriority = "foreground" | "background";
export function createIgdbGate(options?: {
  limit?: number;
  windowMs?: number;
  concurrency?: number;
  maxQueue?: number;
  maxWaitMs?: number;
  maxLeaseMs?: number;
  backgroundLimit?: number;
  backgroundQueue?: number;
  backgroundWaitMs?: number;
  now?: () => number;
}): {
  acquire: (key: string, priority?: IgdbPriority) => Promise<IgdbLease>;
  release: (key: string) => void;
  cancel: (key: string) => void;
  cancelOwner: (prefix: string, includeActive?: boolean) => void;
  hold: (ms: number) => void;
};

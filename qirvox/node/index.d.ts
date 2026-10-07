/** A searchable document, as the engine indexes it (qirvox-core document.rs). */
export interface QirvoxDocument {
  id: string;
  kind: string;
  /** Searchable text; the first is the document's own title. */
  fields: { name: string; text: string }[];
  aliases?: string[];
  rank?: {
    /** Trust before any text matches, 0 to 1. */
    prior?: number;
    visibility?: "normal" | "fallback" | "exact_only";
  };
}

export interface SearchInput {
  limit?: number;
  offset?: number;
  kinds?: string[];
  explain?: boolean;
}

export interface SearchOutput {
  hits: { id: string; score: number; explain?: string }[];
  total: number;
  candidates: number;
}

export interface StatsOutput {
  documents: number;
  terms: number;
  deadRatio: number;
  heapBytes: number;
}

export declare class Engine {
  /** Opens a snapshot written by `save` or `qirvox build`. */
  static open(path: string): Engine;
  /** Builds from documents, one JSON object per line. */
  static fromDocumentsFile(path: string): Engine;
  search(query: string, input?: SearchInput | null): SearchOutput;
  /** The same search on libuv's thread pool. */
  searchAsync(query: string, input?: SearchInput | null): Promise<SearchOutput>;
  upsert(documents: QirvoxDocument[]): void;
  remove(ids: string[]): number;
  /** Writes a snapshot; returns its size in bytes. */
  save(path: string): number;
  stats(): StatsOutput;
}

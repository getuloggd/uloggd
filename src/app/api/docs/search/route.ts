import { createFromSource } from "fumadocs-core/search/server";
import { source } from "@/features/docs/source";

/**
 * The developer docs' search (Ctrl K in their header): an index of every
 * page in every language, built from the same source the pages are, and
 * answered here. fumadocs' default tokenizer handles Portuguese, English and
 * Spanish without per-language setup.
 */
export const { GET } = createFromSource(source);

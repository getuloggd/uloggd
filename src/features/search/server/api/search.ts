import "server-only";
import { containsPattern } from "./contains-pattern";

/**
 * A `q` turned into something safe to hand `ilike`, its own wildcards escaped
 * (see `containsPattern`). Absent or empty comes back null, which every query
 * here reads as "no filter" rather than as "match nothing".
 */
export function searchTerm(request: Request) {
  const raw = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!raw) return null;
  return containsPattern(raw.slice(0, 60));
}

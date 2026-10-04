/** Public upstream document. No holdings, profile fields or binary media. */
export type CatalogDocument = {
  id: number;
  name: string;
  slug: string;
  alternative_names?: { name: string }[];
  summary?: string;
  storyline?: string;
  category?: number;
  status?: number;
  game_type?: number | { id: number; type: string };
  first_release_date?: number;
  rating?: number;
  rating_count?: number;
  total_rating?: number;
  total_rating_count?: number;
  hypes?: number;
  cover?: { image_id: string };
  artworks?: { image_id: string }[];
  genres?: { id: number; name: string }[];
  platforms?: { id: number; name: string }[];
  themes?: { id: number; name: string }[];
  game_modes?: { id: number; name: string }[];
  player_perspectives?: { id: number; name: string }[];
  game_engines?: { id: number; name: string }[];
  involved_companies?: {
    developer?: boolean;
    publisher?: boolean;
    company?: { id: number; name: string; slug?: string };
  }[];
  updated_at?: number;
  checksum?: string;
  [field: string]: unknown;
};

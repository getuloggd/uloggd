/**
 * The permissions an app can hold, by resource, as the portal shows them.
 * The database holds the same list as a constraint (0114_developer_apps and
 * api_keys_scopes_known), so a scope missing here can never be granted, and
 * one listed here that the database lacks is refused there.
 */
export type ScopeResource = {
  id: string;
  label: [pt: string, en: string, es: string];
  read: boolean;
  write: boolean;
};

export const SCOPE_RESOURCES: ScopeResource[] = [
  {
    id: "catalog",
    label: ["Catálogo", "Catalogue", "Catálogo"],
    read: true,
    write: false,
  },
  {
    id: "profile",
    label: ["Perfil", "Profile", "Perfil"],
    read: true,
    write: true,
  },
  {
    id: "library",
    label: ["Biblioteca", "Library", "Biblioteca"],
    read: true,
    write: true,
  },
  {
    id: "reviews",
    label: ["Avaliações", "Reviews", "Reseñas"],
    read: true,
    write: true,
  },
  {
    id: "journal",
    label: ["Diário", "Journal", "Diario"],
    read: true,
    write: true,
  },
  {
    id: "lists",
    label: ["Listas", "Lists", "Listas"],
    read: true,
    write: true,
  },
  {
    // The Galeria, shots and clips; the scope keeps its stored id.
    id: "screenshots",
    label: ["Galeria", "Gallery", "Galería"],
    read: true,
    write: true,
  },
  {
    id: "social",
    label: ["Social", "Social", "Social"],
    read: true,
    write: true,
  },
  {
    id: "comments",
    label: ["Comentários", "Comments", "Comentarios"],
    read: true,
    write: true,
  },
  // Liking has nothing to read that a key does not already get elsewhere.
  {
    id: "likes",
    label: ["Curtidas", "Likes", "Me gusta"],
    read: false,
    write: true,
  },
];

export const KNOWN_SCOPES = new Set(
  SCOPE_RESOURCES.flatMap((resource) => [
    ...(resource.read ? [`${resource.id}.read`] : []),
    ...(resource.write ? [`${resource.id}.write`] : []),
  ]),
);

/** How many apps an account can have (the database enforces it). */
export const APP_LIMIT = 10;

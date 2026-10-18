"use client";

import Image from "next/image";
import { avatarInitial } from "@/features/profile/avatar";
import { formatRating } from "@/features/reviews/review-rating";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  CloudDownload,
  DatabaseZap,
  Download,
  ExternalLink,
  Gamepad2,
  LoaderCircle,
  RotateCcw,
  SearchCheck,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import { statusPillClass } from "@/components/ui/status-pill";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import { useSettingsTabDirty } from "./settings-tab-state";
import {
  SettingsCard,
  settingsButtonClass,
  settingsPrimaryButtonClass,
} from "./settings-card";
import { settingsLabelClass, settingsNoticeClass } from "./settings-parts";

type ImportStatus = "WISHLIST" | "BACKLOG" | "PLAYING" | "COMPLETED";

type PreviewGame = {
  id: number;
  name: string;
  slug: string;
  coverUrl: string;
  releaseYear: number | null;
  alreadySaved: boolean;
  status: ImportStatus;
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  personalRating: number | null;
};

type Preview = {
  importId: string;
  sourceUsername: string;
  sourceDisplayName: string;
  sourceAvatarUrl: string | null;
  sourcePageCount: number;
  discoveredCount: number;
  validatedCount: number;
  existingCount: number;
  readyCount: number;
  readyRatedCount: number;
  skippedCount: number;
  games: PreviewGame[];
  previewedCount: number;
  expiresAt: string;
};

type ImportResult = {
  sourceCount: number;
  validatedCount: number;
  importedCount: number;
  existingCount: number;
};

type ImportErrorState = {
  title: string;
  message: string;
  reference?: string;
};

class ImportRequestError extends Error {
  constructor(
    code: string,
    public readonly reference?: string,
  ) {
    super(code);
    this.name = "ImportRequestError";
  }
}

function BackloggdAvatar({ src, name }: { src: string | null; name: string }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return (
    <span
      className="grid size-12 flex-none place-items-center overflow-hidden rounded-full bg-raised text-15 font-[650] text-dim outline-1 -outline-offset-1 outline-line-strong"
      aria-hidden
    >
      {src && failedSource !== src ? (
        // A size of its own: a picture from another site may not be square.
        <Image
          src={src}
          width={48}
          height={48}
          alt=""
          unoptimized
          className="size-full object-cover"
          onError={() => setFailedSource(src)}
        />
      ) : (
        avatarInitial(name)
      )}
    </span>
  );
}

function fallbackErrorCode(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "request_blocked";
  if (status === 429) return "rate_limited";
  if (status === 502) return "gateway_error";
  if (status === 503) return "service_unavailable";
  if (status === 504) return "source_timeout";
  return "request_failed";
}

async function readImportResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: { error?: string; reference?: string } | null = null;
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        payload = parsed as { error?: string; reference?: string };
    } catch {
      payload = null;
    }
  }
  const reference =
    payload?.reference ??
    response.headers.get("X-Import-Reference") ??
    undefined;
  if (!response.ok || payload?.error)
    throw new ImportRequestError(
      payload?.error ?? fallbackErrorCode(response.status),
      reference,
    );
  if (!payload) throw new ImportRequestError("invalid_response", reference);
  return payload as T;
}

function errorCopy(lang: UiLang, code: string, reference?: string) {
  const titles: Record<string, [string, string, string]> = {
    partner_access_required: [
      "Verificação do Backloggd não concluída",
      "Backloggd verification could not finish",
      "No se completó la verificación de Backloggd",
    ],
    source_timeout: [
      "Backloggd demorou para responder",
      "Backloggd took too long to respond",
      "Backloggd tardó demasiado en responder",
    ],
    request_blocked: [
      "Solicitação bloqueada",
      "Request blocked",
      "Solicitud bloqueada",
    ],
    rate_limited: [
      "Limite temporário atingido",
      "Temporary limit reached",
      "Límite temporal alcanzado",
    ],
  };
  const messages: Record<string, [string, string, string]> = {
    invalid_profile: [
      "Informe um usuário ou link público válido do Backloggd.",
      "Enter a valid public Backloggd username or profile link.",
      "Introduce un usuario o enlace público válido de Backloggd.",
    ],
    profile_not_found: [
      "Esse perfil não foi encontrado no Backloggd.",
      "That Backloggd profile could not be found.",
      "No se encontró ese perfil de Backloggd.",
    ],
    profile_private: [
      "A coleção precisa estar pública durante a validação.",
      "The collection must be public while it is validated.",
      "La colección debe ser pública durante la validación.",
    ],
    partner_access_required: [
      "O desafio de acesso mudou ou ultrapassou os limites seguros da importação. Tente novamente; nenhum dado foi importado.",
      "The access challenge changed or exceeded the import safety limits. Try again; no data was imported.",
      "El desafío de acceso cambió o superó los límites seguros de importación. Inténtalo de nuevo; no se importó ningún dato.",
    ],
    source_too_large: [
      "A coleção ultrapassou o limite seguro desta importação.",
      "The collection exceeded this import's safety limit.",
      "La colección superó el límite seguro de esta importación.",
    ],
    rate_limited: [
      "Você já iniciou três conferências recentes. Aguarde alguns minutos.",
      "You already started three recent checks. Wait a few minutes.",
      "Ya iniciaste tres comprobaciones recientes. Espera unos minutos.",
    ],
    source_timeout: [
      "A coleção não respondeu dentro do limite seguro. Aguarde um instante e tente novamente.",
      "The collection did not respond within the safe time limit. Wait a moment and try again.",
      "La colección no respondió dentro del límite seguro. Espera un momento e inténtalo de nuevo.",
    ],
    source_unavailable: [
      "O Backloggd respondeu com uma indisponibilidade temporária. Nenhum dado foi importado.",
      "Backloggd returned a temporary availability error. No data was imported.",
      "Backloggd devolvió un error temporal de disponibilidad. No se importó ningún dato.",
    ],
    invalid_source: [
      "A resposta do Backloggd não correspondeu a uma coleção pública válida.",
      "The Backloggd response did not match a valid public collection.",
      "La respuesta de Backloggd no correspondió a una colección pública válida.",
    ],
    catalog_unavailable: [
      "A coleção foi lida, mas o catálogo não pôde validá-la agora. Tente novamente em alguns minutos.",
      "The collection was read, but the catalog could not validate it right now. Try again in a few minutes.",
      "La colección fue leída, pero el catálogo no pudo validarla ahora. Inténtalo de nuevo en unos minutos.",
    ],
    partner_configuration_invalid: [
      "A credencial de parceria está incompleta no servidor. A equipe já pode localizar esta tentativa pela referência abaixo.",
      "The partner credential is incomplete on the server. The team can locate this attempt using the reference below.",
      "La credencial de socio está incompleta en el servidor. El equipo puede localizar este intento con la referencia siguiente.",
    ],
    request_blocked: [
      "A proteção de acesso do ambiente interrompeu a solicitação. Recarregue a página e tente novamente.",
      "The environment's access protection interrupted the request. Reload the page and try again.",
      "La protección de acceso del entorno interrumpió la solicitud. Recarga la página e inténtalo de nuevo.",
    ],
    unauthorized: [
      "Sua sessão expirou. Entre novamente antes de iniciar a importação.",
      "Your session expired. Sign in again before starting the import.",
      "Tu sesión caducó. Inicia sesión de nuevo antes de importar.",
    ],
    gateway_error: [
      "Um serviço externo interrompeu a conferência. Tente novamente em alguns minutos.",
      "An external service interrupted the check. Try again in a few minutes.",
      "Un servicio externo interrumpió la comprobación. Inténtalo de nuevo en unos minutos.",
    ],
    service_unavailable: [
      "A importação está temporariamente indisponível. Tente novamente em alguns minutos.",
      "Import is temporarily unavailable. Try again in a few minutes.",
      "La importación no está disponible temporalmente. Inténtalo de nuevo en unos minutos.",
    ],
    preview_expired: [
      "A prévia expirou. Valide o perfil novamente antes de importar.",
      "The preview expired. Validate the profile again before importing.",
      "La vista previa caducó. Valida el perfil de nuevo antes de importar.",
    ],
    import_not_found: [
      "Essa prévia não existe mais ou pertence a outra sessão. Valide o perfil novamente.",
      "This preview no longer exists or belongs to another session. Validate the profile again.",
      "Esta vista previa ya no existe o pertenece a otra sesión. Valida el perfil de nuevo.",
    ],
    import_unavailable: [
      "Essa prévia não está mais disponível para confirmação. Inicie uma nova conferência.",
      "This preview is no longer available for confirmation. Start a new check.",
      "Esta vista previa ya no está disponible para confirmar. Inicia una nueva comprobación.",
    ],
    import_failed: [
      "A biblioteca não pôde salvar a prévia. Nenhum jogo foi adicionado; tente novamente.",
      "The library could not save the preview. No games were added; try again.",
      "La biblioteca no pudo guardar la vista previa. No se añadió ningún juego; inténtalo de nuevo.",
    ],
  };
  const title = titles[code] ?? [
    "Não foi possível conferir",
    "The check could not be completed",
    "No se pudo completar la comprobación",
  ];
  const message = messages[code] ?? [
    "Não foi possível concluir a conferência agora. Tente novamente mais tarde.",
    "The check could not be completed right now. Try again later.",
    "No se pudo completar la comprobación. Inténtalo de nuevo más tarde.",
  ];
  return {
    title: tri(lang, ...title),
    message: tri(lang, ...message),
    reference,
  };
}

function gameCount(lang: UiLang, count: number) {
  return tri(
    lang,
    `${count} ${count === 1 ? "jogo" : "jogos"}`,
    `${count} ${count === 1 ? "game" : "games"}`,
    `${count} ${count === 1 ? "juego" : "juegos"}`,
  );
}

function gameCategories(lang: UiLang, game: PreviewGame) {
  const t = uiText(lang);
  const categories: string[] = [];
  if (game.status === "COMPLETED")
    categories.push(tri(lang, "Jogado", "Played", "Jugado"));
  if (game.playing) categories.push(t.playing);
  if (game.backlog) categories.push("Backlog");
  if (game.wishlist)
    categories.push(tri(lang, "Desejos", "Wishlist", "Deseos"));
  return categories;
}

function personalRating(lang: UiLang, rating: number) {
  return `${formatRating(rating, "stars_5", lang)} ★`;
}

export function BackloggdImportSettings({
  lang,
  username,
}: {
  lang: UiLang;
  username: string;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [profile, setProfile] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, setPending] = useState<"preview" | "commit" | null>(null);
  const [error, setError] = useState<ImportErrorState | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const profileIsUrl = /^https?:\/\//i.test(profile.trim());
  // A check running or a preview not yet imported is work the tab holds.
  useSettingsTabDirty(pending !== null || preview !== null);

  async function validateProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending("preview");
    setError(null);
    setPreview(null);
    setResult(null);
    setConfirmOpen(false);
    try {
      const response = await viewerFetch("/api/imports/backloggd/preview", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      });
      const payload = await readImportResponse<Preview>(response);
      setPreview(payload);
    } catch (requestError) {
      const code =
        requestError instanceof Error ? requestError.message : "preview_failed";
      const reference =
        requestError instanceof ImportRequestError
          ? requestError.reference
          : undefined;
      setError(errorCopy(lang, code, reference));
    } finally {
      setPending(null);
    }
  }

  async function commitImport() {
    if (!preview || pending || preview.readyCount <= 0) return;
    setPending("commit");
    setError(null);
    try {
      const response = await viewerFetch("/api/imports/backloggd/commit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importId: preview.importId }),
      });
      const payload = await readImportResponse<ImportResult>(response);
      requestXpRefresh();
      setResult(payload);
      setPreview(null);
      setConfirmOpen(false);
      router.refresh();
    } catch (requestError) {
      const code =
        requestError instanceof Error ? requestError.message : "import_failed";
      const reference =
        requestError instanceof ImportRequestError
          ? requestError.reference
          : undefined;
      setError(errorCopy(lang, code, reference));
      setConfirmOpen(false);
    } finally {
      setPending(null);
    }
  }

  function reset() {
    setPreview(null);
    setResult(null);
    setError(null);
    setProfile("");
    setConfirmOpen(false);
  }

  return (
    // The card every other tab uses: the icon tile, the bold title, a divider
    // and the controls below. This one was the last card on its own look,
    // with no tile and black inset boxes.
    <SettingsCard
      id="backloggd-import-title"
      icon={CloudDownload}
      title={tri(
        lang,
        "Trazer jogos do Backloggd",
        "Bring games from Backloggd",
        "Traer juegos de Backloggd",
      )}
      description={tri(
        lang,
        "Confira uma coleção pública, valide os jogos no catálogo da IGDB e escolha quando adicionar os resultados.",
        "Check a public collection, validate its games against the IGDB catalog, and choose when to add the results.",
        "Comprueba una colección pública, valida sus juegos con el catálogo de IGDB y elige cuándo añadirlos.",
      )}
    >
      {/* A check can take a minute and the preview lives only here, so
          leaving the page while one is running or waiting to be confirmed
          asks first. */}
      <UnsavedChangesGuard
        lang={lang}
        dirty={pending !== null || preview !== null}
        message={tri(
          lang,
          "A conferência do Backloggd ainda não foi importada. Se sair agora, vai precisar validar o perfil de novo.",
          "The Backloggd check has not been imported yet. If you leave now, you will need to validate the profile again.",
          "La comprobación de Backloggd todavía no se importó. Si sales ahora, tendrás que validar el perfil de nuevo.",
        )}
      />

      {!preview && !result && (
        <>
          <form className="grid min-w-0 gap-2" onSubmit={validateProfile}>
            <label htmlFor="backloggd-profile" className={settingsLabelClass}>
              {tri(
                lang,
                "Usuário ou link público",
                "Public username or link",
                "Usuario o enlace público",
              )}
            </label>
            {/* The field and its button side by side from 621px, the button
                under the field on a phone, as two-factor setup lays out its
                password and "Adicionar autenticador". */}
            <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="flex h-11 min-w-0 items-center rounded-8 border border-field bg-(--field-fill) px-3 transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand has-[input:disabled]:bg-inset">
                {!profileIsUrl && (
                  <span
                    className="flex-none text-13 text-muted max-[480px]:hidden"
                    aria-hidden
                  >
                    backloggd.com/u/
                  </span>
                )}
                <input
                  id="backloggd-profile"
                  name="backloggd-profile"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={200}
                  value={profile}
                  onChange={(event) => {
                    setProfile(event.target.value);
                    setError(null);
                  }}
                  placeholder={tri(
                    lang,
                    "seu-usuario",
                    "your-username",
                    "tu-usuario",
                  )}
                  disabled={pending !== null}
                  className="h-full min-w-0 flex-1 border-0 bg-transparent text-13 text-fg outline-none placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
              <button
                type="submit"
                className={cn(settingsPrimaryButtonClass, "min-h-11")}
                data-ui
                disabled={pending !== null || !profile.trim()}
              >
                {pending === "preview" ? (
                  <LoaderCircle className="spin" size={16} aria-hidden />
                ) : (
                  <SearchCheck size={16} aria-hidden />
                )}
                {pending === "preview"
                  ? tri(lang, "Conferindo…", "Checking…", "Comprobando…")
                  : tri(
                      lang,
                      "Validar jogos",
                      "Validate games",
                      "Validar juegos",
                    )}
              </button>
            </div>
            <p className="m-0 text-11 leading-normal text-muted">
              {tri(
                lang,
                "Não informe senha nem cookie. A coleta usa somente a página pública de jogos.",
                "Do not enter a password or cookie. Collection uses only the public games page.",
                "No introduzcas contraseña ni cookie. Solo se usa la página pública de juegos.",
              )}
            </p>
          </form>

          <ul className="m-0 grid list-none gap-2 p-0 md:grid-cols-3">
            {(
              [
                [
                  Gamepad2,
                  tri(lang, "Somente jogos", "Games only", "Solo juegos"),
                  tri(
                    lang,
                    "Categorias e nota pessoal vêm junto; avaliações e diário, não.",
                    "Categories and personal rating come along; reviews and journal do not.",
                    "Categorías y nota personal vienen incluidas; reseñas y diario, no.",
                  ),
                ],
                [
                  DatabaseZap,
                  tri(
                    lang,
                    "Só correspondências exatas",
                    "Exact matches only",
                    "Solo coincidencias exactas",
                  ),
                  tri(
                    lang,
                    "Jogo que não bate com certeza no catálogo da IGDB fica de fora.",
                    "A game that does not match the IGDB catalogue with certainty is left out.",
                    "El juego que no coincide con certeza en el catálogo de IGDB queda fuera.",
                  ),
                ],
                [
                  ShieldCheck,
                  tri(
                    lang,
                    "Prévia primeiro",
                    "Preview first",
                    "Vista previa primero",
                  ),
                  tri(
                    lang,
                    "Nada é salvo sem confirmação.",
                    "Nothing is saved without confirmation.",
                    "Nada se guarda sin confirmación.",
                  ),
                ],
              ] as const
            ).map(([Icon, title, detail]) => (
              <li
                key={title}
                className="flex min-w-0 items-start gap-3 rounded-9 border border-edge bg-raised px-3.5 py-3"
              >
                <Icon
                  size={16}
                  aria-hidden
                  className="mt-px flex-none text-dim"
                />
                <span className="grid min-w-0 gap-0.5">
                  <strong className="text-12 font-[620] text-fg">
                    {title}
                  </strong>
                  <small className="text-11 leading-[1.45] text-muted">
                    {detail}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {pending === "preview" && (
        <p
          className="m-0 flex items-start gap-2 text-11 leading-normal text-dim"
          role="status"
        >
          <LoaderCircle
            className="spin mt-px flex-none"
            size={14}
            aria-hidden
          />
          {tri(
            lang,
            "Lendo as páginas do Backloggd e conferindo cada jogo na IGDB. Coleções grandes levam até um minuto.",
            "Reading the Backloggd pages and checking each game against IGDB. Large collections take up to a minute.",
            "Leyendo las páginas de Backloggd y comprobando cada juego en IGDB. Las colecciones grandes tardan hasta un minuto.",
          )}
        </p>
      )}
      {pending === "preview" && (
        // The preview's own shapes: the profile, the four numbers, game rows.
        <div className="grid min-w-0 gap-2 md:grid-cols-2" aria-hidden>
          <div className="col-span-full grid grid-cols-[48px_minmax(0,1fr)] items-center gap-3 border-t border-line pt-4">
            <span className="skeleton-block size-12 rounded-full" />
            <span className="grid gap-1.75">
              <span className="skeleton-block h-3.25 w-[min(190px,52%)]" />
              <span className="skeleton-block h-2.25 w-[min(260px,72%)]" />
            </span>
          </div>
          <div className="col-span-full grid grid-cols-2 gap-px overflow-hidden rounded-9 border border-edge bg-line sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <span className="skeleton-block h-15 rounded-none" key={index} />
            ))}
          </div>
          {Array.from({ length: 4 }, (_, index) => (
            <span
              key={index}
              className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-2.25 rounded-8 border border-edge bg-raised px-2 py-1.75"
            >
              <span className="skeleton-block h-14.75 w-11 rounded-6" />
              <span className="grid gap-2">
                <span className="skeleton-block h-2.75 w-[76%]" />
                <span className="skeleton-block h-2.25 w-[34%]" />
              </span>
            </span>
          ))}
        </div>
      )}

      {preview && (
        <div className="grid min-w-0 gap-3">
          <div className="flex min-w-0 flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="grid min-w-0 grid-cols-[48px_minmax(0,1fr)] items-center gap-3">
              <BackloggdAvatar
                key={preview.sourceAvatarUrl ?? preview.sourceUsername}
                src={preview.sourceAvatarUrl}
                name={preview.sourceDisplayName}
              />
              <div className="min-w-0">
                <small className="block text-10 font-[680] tracking-[0.09em] text-muted uppercase">
                  {tri(
                    lang,
                    "Prévia validada",
                    "Validated preview",
                    "Vista validada",
                  )}
                </small>
                <h3 className="m-0 mt-1 truncate text-16 font-[640] tracking-[-0.025em] text-fg">
                  {preview.sourceDisplayName}
                </h3>
                <span className="mt-0.5 block truncate text-11 text-muted tabular-nums">
                  @{preview.sourceUsername} · {preview.sourcePageCount}{" "}
                  {tri(
                    lang,
                    preview.sourcePageCount === 1
                      ? "página conferida"
                      : "páginas conferidas",
                    preview.sourcePageCount === 1
                      ? "page checked"
                      : "pages checked",
                    preview.sourcePageCount === 1
                      ? "página comprobada"
                      : "páginas comprobadas",
                  )}
                </span>
                <p className="m-0 mt-1 max-w-140 text-11 leading-normal text-pretty text-muted">
                  {tri(
                    lang,
                    "Cada jogo novo mantém suas categorias e sua nota pessoal do Backloggd. O que já existe permanece intacto.",
                    "Each new game keeps its Backloggd categories and personal rating. Existing records remain untouched.",
                    "Cada juego nuevo conserva sus categorías y su nota personal de Backloggd. Lo existente permanece intacto.",
                  )}
                </p>
              </div>
            </div>
            <a
              href={`https://backloggd.com/u/${encodeURIComponent(preview.sourceUsername)}/games/`}
              target="_blank"
              rel="noreferrer"
              className={cn(settingsButtonClass, "self-start")}
              data-ui
            >
              Backloggd <ExternalLink size={13} aria-hidden />
            </a>
          </div>

          <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-9 border border-edge bg-line sm:grid-cols-4">
            {(
              [
                [
                  tri(lang, "Encontrados", "Found", "Encontrados"),
                  preview.discoveredCount,
                  "text-fg",
                ],
                [
                  tri(lang, "Validados", "Validated", "Validados"),
                  preview.validatedCount,
                  "text-success",
                ],
                [
                  tri(lang, "Já salvos", "Already saved", "Ya guardados"),
                  preview.existingCount,
                  "text-fg",
                ],
                [
                  tri(lang, "Ignorados", "Skipped", "Omitidos"),
                  preview.skippedCount,
                  preview.skippedCount > 0 ? "text-danger" : "text-fg",
                ],
              ] as const
            ).map(([label, value, tone]) => (
              <div key={label} className="min-w-0 bg-raised px-3 py-2.75">
                <dt className="truncate text-10 text-muted">{label}</dt>
                <dd
                  className={cn(
                    "m-0 mt-0.75 text-17 font-[650] tabular-nums",
                    tone,
                  )}
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          {preview.games.length > 0 ? (
            <ul className="m-0 grid max-h-98 list-none gap-1.75 overflow-y-auto overscroll-contain p-0 pr-0.75 md:grid-cols-2">
              {preview.games.map((game) => (
                <li
                  key={game.id}
                  className={cn(
                    "grid min-h-18.5 min-w-0 grid-cols-[44px_minmax(0,1fr)] items-center gap-x-2.25 gap-y-1 rounded-8 border border-edge px-2 py-1.75 min-[481px]:grid-cols-[44px_minmax(0,1fr)_auto]",
                    game.alreadySaved ? "bg-panel" : "bg-raised",
                  )}
                >
                  <span className="relative block aspect-[3/4] w-11 overflow-hidden rounded-6 bg-inset outline-1 -outline-offset-1 outline-line-strong max-[480px]:row-span-2">
                    <Image
                      src={game.coverUrl}
                      alt=""
                      fill
                      sizes="44px"
                      draggable={false}
                      className="object-cover"
                    />
                  </span>
                  <div className="min-w-0">
                    <strong className="block truncate text-12 font-semibold text-fg">
                      {game.name}
                    </strong>
                    <small className="mt-0.75 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-10 text-muted tabular-nums">
                      {[
                        <span key="year">
                          {game.releaseYear ??
                            tri(lang, "Sem ano", "No year", "Sin año")}
                        </span>,
                        ...gameCategories(lang, game).map((category) => (
                          <span key={category} className="text-dim">
                            {category}
                          </span>
                        )),
                        ...(game.personalRating !== null
                          ? [
                              <span key="rating" className="text-gold">
                                {personalRating(lang, game.personalRating)}
                              </span>,
                            ]
                          : []),
                      ].flatMap((part, index) =>
                        index === 0
                          ? [part]
                          : [
                              <span
                                key={`dot-${index}`}
                                aria-hidden
                                className="text-line-strong"
                              >
                                ·
                              </span>,
                              part,
                            ],
                      )}
                    </small>
                  </div>
                  <span
                    className={cn(
                      statusPillClass({
                        tone: game.alreadySaved ? "neutral" : "brand",
                      }),
                      "max-[480px]:col-start-2 max-[480px]:justify-self-start",
                    )}
                  >
                    {game.alreadySaved ? (
                      <>
                        <Check size={12} aria-hidden />
                        {tri(
                          lang,
                          "Na biblioteca",
                          "In library",
                          "En la biblioteca",
                        )}
                      </>
                    ) : (
                      tri(lang, "Novo", "New", "Nuevo")
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 rounded-9 border border-edge bg-inset px-3.5 py-3 text-11 text-muted">
              {tri(
                lang,
                "Nenhum jogo pôde ser validado com segurança.",
                "No game could be validated safely.",
                "No se pudo validar ningún juego de forma segura.",
              )}
            </p>
          )}

          {/* The server keeps a preview for a while, not forever; saying
              until when means the expiry is not first met at the last
              click. */}
          <p className="m-0 text-11 text-muted">
            <span suppressHydrationWarning>
              {tri(
                lang,
                `Prévia válida até ${localDate(preview.expiresAt, lang, "time")}.`,
                `Preview valid until ${localDate(preview.expiresAt, lang, "time")}.`,
                `Vista previa válida hasta las ${localDate(preview.expiresAt, lang, "time")}.`,
              )}
            </span>
          </p>

          {preview.validatedCount > preview.previewedCount && (
            <p className="m-0 text-right text-11 text-muted">
              {tri(
                lang,
                `Mostrando ${preview.previewedCount} de ${preview.validatedCount} correspondências validadas.`,
                `Showing ${preview.previewedCount} of ${preview.validatedCount} validated matches.`,
                `Mostrando ${preview.previewedCount} de ${preview.validatedCount} coincidencias validadas.`,
              )}
            </p>
          )}

          <footer className="grid gap-2 border-t border-line pt-3.5 min-[481px]:grid-cols-[1fr_1.35fr]">
            <button
              type="button"
              className={cn(settingsButtonClass, "min-h-11")}
              data-ui
              onClick={reset}
              disabled={pending !== null}
            >
              <RotateCcw size={15} aria-hidden />
              {tri(lang, "Outro perfil", "Another profile", "Otro perfil")}
            </button>
            <button
              type="button"
              className={cn(settingsPrimaryButtonClass, "min-h-11")}
              data-ui
              onClick={() => setConfirmOpen(true)}
              disabled={pending !== null || preview.readyCount <= 0}
            >
              <Download size={16} aria-hidden />
              {preview.readyCount > 0
                ? tri(
                    lang,
                    `Importar ${gameCount(lang, preview.readyCount)}`,
                    `Import ${gameCount(lang, preview.readyCount)}`,
                    `Importar ${gameCount(lang, preview.readyCount)}`,
                  )
                : tri(
                    lang,
                    "Biblioteca já sincronizada",
                    "Library already synced",
                    "Biblioteca ya sincronizada",
                  )}
            </button>
          </footer>

          <Dialog.Root
            open={confirmOpen}
            onOpenChange={(open) => {
              if (pending !== "commit") setConfirmOpen(open);
            }}
          >
            <Dialog.Portal>
              <Dialog.Overlay className={dialogBackdropClass()} />
              <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
                <span className={dialogMarkClass()} aria-hidden>
                  <Download size={20} />
                </span>
                <div>
                  <Dialog.Title className={dialogTitleClass}>
                    {tri(
                      lang,
                      "Confirmar importação?",
                      "Confirm import?",
                      "¿Confirmar importación?",
                    )}
                  </Dialog.Title>
                  <Dialog.Description className={dialogDescriptionClass}>
                    {tri(
                      lang,
                      `Você está prestes a adicionar ${gameCount(lang, preview.readyCount)} de @${preview.sourceUsername}.`,
                      `You are about to add ${gameCount(lang, preview.readyCount)} from @${preview.sourceUsername}.`,
                      `Estás a punto de añadir ${gameCount(lang, preview.readyCount)} de @${preview.sourceUsername}.`,
                    )}
                  </Dialog.Description>
                </div>
                {/* Two numbers, both real. A third, "Com categoria", repeated
                    the count of new games: every imported game has one. */}
                <dl className="m-0 grid grid-cols-2 gap-2">
                  <div className="grid gap-1 rounded-10 border border-edge bg-inset p-3">
                    <dt className="text-11 text-muted">
                      {tri(lang, "Jogos novos", "New games", "Juegos nuevos")}
                    </dt>
                    <dd className="m-0 text-20 font-semibold text-fg tabular-nums">
                      {preview.readyCount}
                    </dd>
                  </div>
                  <div className="grid gap-1 rounded-10 border border-edge bg-inset p-3">
                    <dt className="text-11 text-muted">
                      {tri(lang, "Com nota", "With rating", "Con nota")}
                    </dt>
                    <dd className="m-0 text-20 font-semibold text-fg tabular-nums">
                      {preview.readyRatedCount}
                    </dd>
                  </div>
                </dl>
                {preview.existingCount > 0 && (
                  <p className="m-0 flex items-start gap-2 text-12 leading-relaxed text-dim">
                    <ShieldCheck
                      className="mt-0.5 flex-none text-success"
                      size={14}
                      aria-hidden
                    />
                    {tri(
                      lang,
                      `${gameCount(lang, preview.existingCount)} já ${preview.existingCount === 1 ? "salvo não será alterado" : "salvos não serão alterados"}.`,
                      `${gameCount(lang, preview.existingCount)} already saved will not be changed.`,
                      `${gameCount(lang, preview.existingCount)} ya ${preview.existingCount === 1 ? "guardado no se modificará" : "guardados no se modificarán"}.`,
                    )}
                  </p>
                )}
                <footer className={dialogFooterClass}>
                  <Dialog.Close
                    className={dialogActionClass()}
                    data-ui
                    disabled={pending === "commit"}
                  >
                    {t.cancel}
                  </Dialog.Close>
                  <button
                    type="button"
                    className={dialogActionClass({ tone: "primary" })}
                    data-ui
                    onClick={() => void commitImport()}
                    disabled={pending === "commit"}
                  >
                    {pending === "commit" ? (
                      <LoaderCircle className="spin" size={16} aria-hidden />
                    ) : (
                      <Download size={16} aria-hidden />
                    )}
                    {pending === "commit"
                      ? tri(lang, "Importando…", "Importing…", "Importando…")
                      : tri(
                          lang,
                          "Sim, importar agora",
                          "Yes, import now",
                          "Sí, importar ahora",
                        )}
                  </button>
                </footer>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      )}

      {result && (
        <div
          className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 rounded-10 border border-edge bg-raised p-4 text-success sm:p-4.5"
          role="status"
        >
          <CheckCircle2 size={24} aria-hidden />
          <div className="min-w-0">
            <small className="block text-10 font-[680] tracking-[0.09em] text-muted uppercase">
              {tri(
                lang,
                "Importação concluída",
                "Import complete",
                "Importación lista",
              )}
            </small>
            <h3 className="m-0 mt-1 text-16 font-[640] tracking-[-0.025em] text-fg">
              {tri(
                lang,
                `${gameCount(lang, result.importedCount)} ${result.importedCount === 1 ? "adicionado" : "adicionados"}`,
                `${gameCount(lang, result.importedCount)} added`,
                `${gameCount(lang, result.importedCount)} ${result.importedCount === 1 ? "añadido" : "añadidos"}`,
              )}
            </h3>
            <p className="m-0 mt-1 max-w-140 text-11 leading-normal text-muted">
              {tri(
                lang,
                `${gameCount(lang, result.existingCount)} já ${result.existingCount === 1 ? "estava" : "estavam"} na biblioteca e não ${result.existingCount === 1 ? "foi alterado" : "foram alterados"}.`,
                `${gameCount(lang, result.existingCount)} ${result.existingCount === 1 ? "was" : "were"} already in the library and left unchanged.`,
                `${gameCount(lang, result.existingCount)} ya ${result.existingCount === 1 ? "estaba" : "estaban"} en la biblioteca y no ${result.existingCount === 1 ? "se modificó" : "se modificaron"}.`,
              )}
            </p>
            <div className="mt-3.5 flex flex-col gap-2 min-[481px]:flex-row">
              <Link
                href={`/${lang}/library/${username}`}
                className={settingsPrimaryButtonClass}
                data-ui
              >
                {tri(
                  lang,
                  "Abrir biblioteca",
                  "Open library",
                  "Abrir biblioteca",
                )}
              </Link>
              <button
                type="button"
                className={settingsButtonClass}
                data-ui
                onClick={reset}
              >
                {tri(
                  lang,
                  "Nova importação",
                  "New import",
                  "Nueva importación",
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className={settingsNoticeClass({ tone: "danger" })} role="alert">
          <TriangleAlert size={15} aria-hidden />
          <div className="grid min-w-0 gap-0.5">
            <strong className="font-semibold text-fg">{error.title}</strong>
            <span>{error.message}</span>
            {error.reference && (
              <small className="mt-0.5 text-10 text-muted tabular-nums wrap-anywhere">
                {tri(lang, "Referência", "Reference", "Referencia")}:{" "}
                {error.reference}
              </small>
            )}
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

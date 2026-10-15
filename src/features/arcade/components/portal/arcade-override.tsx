"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Info,
  LoaderCircle,
  Play,
  Save,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import type {
  ArcadeOwnerView,
  DevOverride,
  DevOverrideResponse,
  Release,
} from "@/features/arcade/contracts";
import {
  arcadeOverridePlayHref,
  arcadePortalHref,
} from "@/features/arcade/arcade-links";
import { arcadeRefusalMessage } from "@/features/arcade/refusal-messages";
import { ArcadePlayAnchor } from "@/features/arcade/components/common/play-anchor";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import {
  formError,
  portalCard,
  portalDanger,
  portalInput,
  portalPrimary,
} from "@/features/developers/components/portal/portal-ui";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import { api } from "@/shared/api/api-client";
import { isLoopbackOverrideOrigin } from "@/shared/security/content-security-policy";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { releaseStatusLabel } from "../moderation/arcade-labels";
import {
  arcadePath,
  portalFailure,
  useArcadePortal,
  type PortalFailure,
} from "./arcade-portal-data";
import { ArcadeOverrideSkeleton } from "./arcade-skeletons";
import { PortalField, PortalSelect, fieldDescribedBy } from "./portal-fields";
import { listingSource, releaseCheckable } from "./portal-rules";
import { ArcadeSignInAgain } from "./sign-in-again";

/**
 * URL de desenvolvimento (`arcade.md` 7): the owner points the player at the
 * game running on their own machine or through a tunnel, for 24 hours, with
 * no check and no review. Only the owner opens it, from here, in the fourth
 * player page. What the game may do and ask for comes from a base release
 * of the same app; the player names the game and who answers for it from
 * the newest saved store page, so opening waits for one.
 *
 * The development URL is read here rather than with the section's Arcade
 * state: it is only this page's, and the read needs the second factor.
 */

/** Where a development URL stands, as the page words it. */
export type OverrideState = "none" | "active" | "expired" | "blocked";

export function overrideState(override: DevOverride | null): OverrideState {
  if (!override) return "none";
  if (override.expired) return "expired";
  return override.ready ? "active" : "blocked";
}

/**
 * The releases a development URL may borrow from (`set_arcade_dev_override`):
 * a draft, or one submitted, in review or approved, newest first.
 */
export function overrideBaseReleases(app: ArcadeOwnerView): Release[] {
  return app.releases
    .filter((release) => releaseCheckable(release))
    .sort((a, b) => b.number - a.number);
}

/**
 * The base release the form starts on: the one saved, while it can still be
 * one; else the newest draft, the release being worked on; else the newest
 * of the others. Empty when there is none.
 */
export function overrideDefaultRelease(
  releases: Release[],
  override: DevOverride | null,
) {
  if (override && releases.some((one) => one.id === override.release_id))
    return override.release_id;
  return (
    releases.find((one) => one.status === "draft")?.id ?? releases[0]?.id ?? ""
  );
}

/**
 * Whether an address the owner typed is on loopback, where Chrome and Edge
 * may ask before the frame reaches this device. The same grammar the
 * player's policy reads; anything that does not parse is not.
 */
function typedLoopback(value: string) {
  try {
    return isLoopbackOverrideOrigin(new URL(value.trim()).origin);
  } catch {
    return false;
  }
}

type OverrideField = "url" | "release_id";

/** The input a refusal is about, when it is about one. */
function refusedField(failed: PortalFailure): OverrideField | null {
  if (failed.field === "url" || failed.field === "release_id")
    return failed.field;
  switch (failed.reason) {
    case "url_invalid":
    case "url_denied":
    case "origin_in_use":
      return "url";
    case "release_not_found":
      return "release_id";
    default:
      return null;
  }
}

/**
 * What is wrong with a field, in words under it. The development URL's
 * rules are not a release's (plain http on loopback, any port), so its two
 * address refusals are said here rather than in a release's words.
 */
function fieldMessage(
  field: OverrideField,
  failed: PortalFailure,
  lang: UiLang,
) {
  if (field === "url") {
    if (failed.reason === "url_denied")
      return tri(
        lang,
        "Este endereço não é aceito. Use localhost ou 127.0.0.1, ou um endereço HTTPS público que não seja do uloggd nem aponte para uma rede privada.",
        "This address is not accepted. Use localhost or 127.0.0.1, or a public HTTPS address that is not uloggd's and does not point to a private network.",
        "Esta dirección no se acepta. Usa localhost o 127.0.0.1, o una dirección HTTPS pública que no sea de uloggd ni apunte a una red privada.",
      );
    if (failed.reason === "url_invalid" || failed.reason === "fields_invalid")
      return tri(
        lang,
        "Use um endereço completo, como http://localhost:5173/ ou https://seu-tunel.exemplo.com/, sem usuário, consulta nem fragmento.",
        "Use a full address, like http://localhost:5173/ or https://your-tunnel.example.com/, with no user, query or fragment.",
        "Usa una dirección completa, como http://localhost:5173/ o https://tu-tunel.ejemplo.com/, sin usuario, consulta ni fragmento.",
      );
    return failed.message;
  }
  if (failed.reason === "fields_invalid")
    return tri(
      lang,
      "Escolha um dos lançamentos da lista.",
      "Choose one of the releases in the list.",
      "Elige uno de los lanzamientos de la lista.",
    );
  return failed.message;
}

/** "15 de out., 14:30": when a development URL stops, to the minute. */
function untilText(value: string, lang: UiLang) {
  return new Date(value).toLocaleString(lang, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function changesLeftText(left: number, lang: UiLang) {
  if (left <= 0)
    return tri(
      lang,
      "Nenhuma alteração restante hoje.",
      "No changes left today.",
      "No quedan cambios hoy.",
    );
  if (left === 1)
    return tri(
      lang,
      "Resta 1 alteração hoje.",
      "1 change left today.",
      "Queda 1 cambio hoy.",
    );
  return tri(
    lang,
    `Restam ${left} alterações hoje.`,
    `${left} changes left today.`,
    `Quedan ${left} cambios hoy.`,
  );
}

type OverrideRead =
  | { phase: "loading" }
  | { phase: "failed"; failure: PortalFailure }
  | { phase: "ready"; override: DevOverride | null };

/**
 * The page under its heading: the development URL read once, its
 * placeholder while it comes, and the editor once it is here.
 */
export function ArcadeOverride({
  lang,
  app,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
}) {
  const { appId } = useArcadePortal();
  const [read, setRead] = useState<OverrideRead>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.get<DevOverrideResponse>(arcadePath(appId, "/override")).then(
      ({ data }) => {
        if (live) setRead({ phase: "ready", override: data.override });
      },
      (error: unknown) => {
        if (live)
          setRead({ phase: "failed", failure: portalFailure(error, lang) });
      },
    );
    return () => {
      live = false;
    };
  }, [appId, lang, attempt]);

  if (read.phase === "loading") return <ArcadeOverrideSkeleton />;
  if (read.phase === "failed")
    return read.failure.need ? (
      <ArcadeSignInAgain
        lang={lang}
        need={read.failure.need}
        focus={false}
        className="max-w-[720px]"
      />
    ) : (
      <LoadError
        lang={lang}
        message={read.failure.message}
        onRetry={() => {
          setRead({ phase: "loading" });
          setAttempt((count) => count + 1);
        }}
      />
    );
  return (
    <ArcadeOverrideEditor
      lang={lang}
      app={app}
      override={read.override}
      onStored={(override) => setRead({ phase: "ready", override })}
    />
  );
}

/**
 * Where the development URL stands, with the button that opens it, then
 * the form that sets, renews or removes it, then what the owner needs to
 * know before opening it.
 */
export function ArcadeOverrideEditor({
  lang,
  app,
  override,
  onStored,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
  override: DevOverride | null;
  onStored: (override: DevOverride | null) => void;
}) {
  const { appId } = useArcadePortal();
  const id = useId();
  const urlInput = useRef<HTMLInputElement>(null);
  const releases = useMemo(() => overrideBaseReleases(app), [app]);
  const [url, setUrl] = useState(override?.url ?? "");
  const [releaseId, setReleaseId] = useState(() =>
    overrideDefaultRelease(releases, override),
  );
  const [pending, setPending] = useState<"save" | "remove" | null>(null);
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  const state = overrideState(override);
  const hasListing = Boolean(listingSource(app));
  // The base release on screen: the one chosen, while it is still one.
  const start = overrideDefaultRelease(releases, override);
  const chosen = releases.some((one) => one.id === releaseId)
    ? releaseId
    : start;
  // Measured against what the form started on, so a saved base release
  // that can no longer be one does not count as an edit nobody made.
  const dirty =
    url.trim() !== (override?.url ?? "") ||
    (override !== null && chosen !== start);
  // The player opens what was saved. While edits wait, Abrir no uloggd waits
  // too: the unsaved-changes guard would otherwise carry the click to the
  // player as a client navigation, under this page's policy.
  const canOpen = Boolean(override?.ready) && !dirty;
  const field = failure ? refusedField(failure) : null;
  const errorFor = (name: OverrideField) =>
    failure && field === name ? fieldMessage(name, failure, lang) : null;
  const blocked = state === "blocked" ? override?.blocked_reason : null;
  // A saved URL blocked for want of a store page says so where it stands;
  // the line under the button says it otherwise.
  const listingLine = !hasListing && blocked !== "listing_not_found";
  const saveFirst = Boolean(override?.ready) && dirty;
  const loopback = typedLoopback(url);
  const releasesHref = `${arcadePortalHref(lang, appId)}/releases`;
  const listingHref = `${arcadePortalHref(lang, appId)}/listing`;
  const openHint = `${id}-open`;

  useEffect(() => {
    if (field === "url") urlInput.current?.focus();
  }, [field, failure]);

  async function save() {
    if (pending || !url.trim() || !chosen) return;
    setPending("save");
    setFailure(null);
    setNotice(null);
    try {
      const { data } = await api.put<DevOverrideResponse>(
        arcadePath(appId, "/override"),
        { url: url.trim(), release_id: chosen },
      );
      // The address comes back in its canonical form, as it is stored.
      setUrl(data.override?.url ?? url.trim());
      onStored(data.override);
      setNotice(t("URL salva.", "URL saved.", "URL guardada."));
    } catch (error) {
      setFailure(portalFailure(error, lang));
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (pending) return;
    setPending("remove");
    setFailure(null);
    setNotice(null);
    try {
      await api.delete<DevOverrideResponse>(arcadePath(appId, "/override"));
      setUrl("");
      onStored(null);
      setNotice(t("URL removida.", "URL removed.", "URL quitada."));
    } catch (error) {
      setFailure(portalFailure(error, lang));
    } finally {
      setPending(null);
    }
  }

  const noListing = (
    <>
      {t("Salve a ", "Save the ", "Guarda la ")}
      <Link
        href={listingHref}
        className="font-semibold text-brand-bright no-underline hover:underline"
        data-ui
      >
        {t("página da loja", "store page", "página de la tienda")}
      </Link>
      {t(
        " antes de abrir: o player mostra o nome do jogo e o responsável por ela.",
        " before opening: the player shows the game's name and controller from it.",
        " antes de abrir: el reproductor muestra el nombre del juego y el responsable desde ella.",
      )}
    </>
  );

  const until = override && (
    <time dateTime={override.expires_at} suppressHydrationWarning>
      {untilText(override.expires_at, lang)}
    </time>
  );

  const openLabel = (
    <>
      <Play size={15} aria-hidden />
      {t("Abrir no uloggd", "Open on uloggd", "Abrir en uloggd")}
    </>
  );
  const openClass = cn(portalPrimary, "w-full sm:w-auto");

  return (
    <div
      className="flex max-w-[720px] flex-col gap-6"
      data-arcade-override={state}
    >
      <UnsavedChangesGuard dirty={dirty && pending === null} lang={lang} />
      <section
        className={cn(portalCard, "flex min-w-0 flex-col gap-3 p-5 sm:p-6")}
        aria-labelledby={`${id}-state`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id={`${id}-state`} className="text-17 font-semibold text-fg">
            {t("Estado", "State", "Estado")}
          </h2>
          {state !== "none" && (
            <span
              className={statusPillClass({
                tone:
                  state === "active"
                    ? "success"
                    : state === "expired"
                      ? "neutral"
                      : "danger",
              })}
            >
              {state === "active"
                ? t("Ativa", "Active", "Activa")
                : state === "expired"
                  ? t("Expirada", "Expired", "Caducada")
                  : t("Bloqueada", "Blocked", "Bloqueada")}
            </span>
          )}
        </div>
        <p
          className="text-13 leading-relaxed text-dim"
          data-override-line={state}
        >
          {state === "none" &&
            t(
              "Nenhuma URL de desenvolvimento definida.",
              "No development URL set.",
              "No hay ninguna URL de desarrollo definida.",
            )}
          {state === "active" && (
            <>
              {t("Ativa até ", "Active until ", "Activa hasta ")}
              {until}.
            </>
          )}
          {state === "expired" &&
            t(
              "Expirou. Salve de novo para usar por mais 24 horas.",
              "Expired. Save again to use it for another 24 hours.",
              "Caducó. Guárdala de nuevo para usarla otras 24 horas.",
            )}
          {state === "blocked" &&
            (blocked === "listing_not_found"
              ? noListing
              : arcadeRefusalMessage(blocked, lang))}
        </p>
        {override && (
          <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-13 text-dim">
            <code
              className="min-w-0 font-mono text-12 break-all text-fg"
              data-override-host
            >
              {arcadeAsciiHost(override.origin)}
            </code>
            <span>
              {t(
                `Lançamento base ${override.release_number}`,
                `Base release ${override.release_number}`,
                `Lanzamiento base ${override.release_number}`,
              )}
            </span>
          </p>
        )}
        <div className="mt-1 flex min-w-0 flex-col">
          {canOpen ? (
            // A full load of the player: its policy is built for this
            // development URL, which a client navigation would not carry.
            <ArcadePlayAnchor
              href={arcadeOverridePlayHref(lang, appId)}
              className={openClass}
              data-arcade-override-open
            >
              {openLabel}
            </ArcadePlayAnchor>
          ) : (
            <button
              type="button"
              className={openClass}
              disabled
              aria-describedby={listingLine || saveFirst ? openHint : undefined}
              data-ui
              data-arcade-override-open
            >
              {openLabel}
            </button>
          )}
        </div>
        {listingLine ? (
          <p
            id={openHint}
            className="text-12 leading-relaxed text-muted"
            data-override-listing-hint
          >
            {noListing}
          </p>
        ) : (
          saveFirst && (
            <p
              id={openHint}
              className="text-12 leading-relaxed text-muted"
              data-override-save-first
            >
              {t(
                "Salve as alterações antes de abrir.",
                "Save your changes before opening.",
                "Guarda los cambios antes de abrir.",
              )}
            </p>
          )
        )}
      </section>

      <form
        className={cn(portalCard, "flex min-w-0 flex-col gap-5 p-5 sm:p-6")}
        aria-label={t(
          "URL de desenvolvimento",
          "Development URL",
          "URL de desarrollo",
        )}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <PortalField
          label={t("URL do jogo", "Game URL", "URL del juego")}
          htmlFor={`${id}-url`}
          hint={t(
            "localhost ou 127.0.0.1 em qualquer porta, ou um endereço HTTPS público, como um túnel.",
            "localhost or 127.0.0.1 on any port, or a public HTTPS address such as a tunnel.",
            "localhost o 127.0.0.1 en cualquier puerto, o una dirección HTTPS pública, como un túnel.",
          )}
          error={errorFor("url")}
        >
          <input
            ref={urlInput}
            id={`${id}-url`}
            type="url"
            inputMode="url"
            className={cn(portalInput, "h-11 font-mono text-13")}
            value={url}
            maxLength={512}
            placeholder="http://localhost:5173/"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={Boolean(errorFor("url")) || undefined}
            aria-describedby={fieldDescribedBy(`${id}-url`, {
              hint: true,
              error: errorFor("url"),
            })}
            onChange={(event) => setUrl(event.target.value)}
            data-override-url
          />
        </PortalField>

        <PortalField
          label={t("Lançamento base", "Base release", "Lanzamiento base")}
          htmlFor={`${id}-release`}
          hint={
            releases.length
              ? t(
                  "O que o jogo pode fazer e pedir vem deste lançamento.",
                  "What the game may do and ask for comes from this release.",
                  "Lo que el juego puede hacer y pedir viene de este lanzamiento.",
                )
              : null
          }
          error={errorFor("release_id")}
        >
          {releases.length ? (
            <PortalSelect
              label={t("Lançamento base", "Base release", "Lanzamiento base")}
              value={chosen}
              options={releases.map((release) => ({
                value: release.id,
                label: `${t(
                  `Lançamento ${release.number}`,
                  `Release ${release.number}`,
                  `Lanzamiento ${release.number}`,
                )} · ${releaseStatusLabel(release.status, lang)}`,
              }))}
              invalid={Boolean(errorFor("release_id"))}
              describedBy={fieldDescribedBy(`${id}-release`, {
                hint: true,
                error: errorFor("release_id"),
              })}
              onChange={setReleaseId}
            />
          ) : (
            <p
              className="rounded-10 border border-dashed border-line-strong px-3.5 py-3 text-13 leading-relaxed font-normal text-dim"
              data-override-no-release
            >
              {t(
                "Crie um lançamento primeiro: ele diz o que o jogo pode fazer e pedir.",
                "Create a release first: it says what the game may do and ask for.",
                "Crea un lanzamiento primero: dice lo que el juego puede hacer y pedir.",
              )}{" "}
              <Link
                href={releasesHref}
                className="font-semibold text-brand-bright no-underline hover:underline"
                data-ui
              >
                {t("Ver lançamentos", "See releases", "Ver lanzamientos")}
              </Link>
            </p>
          )}
        </PortalField>

        {failure && !field && (
          <p className={formError} role="alert">
            {failure.message}
          </p>
        )}
        {failure?.need && <ArcadeSignInAgain lang={lang} need={failure.need} />}
        {notice && (
          <p className="text-13 text-success" role="status">
            {notice}
          </p>
        )}

        <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          {override && (
            <p className="text-12 text-muted" data-override-changes>
              {changesLeftText(override.changes_left, lang)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:ml-auto sm:flex-row">
            {override && (
              <button
                type="button"
                className={cn(portalDanger, "w-full sm:w-auto")}
                disabled={pending !== null}
                data-ui
                data-override-remove
                onClick={() => void remove()}
              >
                {pending === "remove" ? (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                ) : (
                  <Trash2 size={15} aria-hidden />
                )}
                {uiText(lang).remove}
              </button>
            )}
            <button
              type="submit"
              className={cn(portalPrimary, "w-full sm:w-auto")}
              disabled={pending !== null || !url.trim() || !chosen}
              data-ui
              data-override-save
            >
              {pending === "save" ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Save size={15} aria-hidden />
              )}
              {uiText(lang).save}
            </button>
          </div>
        </div>
      </form>

      <div className="flex flex-col gap-3" data-override-notes>
        <p className={note}>
          <Info size={16} className={noteIcon} aria-hidden />
          <span>
            {t(
              "Só você vê esta URL, e só por 24 horas. Use apenas servidores seus.",
              "Only you see this URL, and only for 24 hours. Use only servers you run.",
              "Solo tú ves esta URL, y solo durante 24 horas. Usa solo servidores tuyos.",
            )}
          </span>
        </p>
        <p className={note}>
          <Info size={16} className={noteIcon} aria-hidden />
          <span>
            {t(
              "O servidor precisa permitir o uloggd.com em frame-ancestors.",
              "The server must allow uloggd.com in frame-ancestors.",
              "El servidor debe permitir uloggd.com en frame-ancestors.",
            )}{" "}
            <Link
              href={arcadeGuideHref(lang, "framing")}
              className="font-semibold text-brand-bright no-underline hover:underline"
              data-ui
            >
              {t("Como permitir", "How to allow it", "Cómo permitirlo")}
            </Link>
          </span>
        </p>
        {loopback && (
          <p className={note} data-override-loopback>
            <TriangleAlert
              size={16}
              className={cn(noteIcon, "text-warning")}
              aria-hidden
            />
            <span>
              {t(
                "O Chrome e o Edge podem pedir permissão para o uloggd.com acessar apps neste dispositivo. Se preferir não permitir, use um túnel HTTPS. Outros navegadores podem não abrir endereços locais: use um túnel.",
                "Chrome and Edge may ask whether uloggd.com may access apps on this device. If you would rather not allow it, use an HTTPS tunnel. Other browsers may not open local addresses: use a tunnel.",
                "Chrome y Edge pueden pedir permiso para que uloggd.com acceda a apps en este dispositivo. Si prefieres no permitirlo, usa un túnel HTTPS. Otros navegadores pueden no abrir direcciones locales: usa un túnel.",
              )}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

const note =
  "flex min-w-0 gap-2.5 rounded-10 border border-line bg-inset px-3.5 py-3 text-13 leading-relaxed text-dim";
const noteIcon = "mt-0.5 flex-none text-brand-bright";

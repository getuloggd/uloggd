"use client";

import {
  Check,
  Gamepad2,
  LoaderCircle,
  Pencil,
  ShieldOff,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  arcadeDirectoryHref,
  arcadeStoreHref,
} from "@/features/arcade/arcade-links";
import {
  NICKNAME_MAX,
  nicknameAllowed,
  type Grant,
  type GrantResponse,
  type GrantsResponse,
} from "@/features/arcade/contracts";
import { arcadeErrorMessage } from "@/features/arcade/refusal-messages";
import { arcadeScopeLabel } from "@/features/arcade/scopes";
import {
  SettingsCard,
  SettingsResult,
  settingsButtonClass,
  settingsDangerButtonClass,
  settingsEmptyClass,
  settingsErrorClass,
  settingsLinkClass,
} from "@/features/settings/components/settings-card";
import {
  cancelsRow,
  settingsIconButtonClass,
  settingsInputClass,
} from "@/features/settings/components/settings-parts";
import { api, isReadAccessFailure, settle } from "@/shared/api/api-client";
import { localDate } from "@/shared/utils/dates";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ArcadeIcon } from "../common/arcade-icon";
import { ArcadeGrantRowsSkeleton } from "./grant-rows-skeleton";

/** What a row is asking, at most one row at a time. */
type Asking =
  | { appId: string; what: "revoke" | "forget" }
  | { appId: string; what: "rename"; nickname: string };

/** The copy `arcade.md` 2.1 gives "Esquecer este jogo", word for word. */
function forgetCopy(lang: UiLang) {
  return tri(
    lang,
    "Na próxima vez, o jogo receberá um novo identificador. O jogo ainda pode reconhecer este navegador pelos dados que ele mesmo guardou.",
    "Next time, the game will receive a new identifier. The game may still recognise this browser by the data it stored itself.",
    "La próxima vez, el juego recibirá un identificador nuevo. El juego aún puede reconocer este navegador por los datos que él mismo guardó.",
  );
}

function revokeCopy(lang: UiLang) {
  return tri(
    lang,
    "O jogo deixa de receber seu identificador e seu apelido. Se você permitir de novo, ele recebe o mesmo identificador.",
    "The game stops receiving your identifier and nickname. If you allow it again, it gets the same identifier.",
    "El juego deja de recibir tu identificador y tu apodo. Si lo permites de nuevo, recibe el mismo identificador.",
  );
}

/**
 * Settings > Arcade: every game the player let know who they are
 * (`arcade.md` 2.1). Each shows what it may know and the nickname it
 * receives, which can be changed; Revogar stops the game from learning
 * anything more while keeping the player's id for it, and Esquecer deletes
 * the grant so the game gets a new id next time. Each change reaches the
 * game's developer as a data event, which is said where it matters. A row
 * asks once before either, as the passkey and session rows do.
 */
export function ArcadeGrantsSettings({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  // Where focus goes once a row has redrawn, `${control}:${app id}`: arming
  // and cancelling swap the focused button for another, and without this
  // the keyboard fell back to the top of the page.
  const controls = useRef<Record<string, HTMLElement | null>>({});
  const focusNext = useRef<string | null>(null);
  const control = (name: string, id: string) => (node: HTMLElement | null) => {
    controls.current[`${name}:${id}`] = node;
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      const read = await settle(
        api.get<GrantsResponse>("/account/arcade/grants"),
      );
      if (!active) return;
      if (read.error) {
        if (isReadAccessFailure(read.error)) setGrants(null);
        setReadError(true);
      } else {
        setReadError(false);
        setGrants(read.data ?? []);
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    const next = focusNext.current;
    if (!next || pending) return;
    focusNext.current = null;
    controls.current[next]?.focus();
  }, [asking, grants, pending]);

  async function rename(grant: Grant, nickname: string) {
    if (pending) return;
    if (!nicknameAllowed(nickname)) {
      setError(
        tri(
          lang,
          "O apelido precisa ter de 2 a 32 caracteres, sem espaço no começo ou no fim, nem caracteres invisíveis.",
          "The nickname needs 2 to 32 characters, with no space at the start or end and no invisible characters.",
          "El apodo necesita de 2 a 32 caracteres, sin espacios al principio ni al final, ni caracteres invisibles.",
        ),
      );
      return;
    }
    // Nothing changed: nothing is saved, and the game is not told.
    if (nickname === grant.nickname) {
      focusNext.current = `rename:${grant.app_id}`;
      setError(null);
      setAsking(null);
      return;
    }
    setPending(grant.app_id);
    setError(null);
    setResult(null);
    const { data, error: failure } = await settle(
      api.patch<GrantResponse>(`/account/arcade/grants/${grant.app_id}`, {
        nickname,
      }),
    );
    setPending(null);
    if (failure || !data) {
      focusNext.current = `name:${grant.app_id}`;
      setError(arcadeErrorMessage(failure, lang));
      return;
    }
    focusNext.current = `rename:${grant.app_id}`;
    setGrants(
      (list) =>
        list?.map((item) =>
          item.app_id === grant.app_id ? data.grant : item,
        ) ?? list,
    );
    setAsking(null);
    setResult(
      tri(
        lang,
        `Apelido salvo. ${grant.name} vai receber o novo.`,
        `Nickname saved. ${grant.name} will receive the new one.`,
        `Apodo guardado. ${grant.name} recibirá el nuevo.`,
      ),
    );
  }

  async function remove(grant: Grant, forget: boolean) {
    if (pending) return;
    setPending(grant.app_id);
    setError(null);
    setResult(null);
    const { error: failure } = await settle(
      api.delete<{ data: null }>(
        `/account/arcade/grants/${grant.app_id}${forget ? "?forget=true" : ""}`,
      ),
    );
    setPending(null);
    if (failure) {
      focusNext.current = `${forget ? "forget" : "revoke"}:${grant.app_id}`;
      setAsking(null);
      setError(arcadeErrorMessage(failure, lang));
      return;
    }
    setAsking(null);
    if (forget) {
      // The row goes; focus moves to the same button on its neighbour.
      const list = grants ?? [];
      const index = list.findIndex((item) => item.app_id === grant.app_id);
      const neighbour = list[index + 1] ?? list[index - 1];
      if (neighbour) focusNext.current = `forget:${neighbour.app_id}`;
      setGrants(
        (current) =>
          current?.filter((item) => item.app_id !== grant.app_id) ?? current,
      );
      setResult(
        tri(
          lang,
          `${grant.name} foi esquecido.`,
          `${grant.name} was forgotten.`,
          `${grant.name} fue olvidado.`,
        ),
      );
    } else {
      focusNext.current = `forget:${grant.app_id}`;
      setGrants(
        (current) =>
          current?.map((item) =>
            item.app_id === grant.app_id
              ? { ...item, revoked_at: new Date().toISOString() }
              : item,
          ) ?? current,
      );
      setResult(
        tri(
          lang,
          `Permissão de ${grant.name} revogada.`,
          `${grant.name}'s permission revoked.`,
          `Permiso de ${grant.name} revocado.`,
        ),
      );
    }
  }

  return (
    <SettingsCard
      id="arcade-grants-title"
      icon={Gamepad2}
      title={tri(lang, "Jogos do Arcade", "Arcade games", "Juegos de Arcade")}
      description={tri(
        lang,
        "Os jogos que você deixou saber quem você é. Cada um recebe só um identificador que ele usa e o apelido que você escolheu, nunca seu e-mail ou sua conta. O desenvolvedor é avisado quando você troca o apelido, revoga ou esquece um jogo.",
        "The games you let know who you are. Each receives only an identifier it uses and the nickname you chose, never your email or your account. The developer is told when you change the nickname, revoke or forget a game.",
        "Los juegos a los que dejaste saber quién eres. Cada uno recibe solo un identificador que él usa y el apodo que elegiste, nunca tu correo electrónico ni tu cuenta. Se avisa al desarrollador cuando cambias el apodo, revocas u olvidas un juego.",
      )}
    >
      {grants === null ? (
        readError ? (
          <LoadError
            lang={lang}
            what={tri(
              lang,
              "os seus jogos do Arcade",
              "your Arcade games",
              "tus juegos de Arcade",
            )}
            onRetry={() => {
              setReadError(false);
              setAttempt((value) => value + 1);
            }}
          />
        ) : (
          // The route's skeleton draws the same rows, so the card does not
          // shrink and grow again on its way to the list.
          <div role="status">
            <span className="sr-only">{t.loading}</span>
            <ArcadeGrantRowsSkeleton />
          </div>
        )
      ) : grants.length ? (
        <ul
          className="m-0 flex list-none flex-col gap-1.5 p-0"
          aria-label={tri(
            lang,
            "Jogos com permissão",
            "Games with permission",
            "Juegos con permiso",
          )}
        >
          {grants.map((grant) => {
            const busy = pending === grant.app_id;
            const revokedAt = grant.revoked_at;
            const revoked = revokedAt !== null;
            const mine = asking?.appId === grant.app_id ? asking : null;
            const keep = () => {
              focusNext.current = `${mine?.what ?? "rename"}:${grant.app_id}`;
              setAsking(null);
            };
            return (
              <li
                key={grant.app_id}
                className="flex min-w-0 flex-col gap-3 rounded-9 border border-edge bg-raised px-3.5 py-3"
                data-arcade-grant={grant.slug}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <ArcadeIcon src={grant.icon_url} size={36} />
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        href={arcadeStoreHref(lang, grant.slug)}
                        className="min-w-0 truncate rounded-4 text-13 font-[650] text-fg no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                        data-ui
                      >
                        {grant.name}
                      </Link>
                      {revoked && (
                        <span className={statusPillClass({ tone: "neutral" })}>
                          {tri(lang, "Revogado", "Revoked", "Revocado")}
                        </span>
                      )}
                    </span>
                    <small className="text-11 leading-snug text-muted">
                      {revokedAt
                        ? tri(
                            lang,
                            `Revogado em ${localDate(revokedAt, lang, "long")}`,
                            `Revoked on ${localDate(revokedAt, lang, "long")}`,
                            `Revocado el ${localDate(revokedAt, lang, "long")}`,
                          )
                        : grant.scopes
                            .map((scope) => arcadeScopeLabel(scope, lang))
                            .join(" · ")}
                    </small>
                  </div>
                </div>

                {mine?.what === "rename" ? (
                  <form
                    className="flex min-w-0 flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void rename(grant, mine.nickname);
                    }}
                    onKeyDown={(event) => {
                      if (!busy && cancelsRow(event)) keep();
                    }}
                  >
                    <input
                      ref={control("name", grant.app_id)}
                      value={mine.nickname}
                      onChange={(event) =>
                        setAsking({
                          appId: grant.app_id,
                          what: "rename",
                          nickname: event.target.value,
                        })
                      }
                      maxLength={NICKNAME_MAX * 2}
                      autoFocus
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={tri(
                        lang,
                        `Apelido em ${grant.name}`,
                        `Nickname in ${grant.name}`,
                        `Apodo en ${grant.name}`,
                      )}
                      className={cn(settingsInputClass, "min-w-40 flex-1")}
                      disabled={busy}
                      data-ui
                    />
                    <button
                      type="submit"
                      className={settingsButtonClass}
                      disabled={busy || !mine.nickname.trim()}
                      data-ui
                    >
                      {busy ? (
                        <LoaderCircle className="spin" size={14} aria-hidden />
                      ) : (
                        <Check size={14} aria-hidden />
                      )}
                      {t.save}
                    </button>
                    <button
                      type="button"
                      className={settingsButtonClass}
                      onClick={keep}
                      disabled={busy}
                      data-ui
                    >
                      {t.cancel}
                    </button>
                  </form>
                ) : (
                  !revoked && (
                    <div className="flex min-w-0 items-center justify-between gap-2 rounded-8 border border-edge bg-inset px-3 py-1.5">
                      <span className="min-w-0 text-12 text-dim">
                        {tri(lang, "Apelido: ", "Nickname: ", "Apodo: ")}
                        <strong className="font-[620] wrap-anywhere text-fg">
                          {grant.nickname}
                        </strong>
                      </span>
                      <button
                        type="button"
                        ref={control("rename", grant.app_id)}
                        className={settingsIconButtonClass({
                          className: "size-9 pointer-coarse:size-11",
                        })}
                        onClick={() => {
                          setError(null);
                          setAsking({
                            appId: grant.app_id,
                            what: "rename",
                            nickname: grant.nickname,
                          });
                        }}
                        disabled={Boolean(pending)}
                        aria-label={tri(
                          lang,
                          `Trocar o apelido em ${grant.name}`,
                          `Change the nickname in ${grant.name}`,
                          `Cambiar el apodo en ${grant.name}`,
                        )}
                        data-ui
                      >
                        <Pencil size={14} aria-hidden />
                      </button>
                    </div>
                  )
                )}

                {mine && mine.what !== "rename" ? (
                  // Asked once, in the row, with what it means.
                  <div
                    className="flex min-w-0 flex-col gap-2 rounded-8 border border-danger/30 bg-danger/5 px-3 py-2.5"
                    onKeyDown={(event) => {
                      if (!busy && cancelsRow(event)) keep();
                    }}
                  >
                    <p className="m-0 text-11 leading-normal text-pretty text-dim">
                      {mine.what === "forget"
                        ? forgetCopy(lang)
                        : revokeCopy(lang)}
                    </p>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className={settingsDangerButtonClass}
                        onClick={() =>
                          void remove(grant, mine.what === "forget")
                        }
                        disabled={busy}
                        data-ui
                      >
                        {busy && (
                          <LoaderCircle
                            className="spin"
                            size={14}
                            aria-hidden
                          />
                        )}
                        {mine.what === "forget"
                          ? tri(
                              lang,
                              "Esquecer este jogo",
                              "Forget this game",
                              "Olvidar este juego",
                            )
                          : tri(
                              lang,
                              "Confirmar revogação",
                              "Confirm revoking",
                              "Confirmar la revocación",
                            )}
                      </button>
                      {/* Focus lands here after arming, the safe answer. */}
                      <button
                        type="button"
                        ref={control("keep", grant.app_id)}
                        className={settingsButtonClass}
                        onClick={keep}
                        disabled={busy}
                        data-ui
                      >
                        <X size={14} aria-hidden />
                        {t.cancel}
                      </button>
                    </span>
                  </div>
                ) : (
                  mine?.what !== "rename" && (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {!revoked && (
                        <button
                          type="button"
                          ref={control("revoke", grant.app_id)}
                          className={settingsButtonClass}
                          onClick={() => {
                            focusNext.current = `keep:${grant.app_id}`;
                            setError(null);
                            setAsking({ appId: grant.app_id, what: "revoke" });
                          }}
                          disabled={Boolean(pending)}
                          data-ui
                        >
                          <ShieldOff size={14} aria-hidden />
                          {tri(lang, "Revogar", "Revoke", "Revocar")}
                        </button>
                      )}
                      <button
                        type="button"
                        ref={control("forget", grant.app_id)}
                        className={settingsDangerButtonClass}
                        onClick={() => {
                          focusNext.current = `keep:${grant.app_id}`;
                          setError(null);
                          setAsking({ appId: grant.app_id, what: "forget" });
                        }}
                        disabled={Boolean(pending)}
                        data-ui
                      >
                        <Trash2 size={14} aria-hidden />
                        {tri(
                          lang,
                          "Esquecer este jogo",
                          "Forget this game",
                          "Olvidar este juego",
                        )}
                      </button>
                    </span>
                  )
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        // One run of text inside the empty state's grid, so the link stays
        // on the sentence's line; it never breaks inside itself ("Ver os /
        // jogos" at 390px).
        <p className={settingsEmptyClass}>
          <span className="text-balance">
            {tri(
              lang,
              "Nenhum jogo do Arcade sabe quem você é. ",
              "No Arcade game knows who you are. ",
              "Ningún juego de Arcade sabe quién eres. ",
            )}
            <Link
              href={arcadeDirectoryHref(lang)}
              className={cn(settingsLinkClass, "whitespace-nowrap")}
              data-ui
            >
              {tri(lang, "Ver os jogos", "See the games", "Ver los juegos")}
            </Link>
          </span>
        </p>
      )}
      {error && (
        <p className={settingsErrorClass} role="alert">
          {error}
        </p>
      )}
      <SettingsResult>{result}</SettingsResult>
    </SettingsCard>
  );
}

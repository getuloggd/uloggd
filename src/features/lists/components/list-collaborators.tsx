"use client";

import { tabCountClass } from "@/components/ui/tabs";
import * as Dialog from "@/components/ui/dialog";
import { LoaderCircle, LogOut, Search, UserPlus, Users, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { getMediaUrl } from "@/features/media/media-url";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import type { ListCollaborator } from "@/features/activity/content-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

const LIMIT = 20;

type Person = {
  id?: string;
  profile_id?: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
};

export function PersonAvatar({
  person,
  size = 32,
}: {
  person: Pick<Person, "username" | "display_name" | "avatar_url">;
  size?: number;
}) {
  const initial = (person.display_name || person.username).slice(0, 1);
  return (
    <span
      className="list-person-avatar"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {person.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={getMediaUrl(person.avatar_url)} alt="" loading="lazy" />
      ) : (
        initial.toUpperCase()
      )}
    </span>
  );
}

function failure(error: unknown, lang: UiLang) {
  const message = error instanceof Error ? error.message : "";
  if (/too many/i.test(message))
    return tri(
      lang,
      `Limite de ${LIMIT} pessoas por lista.`,
      `A list holds up to ${LIMIT} people.`,
      `Hasta ${LIMIT} personas por lista.`,
    );
  if (/not found|profile/i.test(message))
    return tri(
      lang,
      "Conta não encontrada.",
      "Account not found.",
      "Cuenta no encontrada.",
    );
  return tri(
    lang,
    "Não foi possível salvar. Tente de novo.",
    "Could not save. Try again.",
    "No se pudo guardar. Inténtalo de nuevo.",
  );
}

/**
 * Who edits the list's games with its owner, managed by the owner.
 *
 * A search that suggests people as you type (the site's own people search),
 * the current collaborators with a way to remove each, and the limit said
 * out loud. The list's name, visibility and deletion stay the owner's; the
 * dialog says so, so nobody invites a person expecting to hand over the list.
 */
export function ListCollaboratorsControl({
  listId,
  ownerUsername,
  initial,
  lang,
}: {
  listId: string;
  ownerUsername: string;
  initial: ListCollaborator[];
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<ListCollaborator[]>(initial);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  useEffect(() => {
    const term = query.trim().replace(/^@/, "");
    if (term.length < 2) return;
    const ticket = ++asked.current;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const { data } = await settle(
        api.get<{ data: Person[] }>(
          `/search/people?${new URLSearchParams({ q: term, page: "1" })}`,
        ),
      );
      if (ticket !== asked.current) return;
      setSearching(false);
      setSuggestions((data ?? []).slice(0, 6));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const taken = new Set([
    ownerUsername.toLowerCase(),
    ...people.map((person) => person.username.toLowerCase()),
  ]);
  const shown =
    query.trim().replace(/^@/, "").length < 2
      ? []
      : suggestions.filter(
          (person) => !taken.has(person.username.toLowerCase()),
        );

  async function invite(username: string) {
    setBusy(username);
    setError(null);
    const { data, error: failed } = await settle(
      api.post<{ data: ListCollaborator[] }>(`/lists/${listId}/collaborators`, {
        username,
      }),
    );
    setBusy(null);
    if (failed || !data) {
      setError(failure(failed, lang));
      return;
    }
    setPeople(data);
    setQuery("");
    setSuggestions([]);
    router.refresh();
  }

  async function remove(person: ListCollaborator) {
    setBusy(person.profile_id);
    setError(null);
    const { data, error: failed } = await settle(
      api.delete<{ data: ListCollaborator[] }>(
        `/lists/${listId}/collaborators?profile_id=${person.profile_id}`,
      ),
    );
    setBusy(null);
    if (failed || !data) {
      setError(failure(failed, lang));
      return;
    }
    setPeople(data);
    router.refresh();
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        <Users size={14} aria-hidden />{" "}
        {tri(lang, "Colaboradores", "Collaborators", "Colaboradores")}
        {people.length > 0 && (
          <span className={tabCountClass()}>{people.length}</span>
        )}
      </button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="drawer-backdrop" />
          <Dialog.Content className="social-editor-dialog list-collab-dialog">
            <header>
              <div>
                <Dialog.Title>
                  {tri(lang, "Colaboradores", "Collaborators", "Colaboradores")}
                </Dialog.Title>
                <Dialog.Description>
                  {tri(
                    lang,
                    "Quem você convidar adiciona, remove e organiza os jogos com você. Nome, visibilidade e exclusão continuam só seus.",
                    "Whoever you invite adds, removes and arranges the games with you. The name, visibility and deletion stay yours.",
                    "Quien invites añade, quita y organiza los juegos contigo. El nombre, la visibilidad y la eliminación siguen siendo tuyos.",
                  )}
                </Dialog.Description>
              </div>
              <Dialog.Close aria-label={t.close}>
                <X size={19} />
              </Dialog.Close>
            </header>

            <div className="list-collab-body">
              <label className="list-collab-search">
                <Search size={15} aria-hidden />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={tri(
                    lang,
                    "Buscar por nome ou @usuário",
                    "Search by name or @username",
                    "Buscar por nombre o @usuario",
                  )}
                  aria-label={tri(
                    lang,
                    "Convidar alguém",
                    "Invite someone",
                    "Invitar a alguien",
                  )}
                  disabled={people.length >= LIMIT}
                  autoComplete="off"
                />
                {searching && (
                  <LoaderCircle className="spin" size={14} aria-hidden />
                )}
              </label>

              {shown.length > 0 && (
                <ul className="list-collab-suggestions" role="listbox">
                  {shown.map((person) => (
                    <li key={person.username}>
                      <button
                        type="button"
                        onClick={() => void invite(person.username)}
                        disabled={busy !== null}
                      >
                        <PersonAvatar person={person} size={30} />
                        <span className="list-collab-name">
                          <strong>
                            {person.display_name || `@${person.username}`}
                            {person.verified && <VerifiedMark size={13} />}
                          </strong>
                          <small>@{person.username}</small>
                        </span>
                        {busy === person.username ? (
                          <LoaderCircle
                            className="spin"
                            size={15}
                            aria-hidden
                          />
                        ) : (
                          <UserPlus size={15} aria-hidden />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {error && (
                <p className="social-form-error" role="alert">
                  {error}
                </p>
              )}

              <div className="list-collab-heading">
                <span>
                  {tri(lang, "Com acesso", "With access", "Con acceso")}
                </span>
                <small>
                  {people.length} {tri(lang, "de", "of", "de")} {LIMIT}
                </small>
              </div>
              {people.length ? (
                <ul className="list-collab-people">
                  {people.map((person) => (
                    <li key={person.profile_id}>
                      <PersonAvatar person={person} size={34} />
                      <span className="list-collab-name">
                        <strong>
                          {person.display_name || `@${person.username}`}
                          {person.verified && <VerifiedMark size={13} />}
                        </strong>
                        <small>@{person.username}</small>
                      </span>
                      <button
                        type="button"
                        className="list-collab-remove"
                        onClick={() => void remove(person)}
                        disabled={busy !== null}
                        aria-label={tri(
                          lang,
                          `Remover @${person.username}`,
                          `Remove @${person.username}`,
                          `Quitar a @${person.username}`,
                        )}
                      >
                        {busy === person.profile_id ? (
                          <LoaderCircle
                            className="spin"
                            size={14}
                            aria-hidden
                          />
                        ) : (
                          <X size={14} aria-hidden />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="list-collab-empty">
                  {tri(
                    lang,
                    "Ninguém ainda. Convide quem vai montar a lista com você.",
                    "Nobody yet. Invite whoever is building the list with you.",
                    "Nadie todavía. Invita a quien va a armar la lista contigo.",
                  )}
                </p>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/** For a collaborator: step out of a shared list, confirmed on a second click. */
export function LeaveSharedList({
  listId,
  viewerId,
  returnHref,
  lang,
}: {
  listId: string;
  viewerId: string;
  returnHref: string;
  lang: UiLang;
}) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  async function leave() {
    if (!armed) {
      setArmed(true);
      return;
    }
    setPending(true);
    const { error } = await settle(
      api.delete(`/lists/${listId}/collaborators?profile_id=${viewerId}`),
    );
    setPending(false);
    if (error) {
      setArmed(false);
      return;
    }
    router.push(returnHref);
    router.refresh();
  }
  return (
    <div className="list-owner-actions">
      <button
        type="button"
        onClick={() => void leave()}
        disabled={pending}
        data-armed={armed || undefined}
        aria-live="polite"
      >
        {pending ? (
          <LoaderCircle className="spin" size={14} aria-hidden />
        ) : (
          <LogOut size={14} aria-hidden />
        )}{" "}
        {armed
          ? tri(
              lang,
              "Confirmar saída?",
              "Confirm leaving?",
              "¿Confirmar salida?",
            )
          : tri(lang, "Sair da lista", "Leave the list", "Salir de la lista")}
      </button>
    </div>
  );
}

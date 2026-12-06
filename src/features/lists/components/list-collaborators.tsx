"use client";

import { Avatar } from "@/components/shared/avatar";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabCountClass } from "@/components/ui/tabs";
import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { LoaderCircle, LogOut, Search, UserPlus, Users, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { cn } from "@/shared/utils/utils";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import type { ListCollaborator } from "@/features/activity/content-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  LIST_PEOPLE_LIMIT as LIMIT,
  invitationDaysLeft,
  invitationRefusal,
  type ListRole,
  type PendingListInvitation,
} from "@/features/lists/list-invitations";
import {
  ListRoleSelect,
  listRoleHint,
  listRoleLabel,
} from "@/features/lists/components/list-role-select";

type Person = {
  id?: string;
  profile_id?: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
};

function failure(error: unknown, lang: UiLang) {
  const refusal = invitationRefusal(error);
  if (refusal === "limit")
    return tri(
      lang,
      `Limite de ${LIMIT} pessoas por lista, contando os convites pendentes.`,
      `A list holds up to ${LIMIT} people, pending invitations included.`,
      `Hasta ${LIMIT} personas por lista, contando las invitaciones pendientes.`,
    );
  if (refusal === "rate_limited")
    return tri(
      lang,
      "Você enviou muitos convites hoje. Tente de novo amanhã.",
      "You have sent many invitations today. Try again tomorrow.",
      "Enviaste muchas invitaciones hoy. Inténtalo de nuevo mañana.",
    );
  if (refusal === "already")
    return tri(
      lang,
      "Essa pessoa já colabora na lista.",
      "That person already collaborates on the list.",
      "Esa persona ya colabora en la lista.",
    );
  if (refusal === "not_found")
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
 * the current collaborators with a way to remove each, the invitations still
 * waiting with a way to take each back, and the limit said out loud. Picking
 * somebody sends an invitation (0155): they collaborate only once they
 * accept it, in the role chosen beside the search (0159), which the owner
 * changes later on each person's row. The list's name, visibility and
 * deletion stay the owner's; the dialog says so, so nobody invites a person
 * expecting to hand over the list.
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
  const [pending, setPending] = useState<PendingListInvitation[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<ListRole>("CONTRIBUTOR");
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

  // The invitations still waiting, read each time the dialog opens: they
  // change without the page (an answer, an expiry).
  useEffect(() => {
    if (!open) return;
    let current = true;
    void settle(
      api.get<{ data: PendingListInvitation[] }>(
        `/lists/${listId}/invitations`,
      ),
    ).then(({ data }) => {
      if (current && data) setPending(data);
    });
    return () => {
      current = false;
    };
  }, [open, listId]);

  const term = query.trim().replace(/^@/, "");
  const taken = new Set([
    ownerUsername.toLowerCase(),
    ...people.map((person) => person.username.toLowerCase()),
    ...pending.map((person) => person.username.toLowerCase()),
  ]);
  const count = people.length + pending.length;
  const shown =
    term.length < 2
      ? []
      : suggestions.filter(
          (person) => !taken.has(person.username.toLowerCase()),
        );

  async function invite(username: string) {
    setBusy(username);
    setError(null);
    setSent(null);
    const { data, error: failed } = await settle(
      api.post<{ data: PendingListInvitation[] }>(
        `/lists/${listId}/invitations`,
        { username, role: inviteRole },
      ),
    );
    setBusy(null);
    if (failed || !data) {
      setError(failure(failed, lang));
      return;
    }
    setPending(data);
    setSent(username);
    setQuery("");
    setSuggestions([]);
  }

  async function cancel(person: PendingListInvitation) {
    setBusy(person.profile_id);
    setError(null);
    setSent(null);
    const { data, error: failed } = await settle(
      api.delete<{ data: PendingListInvitation[] }>(
        `/lists/${listId}/invitations?profile_id=${person.profile_id}`,
      ),
    );
    setBusy(null);
    if (failed || !data) {
      setError(failure(failed, lang));
      return;
    }
    setPending(data);
  }

  async function changeRole(person: ListCollaborator, role: ListRole) {
    setBusy(person.profile_id);
    setError(null);
    setSent(null);
    const { data, error: failed } = await settle(
      api.patch<{ data: ListCollaborator[] }>(
        `/lists/${listId}/collaborators?profile_id=${person.profile_id}`,
        { role },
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
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <Users size={14} aria-hidden />{" "}
        {tri(lang, "Colaboradores", "Collaborators", "Colaboradores")}
        {people.length > 0 && (
          <span className={tabCountClass()}>{people.length}</span>
        )}
      </button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={editorDialogClass({ className: "list-collab-dialog" })}
          >
            <EditorDialogHeader
              title={tri(
                lang,
                "Colaboradores",
                "Collaborators",
                "Colaboradores",
              )}
              description={tri(
                lang,
                "Quem aceitar o seu convite monta a lista com você, como colaborador ou editor. Nome, visibilidade, pessoas e exclusão continuam só seus.",
                "Whoever accepts your invitation builds the list with you, as a contributor or an editor. The name, visibility, people and deletion stay yours.",
                "Quien acepte tu invitación arma la lista contigo, como colaborador o editor. El nombre, la visibilidad, las personas y la eliminación siguen siendo tuyos.",
              )}
              closeLabel={t.close}
            />

            <div className="list-collab-body grid-cols-[minmax(0,1fr)]">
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
                  disabled={count >= LIMIT}
                  autoComplete="off"
                />
                {/* A search left behind by a box emptied before it went
                    out never answers, so the spinner follows the box. */}
                {searching && term.length >= 2 && (
                  <LoaderCircle className="spin" size={14} aria-hidden />
                )}
              </label>

              <div className="flex items-center gap-2">
                <span className="text-11 text-muted">
                  {tri(lang, "Convidar como", "Invite as", "Invitar como")}
                </span>
                <ListRoleSelect
                  value={inviteRole}
                  onChange={setInviteRole}
                  label={tri(
                    lang,
                    "Papel de quem você convidar",
                    "Role of whoever you invite",
                    "Rol de quien invites",
                  )}
                  disabled={count >= LIMIT}
                  lang={lang}
                />
              </div>
              <p className="m-0 text-11 text-dim">
                {listRoleHint(inviteRole, lang)}
              </p>

              {shown.length > 0 && (
                <ul className="list-collab-suggestions" role="listbox">
                  {shown.map((person) => (
                    <li key={person.username}>
                      <button
                        type="button"
                        onClick={() => void invite(person.username)}
                        disabled={busy !== null}
                      >
                        <Avatar person={person} />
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
              {sent && !error && (
                <p className="m-0 text-11 text-dim" role="status">
                  {tri(
                    lang,
                    `Convite enviado para @${sent}. A pessoa entra na lista quando aceitar.`,
                    `Invitation sent to @${sent}. They join the list when they accept.`,
                    `Invitación enviada a @${sent}. Entra en la lista cuando acepte.`,
                  )}
                </p>
              )}

              <div className="mt-1 flex items-baseline justify-between">
                <span className={eyebrowClass}>
                  {tri(lang, "Com acesso", "With access", "Con acceso")}
                </span>
                <small className="text-10 text-muted tabular-nums">
                  {count} {tri(lang, "de", "of", "de")} {LIMIT}
                </small>
              </div>
              {people.length ? (
                <ul className="list-collab-people grid-cols-[minmax(0,1fr)]">
                  {people.map((person) => (
                    <li key={person.profile_id}>
                      <Avatar person={person} />
                      <span className="list-collab-name">
                        <strong>
                          {person.display_name || `@${person.username}`}
                          {person.verified && <VerifiedMark size={13} />}
                        </strong>
                        <small className="truncate">@{person.username}</small>
                      </span>
                      <ListRoleSelect
                        value={person.role ?? "CONTRIBUTOR"}
                        onChange={(role) => {
                          if (role !== (person.role ?? "CONTRIBUTOR"))
                            void changeRole(person, role);
                        }}
                        label={tri(
                          lang,
                          `Papel de @${person.username}`,
                          `@${person.username}'s role`,
                          `Rol de @${person.username}`,
                        )}
                        disabled={busy !== null}
                        lang={lang}
                      />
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

              {pending.length > 0 && (
                <>
                  <span className={cn(eyebrowClass, "mt-1")}>
                    {tri(
                      lang,
                      "Convites pendentes",
                      "Pending invitations",
                      "Invitaciones pendientes",
                    )}
                  </span>
                  <ul className="list-collab-people grid-cols-[minmax(0,1fr)]">
                    {pending.map((person) => {
                      const days = invitationDaysLeft(person.expires_at);
                      return (
                        <li key={person.profile_id}>
                          <Avatar person={person} />
                          <span className="list-collab-name">
                            <strong>
                              {person.display_name || `@${person.username}`}
                              {person.verified && <VerifiedMark size={13} />}
                            </strong>
                            <small className="[overflow-wrap:anywhere]">
                              @{person.username} ·{" "}
                              {tri(
                                lang,
                                days === 1
                                  ? "expira em 1 dia"
                                  : `expira em ${days} dias`,
                                days === 1
                                  ? "expires in 1 day"
                                  : `expires in ${days} days`,
                                days === 1
                                  ? "caduca en 1 día"
                                  : `caduca en ${days} días`,
                              )}
                            </small>
                          </span>
                          {person.role === "EDITOR" && (
                            <span className={statusPillClass()}>
                              {listRoleLabel(person.role, lang)}
                            </span>
                          )}
                          <span
                            className={statusPillClass({ tone: "warning" })}
                          >
                            {tri(lang, "Pendente", "Pending", "Pendiente")}
                          </span>
                          <button
                            type="button"
                            className="list-collab-remove"
                            onClick={() => void cancel(person)}
                            disabled={busy !== null}
                            aria-label={tri(
                              lang,
                              `Cancelar convite de @${person.username}`,
                              `Cancel @${person.username}'s invitation`,
                              `Cancelar la invitación de @${person.username}`,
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
                      );
                    })}
                  </ul>
                </>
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

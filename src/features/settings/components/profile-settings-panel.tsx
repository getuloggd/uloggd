"use client";
import {
  PROFILE_TEXT_LIMITS,
  type Profile,
} from "@/features/settings/profile-types";

import { getMediaUrl } from "@/features/media/media-url";

import { ShallowLink } from "@/components/shared/shallow-link";
import { avatarInitial } from "@/features/profile/avatar";
import { api, ApiError, settle } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { useApi } from "@/shared/hooks/use-api";

/* eslint-disable @next/next/no-img-element */

import {
  AlertTriangle,
  CheckCircle2,
  CircleUserRound,
  ImageIcon,
  LoaderCircle,
  Save,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import { FaInstagram, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { SteamIcon, TwitchIcon } from "@/components/shared/provider-icons";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import { LayoutDashboard, RotateCcw, Sparkle } from "lucide-react";
import { FramePicker } from "@/features/shop/components/frame-picker";
import Link from "next/link";
import { cn } from "@/shared/utils/utils";
import dynamic from "next/dynamic";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { FullEditor } from "@/components/shared/rich-text/lazy-full-editor";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import { dialectLimit, measureText } from "@/shared/text/markdown/dialects";
import {
  ProfileImageHistory,
  type ImageHistorySlot,
} from "./profile-image-history";
import {
  SettingsCard,
  SettingsResult,
  settingsButtonClass,
  settingsErrorClass,
  settingsLinkClass,
  settingsRemoveButtonClass,
} from "./settings-card";
import { useSettingsTabDirty } from "./settings-tab-state";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

const ImageCropDialog = dynamic(
  () =>
    import("@/features/settings/components/image-crop-dialog").then(
      (mod) => mod.ImageCropDialog,
    ),
  { ssr: false },
);

type ImageKind = "avatar" | "banner";

// People paste the whole profile URL ("instagram.com/foo",
// "https://youtube.com/@chan") or an @handle; the RPC only accepts the bare
// handle, so pull it out here instead of erroring on a reasonable input.
function socialHandle(raw: string): string {
  let value = raw.trim();
  if (!value) return "";
  const url = /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.[a-z.]{2,}\/(.+)$/i.exec(
    value,
  );
  if (url) {
    const parts = url[1].split(/[/?#]/).filter(Boolean);
    // Prefer an @handle segment (youtube.com/@chan) over a leading path like /c/.
    value = parts.find((part) => part.startsWith("@")) ?? parts[0] ?? "";
  }
  return value.split(/[/?#]/)[0].replace(/^@+/, "").trim();
}

/**
 * The failure notice for one picture, drawn inside that picture's own card.
 *
 * Its own component because the avatar and the banner sit in different places
 * in the markup, and the whole point of the fix is that the message appears
 * beside the control that produced it. Drawn as every settings card draws a
 * failure (`settingsErrorClass`).
 */
function ImageError({
  error,
  kind,
}: {
  error: { kind: ImageKind; text: string } | null;
  kind: ImageKind;
}) {
  if (!error || error.kind !== kind) return null;
  return (
    <p className={settingsErrorClass} role="alert">
      <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
      {error.text}
    </p>
  );
}

/**
 * What just happened to a picture, in its card: the crop dialog closes on
 * success, and a picture that changed with nothing said about it read as
 * maybe having changed. The card's result line, as every settings card
 * says one.
 */
function ImageNotice({
  notice,
  kind,
}: {
  notice: { kind: ImageKind; text: string } | null;
  kind: ImageKind;
}) {
  return (
    <SettingsResult>{notice?.kind === kind && notice.text}</SettingsResult>
  );
}

const L = PROFILE_TEXT_LIMITS;

const SOCIAL_RULES = {
  youtube: new RegExp(`^[A-Za-z0-9._-]{1,${L.youtube_username}}$`),
  instagram: new RegExp(`^[A-Za-z0-9._]{1,${L.instagram_username}}$`),
  twitter: new RegExp(`^[A-Za-z0-9_]{1,${L.twitter_username}}$`),
} as const;

/**
 * How many characters a field holds out of how many it can. Hidden from the
 * field's name (the label would otherwise read "Nome de exibição 12/60") and
 * attached as its description instead, so it is read once, after the name.
 */
function FieldCounter({
  id,
  value,
  max,
}: {
  id: string;
  value: number;
  max: number;
}) {
  return (
    <small id={id} aria-hidden>
      {value}/{max}
    </small>
  );
}

/**
 * Whether a field of the details form is past what the save accepts. The
 * bio and the thought are counted as their dialect counts them, as
 * `PATCH /api/v1/profile` and `update_profile_settings` do: code points
 * after trimming (`measureText`), so an emoji is one. Counted in UTF-16
 * units, a bio of 500 emoji was refused here as 1000 when the route takes
 * it. The thought is one line, as the database requires.
 */
export function detailsOverLimit(values: {
  displayName: string;
  pronouns: string;
  bio: string;
  thought: string;
}) {
  return (
    values.displayName.length > L.display_name ||
    values.pronouns.length > L.pronouns ||
    measureText("bio", values.bio) > L.bio ||
    measureText("thought", values.thought) > L.thought ||
    /[\r\n]/.test(values.thought)
  );
}

/** What the details form holds when it is as saved. */
function savedDetails(profile: Profile) {
  return {
    displayName: profile.display_name ?? "",
    pronouns: profile.pronouns ?? "",
    thought: profile.thought ?? "",
    bio: profile.bio ?? "",
    youtube: profile.youtube_username ?? "",
    instagram: profile.instagram_username ?? "",
    twitter: profile.twitter_username ?? "",
  };
}

/** The field a refused save was about, named the way the form names it. */
function fieldLabel(field: keyof typeof L, lang: UiLang) {
  switch (field) {
    case "display_name":
      return tri(lang, "Nome de exibição", "Display name", "Nombre visible");
    case "pronouns":
      return tri(lang, "Pronomes", "Pronouns", "Pronombres");
    case "bio":
      return "Bio";
    case "thought":
      return tri(
        lang,
        "Pensamento atual",
        "Current thought",
        "Pensamiento actual",
      );
    case "youtube_username":
      return "YouTube";
    case "instagram_username":
      return "Instagram";
    case "twitter_username":
      return "X";
  }
}

/**
 * The reason a save was refused, by field when the API says which. Every
 * refusal used to read "Nada foi alterado, tente de novo", which for a field
 * over its limit was advice that could never work.
 */
function saveErrorText(error: unknown, lang: UiLang) {
  if (error instanceof ApiError && error.code === "invalid_request") {
    const field = (Object.keys(L) as Array<keyof typeof L>).find((name) =>
      error.message.startsWith(`${name} `),
    );
    if (field)
      return tri(
        lang,
        `${fieldLabel(field, lang)}: passou do limite de ${L[field]} caracteres.`,
        `${fieldLabel(field, lang)}: over the ${L[field]}-character limit.`,
        `${fieldLabel(field, lang)}: supera el límite de ${L[field]} caracteres.`,
      );
    return tri(
      lang,
      "Algum campo não foi aceito. Confira os limites e os nomes de usuário.",
      "A field was not accepted. Check the limits and the usernames.",
      "Algún campo no fue aceptado. Revisa los límites y los nombres de usuario.",
    );
  }
  return tri(
    lang,
    "Não foi possível salvar. Nada foi alterado, tente de novo.",
    "Could not save. Nothing changed, try again.",
    "No se pudo guardar. Nada cambió, inténtalo de nuevo.",
  );
}

export function ProfileSettingsPanel({
  initial,
  lang,
}: {
  initial: Profile;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [detailsDirty, setDetailsDirty] = useState(false);
  const [profile, setProfile] = useState(initial);
  // What the fields hold right now, for their counters and for the preview in
  // the avatar card. Every field is drawn from it, so "Reverter" puts the
  // saved values back here: the bio and the thought are rich text fields,
  // which follow their value and not the form's native reset.
  const [draft, setDraft] = useState(() => savedDetails(initial));
  const [drawer, setDrawer] = useState(initial.drawer ?? "");
  const [savedDrawer, setSavedDrawer] = useState(initial.drawer ?? "");
  const [drawerMessage, setDrawerMessage] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [crop, setCrop] = useState<{
    source: string;
    file: File;
    kind: ImageKind;
  } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Separate from the form's own error on purpose. The images live in the
  // other column, and a cooldown or a rejected file used to render beside the
  // "Save profile" button, where it read as the form having failed and left
  // the picture that actually failed saying nothing.
  const [imageError, setImageError] = useState<{
    kind: ImageKind;
    text: string;
  } | null>(null);
  const [imageNotice, setImageNotice] = useState<{
    kind: ImageKind;
    text: string;
  } | null>(null);
  // Read here rather than inside each strip, so a change made in this panel
  // can ask again at once: an upload moves the previous picture into history.
  const avatarHistory = useApi<{ data: ImageHistorySlot[] }>(
    "/profile/images?kind=AVATAR",
    { keepPrevious: true },
  );
  const bannerHistory = useApi<{ data: ImageHistorySlot[] }>(
    "/profile/images?kind=BANNER",
    { keepPrevious: true },
  );
  useEffect(
    () => () => {
      if (crop) URL.revokeObjectURL(crop.source);
    },
    [crop],
  );
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  // Where focus lands when "Usadas antes" leaves from under it.
  const avatarButton = useRef<HTMLButtonElement>(null);
  const bannerButton = useRef<HTMLButtonElement>(null);
  const drawerDirty = drawer.trim() !== savedDrawer.trim();
  // The dot on the Perfil tab, so a draft left here is visible from the others.
  useSettingsTabDirty(detailsDirty || drawerDirty);

  // A change in any field: typing after a save is a new change, so the
  // "saved" line goes, or it would keep saying so over edits that are not.
  function edited() {
    setDetailsDirty(true);
    setMessage(null);
    setError(null);
  }

  // Each field says it changed, rather than the form hearing its input
  // events: an editor's paste or emoji changes the text with none.
  function edit(field: keyof typeof draft) {
    return (value: string) => {
      setDraft((current) => ({ ...current, [field]: value }));
      edited();
    };
  }

  function imageChanged(kind: ImageKind, url: string | null, text: string) {
    setProfile((current) => ({
      ...current,
      [kind === "avatar" ? "avatar_url" : "banner_url"]: url,
    }));
    setImageNotice({ kind, text });
    (kind === "avatar" ? avatarHistory : bannerHistory).reload();
    router.refresh();
  }

  function chooseImage(file: File | undefined, kind: ImageKind) {
    if (!file || pending) return;
    if (
      !file.type.match(/^image\/(jpeg|png|webp|gif|avif)$/) ||
      file.size > 15 * 1024 * 1024
    ) {
      setImageError({
        kind,
        text: tri(
          lang,
          "Escolha uma imagem JPG, PNG, WebP, GIF ou AVIF de até 15 MB.",
          "Choose a JPG, PNG, WebP, GIF, or AVIF image up to 15 MB.",
          "Elige una imagen JPG, PNG, WebP, GIF o AVIF de hasta 15 MB.",
        ),
      });
      return;
    }
    setImageError(null);
    setImageNotice(null);
    setCrop({ source: URL.createObjectURL(file), file, kind });
  }

  function onFile(event: React.ChangeEvent<HTMLInputElement>, kind: ImageKind) {
    const file = event.target.files?.[0];
    // Emptied right away, so choosing the same file again after cancelling
    // the crop is still a change the input reports.
    event.target.value = "";
    chooseImage(file, kind);
  }

  async function saveDetails(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const displayName = String(values.get("displayName") ?? "").trim();
    const pronouns = String(values.get("pronouns") ?? "").trim();
    const bio = String(values.get("bio") ?? "").trim();
    const currentThought = String(values.get("thought") ?? "").trim();
    const youtube = socialHandle(String(values.get("youtube") ?? ""));
    const instagram = socialHandle(String(values.get("instagram") ?? ""));
    const twitter = socialHandle(String(values.get("twitter") ?? ""));
    if (
      detailsOverLimit({ displayName, pronouns, bio, thought: currentThought })
    ) {
      setError(
        tri(
          lang,
          "Algum campo passou do limite de caracteres. O contador de cada campo mostra qual.",
          "A field is over its character limit. Each field's counter shows which.",
          "Algún campo supera su límite de caracteres. El contador de cada campo muestra cuál.",
        ),
      );
      return;
    }
    // A specific message beats the generic "could not save" when a handle still
    // has stray characters after extraction.
    const badSocial = (
      [
        [youtube, SOCIAL_RULES.youtube, "YouTube"],
        [instagram, SOCIAL_RULES.instagram, "Instagram"],
        [twitter, SOCIAL_RULES.twitter, "X"],
      ] as const
    ).find(([value, rule]) => value && !rule.test(value));
    if (badSocial) {
      setError(
        tri(
          lang,
          `Usuário do ${badSocial[2]} inválido. Use só o @ ou o nome de usuário.`,
          `Invalid ${badSocial[2]} username. Use just the @ or the handle.`,
          `Usuario de ${badSocial[2]} inválido. Usa solo el @ o el nombre de usuario.`,
        ),
      );
      return;
    }
    setPending("details");
    setError(null);
    setMessage(null);
    const { data, error: actionError } = await settle(
      api.patch<{ data: Record<string, unknown> }>("/profile", {
        display_name: displayName,
        pronouns,
        bio,
        thought: currentThought,
        youtube_username: youtube,
        instagram_username: instagram,
        twitter_username: twitter,
      }),
    );
    if (actionError || !data) setError(saveErrorText(actionError, lang));
    else {
      setProfile((current) => ({
        ...current,
        display_name: displayName || null,
        pronouns: pronouns || null,
        bio: bio || null,
        thought: currentThought || null,
        youtube_username: youtube.replace(/^@/, "") || null,
        instagram_username: instagram.replace(/^@/, "") || null,
        twitter_username: twitter.replace(/^@/, "") || null,
      }));
      setMessage(
        tri(
          lang,
          "Perfil salvo e já visível para todo mundo.",
          "Profile saved and already visible to everyone.",
          "Perfil guardado y ya visible para todos.",
        ),
      );
      setDetailsDirty(false);
      router.refresh();
    }
    setPending(null);
  }

  async function saveDrawer() {
    if (pending) return;
    const next = drawer.trim();
    if (next.length > 10000) {
      // Says how far over, not just that it is over: "too long" leaves the
      // person deleting blindly until it stops complaining.
      const over = next.length - 10000;
      setDrawerError(
        tri(
          lang,
          `A vitrine tem ${next.length.toLocaleString("pt-BR")} caracteres, ${over.toLocaleString("pt-BR")} acima do limite de 10.000.`,
          `The showcase is ${next.length.toLocaleString("en")} characters, ${over.toLocaleString("en")} over the 10,000 limit.`,
          `La vitrina tiene ${next.length.toLocaleString("es")} caracteres, ${over.toLocaleString("es")} por encima del límite de 10.000.`,
        ),
      );
      return;
    }
    setPending("drawer");
    setDrawerError(null);
    setDrawerMessage(null);
    const { data, error: actionError } = await settle(
      api.patch<{ data: Record<string, unknown> }>("/profile", {
        drawer: next,
      }),
    );
    if (actionError || !data)
      setDrawerError(
        tri(
          lang,
          "Não foi possível salvar a vitrine. Nada foi alterado, tente de novo.",
          "Could not save the showcase. Nothing changed, try again.",
          "No se pudo guardar la vitrina. Nada cambió, inténtalo de nuevo.",
        ),
      );
    else {
      setProfile((current) => ({ ...current, drawer: next || null }));
      setSavedDrawer(next);
      setDrawerMessage(
        tri(
          lang,
          "Vitrine salva e já visível no seu perfil.",
          "Showcase saved and already live on your profile.",
          "Vitrina guardada y ya visible en tu perfil.",
        ),
      );
      router.refresh();
    }
    setPending(null);
  }

  /**
   * Applies a picture the account used before. Goes through the same endpoint
   * as an upload with a `reuse` flag rather than writing the column directly,
   * so the history and the profile stay written by one place.
   */
  async function reuseImage(kind: ImageKind, url: string) {
    if (pending) return;
    setPending(kind);
    setImageError(null);
    setImageNotice(null);
    try {
      const response = await viewerFetch("/api/profile/image", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, url }),
      });
      if (response.status === 429) {
        // Reusing an old picture is still a change everybody else sees, so it
        // shares the same allowance and needs the same message. A 429 from a
        // proxy has no JSON body, so the wait falls back to a minute.
        const { retryAfter } = (await response.json().catch(() => ({}))) as {
          retryAfter?: number;
        };
        const minutes = Math.max(1, Math.ceil((retryAfter ?? 60) / 60));
        setImageError({
          kind,
          text: tri(
            lang,
            `Você trocou de imagem muitas vezes seguidas. Tente de novo em ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
            `You changed images too many times in a row. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
            `Cambiaste de imagen demasiadas veces seguidas. Inténtalo en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
          ),
        });
      } else if (response.status === 422)
        setImageError({
          kind,
          text: tri(
            lang,
            "Esta imagem antiga foi recusada pela verificação de conteúdo do servidor.",
            "The server content check refused this previous image.",
            "La verificación de contenido del servidor rechazó esta imagen anterior.",
          ),
        });
      else if (!response.ok) throw new Error("reuse_failed");
      else
        imageChanged(
          kind,
          url,
          kind === "avatar"
            ? tri(
                lang,
                "Avatar anterior de volta no perfil.",
                "Previous avatar back on your profile.",
                "Avatar anterior de vuelta en tu perfil.",
              )
            : tri(
                lang,
                "Banner anterior de volta no perfil.",
                "Previous banner back on your profile.",
                "Banner anterior de vuelta en tu perfil.",
              ),
        );
    } catch {
      // A dropped connection used to leave `pending` set, which disabled
      // every picture button and "Salvar perfil" until a reload.
      setImageError({
        kind,
        text: tri(
          lang,
          "Não foi possível usar esta imagem.",
          "Could not use this image.",
          "No se pudo usar esta imagen.",
        ),
      });
    } finally {
      setPending(null);
    }
  }

  async function removeImage(kind: ImageKind) {
    if (pending) return;
    setPending(kind);
    setImageError(null);
    setImageNotice(null);
    try {
      const response = await viewerFetch(`/api/profile/image?kind=${kind}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("remove_failed");
      imageChanged(
        kind,
        null,
        kind === "avatar"
          ? tri(
              lang,
              "Avatar removido. Ele continua em Usadas antes.",
              "Avatar removed. It stays under Used before.",
              "Avatar quitado. Sigue en Usadas antes.",
            )
          : tri(
              lang,
              "Banner removido. Ele continua em Usadas antes.",
              "Banner removed. It stays under Used before.",
              "Banner quitado. Sigue en Usadas antes.",
            ),
      );
    } catch {
      setImageError({
        kind,
        text: tri(
          lang,
          "Não foi possível remover a imagem.",
          "Could not remove the image.",
          "No se pudo quitar la imagen.",
        ),
      });
    } finally {
      setPending(null);
    }
  }

  const previewName = draft.displayName.trim() || `@${profile.username}`;
  const previewPronouns = draft.pronouns.trim();
  const previewThought = draft.thought.trim();
  const previewBio = draft.bio.trim();

  return (
    <div className="profile-settings-content min-w-0">
      <UnsavedChangesGuard lang={lang} dirty={detailsDirty || drawerDirty} />
      {/* Where the page's arrangement is changed, next to what is on it. The
          same card as every other tab's, with its one action in the body,
          as the export card has it. */}
      <SettingsCard
        id="profile-layout-title"
        icon={LayoutDashboard}
        title={tri(
          lang,
          "Layout do perfil",
          "Profile layout",
          "Diseño del perfil",
        )}
        description={tri(
          lang,
          "Escolha as partes do seu perfil, organize em colunas e decida o que aparece no celular, no tablet e no computador.",
          "Choose the parts of your profile, arrange them in columns and decide what shows on a phone, a tablet and a computer.",
          "Elige las partes de tu perfil, ordénalas en columnas y decide qué aparece en el móvil, la tableta y el ordenador.",
        )}
        className="col-span-full"
      >
        <Link
          href={`/${lang}/studio`}
          data-ui
          className={cn(settingsButtonClass, "justify-self-start")}
        >
          {tri(lang, "Personalizar", "Customize", "Personalizar")}
        </Link>
      </SettingsCard>
      {/* The tab's cards are the card every tab draws: an icon tile, the
          title and its line over a divider, the controls in the body. The
          form, the pictures and the showcase kept a box of their own (11px
          corners, a 16px title, no icon) beside the layout card's. On a phone
          the card lets its save row stick to the bottom of the screen, which
          a clipping card would hold in place. */}
      <SettingsCard
        id="profile-details-title"
        icon={UserRound}
        title={tri(
          lang,
          "Informações públicas",
          "Public information",
          "Información pública",
        )}
        description={tri(
          lang,
          "Nome de exibição, pronomes e bio aparecem no seu perfil. Todos são opcionais.",
          "Display name, pronouns, and bio appear on your profile. All are optional.",
          "El nombre visible, los pronombres y la bio aparecen en tu perfil. Todos son opcionales.",
        )}
        className="max-sm:overflow-visible"
      >
        <form
          className="profile-details-form grid min-w-0 gap-4"
          aria-labelledby="profile-details-title"
          onSubmit={saveDetails}
        >
          <label>
            <span className="profile-field-label">
              <span>
                {tri(
                  lang,
                  "Nome de exibição",
                  "Display name",
                  "Nombre visible",
                )}
              </span>
              <FieldCounter
                id="profile-display-name-count"
                value={draft.displayName.length}
                max={L.display_name}
              />
            </span>
            <input
              name="displayName"
              value={draft.displayName}
              maxLength={L.display_name}
              aria-describedby="profile-display-name-count"
              onChange={(event) => edit("displayName")(event.target.value)}
              placeholder={tri(
                lang,
                "Como você quer ser chamado",
                "How you want to be known",
                "Cómo quieres que te llamen",
              )}
            />
          </label>
          <label>
            <span className="profile-field-label">
              <span>{tri(lang, "Pronomes", "Pronouns", "Pronombres")}</span>
              <FieldCounter
                id="profile-pronouns-count"
                value={draft.pronouns.length}
                max={L.pronouns}
              />
            </span>
            <input
              name="pronouns"
              value={draft.pronouns}
              maxLength={L.pronouns}
              aria-describedby="profile-pronouns-count"
              onChange={(event) => edit("pronouns")(event.target.value)}
              placeholder={tri(
                lang,
                "Ex.: ele/dele, ela/dela, elu/delu",
                "E.g. he/him, she/her, they/them",
                "Ej.: él, ella, elle",
              )}
            />
          </label>
          {/* The thought and the bio are rich text (bold, italic, @mentions,
              emoji), each with its counter in its footer, counted as the
              save counts them. The thought is one line: Enter saves the
              form through "Salvar perfil", as Enter in the other fields
              does, and a pasted line break becomes a space. Its hint sits
              at the footer's start and describes the field. The labels
              keep the weight of the form's other labels. */}
          <CompactField
            id="profile-thought"
            name="thought"
            value={draft.thought}
            onChange={edit("thought")}
            dialect="thought"
            maxLength={L.thought}
            lang={lang}
            label={
              <span className="font-medium">
                {tri(
                  lang,
                  "Pensamento atual",
                  "Current thought",
                  "Pensamiento actual",
                )}
              </span>
            }
            describedBy="profile-thought-hint"
            placeholder={tri(
              lang,
              "O que está passando pela sua cabeça?",
              "What's on your mind?",
              "¿Qué estás pensando?",
            )}
            start={
              <small
                id="profile-thought-hint"
                className="min-w-0 text-11 font-[450] text-muted"
                aria-hidden
              >
                {tri(
                  lang,
                  "Aparece em um balão sobre seu avatar.",
                  "Appears in a bubble above your avatar.",
                  "Aparece en un globo sobre tu avatar.",
                )}
              </small>
            }
          />
          <CompactField
            id="profile-bio"
            name="bio"
            value={draft.bio}
            onChange={edit("bio")}
            dialect="bio"
            maxLength={L.bio}
            rows={5}
            lang={lang}
            label={<span className="font-medium">Bio</span>}
            placeholder={tri(
              lang,
              "Conte um pouco sobre você e os jogos que gosta.",
              "Share a little about yourself and the games you enjoy.",
              "Cuenta un poco sobre ti y los juegos que te gustan.",
            )}
          />
          {/* Flush with the fields above it: the box used to sit 20px further
            in than every other field of the form. Six tracks so five fields
            make two full rows: the three you type into span two each, the
            two filled in from Conexões span three each. */}
          <fieldset className="m-0 mt-1 grid min-w-0 grid-cols-1 gap-2.5 rounded-9 border border-edge p-4 sm:grid-cols-6">
            <legend className="px-1.5 text-11 font-[620] text-fg">
              {tri(lang, "Redes sociais", "Social networks", "Redes sociales")}
            </legend>
            <p className="col-span-full m-0 mb-1 text-11 text-muted">
              {tri(
                lang,
                "Informe apenas o nome de usuário. Os links são montados automaticamente.",
                "Enter only the username. Links are built automatically.",
                "Escribe solo el nombre de usuario. Los enlaces se construyen automáticamente.",
              )}
            </p>
            {/* Present but not typeable. A handle written by hand is a claim
              about yourself, and these two have to come from the service;
              leaving the rows out entirely made it look like they were not
              supported, while a locked field says plainly that it is filled
              in elsewhere and shows the account once it is. */}
            <label className="profile-social-locked grid-cols-[16px_1fr] items-center sm:col-span-3">
              <TwitchIcon className="flex-none" size={14} aria-hidden /> Twitch
              <input
                className="col-span-full"
                name="twitch"
                value={profile.twitch_username ?? ""}
                disabled
                readOnly
                placeholder={tri(
                  lang,
                  "Conecte sua conta",
                  "Connect your account",
                  "Conecta tu cuenta",
                )}
              />
            </label>
            <label className="profile-social-locked grid-cols-[16px_1fr] items-center sm:col-span-3">
              <SteamIcon className="flex-none" size={14} aria-hidden /> Steam
              <input
                className="col-span-full"
                name="steam"
                // The display name when there is one, the numeric id otherwise:
                // without a Steam API key there is no nickname to show, and an
                // empty box would read as "not connected" when it is.
                value={profile.steam_username ?? profile.steam_id ?? ""}
                disabled
                readOnly
                placeholder={tri(
                  lang,
                  "Conecte sua conta",
                  "Connect your account",
                  "Conecta tu cuenta",
                )}
              />
            </label>
            {/* Last in the fieldset, under the fields it is talking about. */}
            <p className="col-span-full order-1 m-0 text-11 text-muted">
              <ShallowLink
                href={`/${lang}/settings?tab=connections`}
                className={settingsLinkClass}
                data-ui
              >
                {tri(
                  lang,
                  "Gerenciar em Conexões",
                  "Manage in Connections",
                  "Gestionar en Conexiones",
                )}
              </ShallowLink>
              {" · "}
              {tri(
                lang,
                "Twitch e Steam são verificadas por elas mesmas, por isso não se escreve aqui.",
                "Twitch and Steam are verified by those services, which is why they are not typed here.",
                "Twitch y Steam las verifican esos servicios, por eso no se escriben aquí.",
              )}
            </p>
            <label className="grid-cols-[16px_1fr] items-center sm:col-span-2">
              <FaYoutube className="flex-none" size={15} aria-hidden /> YouTube
              <input
                className="col-span-full"
                name="youtube"
                value={draft.youtube}
                onChange={(event) => edit("youtube")(event.target.value)}
                maxLength={L.youtube_username}
                placeholder={tri(lang, "seucanal", "yourchannel", "tucanal")}
              />
            </label>
            <label className="grid-cols-[16px_1fr] items-center sm:col-span-2">
              <FaInstagram className="flex-none" size={15} aria-hidden />{" "}
              Instagram
              <input
                className="col-span-full"
                name="instagram"
                value={draft.instagram}
                onChange={(event) => edit("instagram")(event.target.value)}
                maxLength={L.instagram_username}
                placeholder={tri(lang, "seuusuario", "yourhandle", "tuusuario")}
              />
            </label>
            <label className="grid-cols-[16px_1fr] items-center sm:col-span-2">
              <FaXTwitter className="flex-none" size={14} aria-hidden /> Twitter
              / X
              <input
                className="col-span-full"
                name="twitter"
                value={draft.twitter}
                onChange={(event) => edit("twitter")(event.target.value)}
                maxLength={L.twitter_username}
                placeholder={tri(lang, "seuusuario", "yourhandle", "tuusuario")}
              />
            </label>
          </fieldset>
          {/* On a phone the form runs several screens long, so once there is
            something to save its row stays at the bottom of the screen
            rather than waiting below the last field. */}
          <div
            className={cn(
              "profile-form-footer",
              (detailsDirty || pending === "details" || error) &&
                "max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-4 max-sm:border-t max-sm:border-line max-sm:bg-panel max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(12px,env(safe-area-inset-bottom))]",
            )}
          >
            {/* Beside the button that caused it. The save error used to render
              down in the image section, so pressing Save at the top of the
              form put the reason for the failure off screen. */}
            <span
              className="settings-save-status"
              data-state={
                pending === "details"
                  ? "saving"
                  : error
                    ? "error"
                    : message
                      ? "saved"
                      : detailsDirty
                        ? "dirty"
                        : undefined
              }
              role={error ? "alert" : "status"}
            >
              {pending === "details" ? (
                <>
                  <LoaderCircle className="spin" size={13} aria-hidden />
                  {t.saving}
                </>
              ) : error ? (
                <>
                  <AlertTriangle size={18} aria-hidden />
                  {error}
                </>
              ) : message ? (
                <>
                  <CheckCircle2 size={13} aria-hidden />
                  {message}
                </>
              ) : detailsDirty ? (
                t.unsavedChanges
              ) : null}
            </span>
            <div className="profile-form-actions">
              {detailsDirty && (
                <button
                  type="button"
                  className={settingsRemoveButtonClass}
                  data-ui
                  onClick={() => {
                    // Every field back to the profile as saved. Not the native
                    // reset of the form: the rich text fields draw their value,
                    // and reset would only touch the input behind each one.
                    setDraft(savedDetails(profile));
                    setDetailsDirty(false);
                    setMessage(null);
                    setError(null);
                  }}
                >
                  <RotateCcw size={14} aria-hidden />
                  {t.revert}
                </button>
              )}
              <button
                type="submit"
                className={settingsButtonClass}
                data-ui
                disabled={Boolean(pending)}
              >
                {pending === "details" && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {pending !== "details" && <Save size={14} aria-hidden />}
                {tri(lang, "Salvar perfil", "Save profile", "Guardar perfil")}
              </button>
            </div>
          </div>
        </form>
      </SettingsCard>

      <div className="profile-settings-side">
        <SettingsCard
          id="profile-avatar-title"
          icon={CircleUserRound}
          title={tri(
            lang,
            "Avatar do perfil",
            "Profile avatar",
            "Avatar del perfil",
          )}
          description={tri(
            lang,
            "A imagem que identifica você em todo o uloggd.",
            "The image that identifies you across uloggd.",
            "La imagen que te identifica en todo uloggd.",
          )}
        >
          <div className="flex min-w-0 items-center gap-3.5 sm:gap-4.5">
            <div className="profile-avatar-preview flex-none">
              {profile.avatar_url ? (
                <img src={getMediaUrl(profile.avatar_url)} alt="" />
              ) : (
                <span>{avatarInitial(profile)}</span>
              )}
            </div>
            {/* The identity as it will read, from what the form holds right
                now: people used to save just to see how it looked. No
                "Prévia" over it while the form is dirty: the form's foot
                says "Alterações não salvas" at that moment. */}
            <div className="min-w-0">
              <strong className="block truncate text-13 font-semibold">
                {previewName}
              </strong>
              <span className="profile-settings-handle truncate">
                @{profile.username}
                {previewPronouns && ` · ${previewPronouns}`}
              </span>
              {/* Drawn as the profile draws them, bold and mentions
                  included, rather than with their Markdown showing. */}
              {previewThought && (
                <RichText
                  text={previewThought}
                  dialect="thought"
                  lang={lang}
                  className="mt-2 w-fit max-w-full rounded-full border border-edge bg-raised px-2.5 py-1 text-11 text-dim [&>p]:truncate"
                />
              )}
              {previewBio && (
                <RichText
                  text={previewBio}
                  dialect="bio"
                  lang={lang}
                  className="mt-2 line-clamp-3 text-11 leading-normal text-muted"
                />
              )}
              <div className="mt-2.75 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  ref={avatarButton}
                  className={settingsButtonClass}
                  data-ui
                  onClick={() => avatarInput.current?.click()}
                  disabled={Boolean(pending)}
                >
                  {pending === "avatar" ? (
                    <LoaderCircle className="spin" size={14} aria-hidden />
                  ) : (
                    <Upload size={14} aria-hidden />
                  )}
                  {profile.avatar_url
                    ? tri(
                        lang,
                        "Trocar avatar",
                        "Change avatar",
                        "Cambiar avatar",
                      )
                    : tri(
                        lang,
                        "Enviar avatar",
                        "Upload avatar",
                        "Subir avatar",
                      )}
                </button>
                {profile.avatar_url && (
                  <button
                    type="button"
                    className={settingsRemoveButtonClass}
                    data-ui
                    onClick={() => void removeImage("avatar")}
                    disabled={Boolean(pending)}
                  >
                    <Trash2 size={14} aria-hidden />
                    {t.remove}
                  </button>
                )}
              </div>
            </div>
          </div>
          {/* Below the row rather than inside it: the preview and the
              details are a flex row, so a strip of thumbnails placed in the
              right column gets squeezed beside the avatar instead of running
              the width of the card. */}
          <ProfileImageHistory
            kind="AVATAR"
            read={avatarHistory}
            current={getMediaUrl(profile.avatar_url)}
            onSelect={(url) => reuseImage("avatar", url)}
            focusFallback={avatarButton}
            lang={lang}
          />
          <small className="block text-11 leading-normal text-muted">
            {tri(
              lang,
              "Recomendado: 512×512px · Máx. 15 MB · JPG, PNG, WebP, GIF ou AVIF",
              "Recommended: 512×512px · Max 15 MB · JPG, PNG, WebP, GIF, or AVIF",
              "Recomendado: 512×512px · Máx. 15 MB · JPG, PNG, WebP, GIF o AVIF",
            )}
          </small>
          <ImageNotice notice={imageNotice} kind="avatar" />
          <ImageError error={imageError} kind="avatar" />
        </SettingsCard>

        <SettingsCard
          id="profile-frame-title"
          icon={Sparkle}
          title={tri(
            lang,
            "Moldura do avatar",
            "Avatar frame",
            "Marco del avatar",
          )}
          description={tri(
            lang,
            "As molduras da Loja que você tem, em volta da sua foto.",
            "The shop frames you own, around your picture.",
            "Los marcos de la Tienda que tienes, alrededor de tu foto.",
          )}
        >
          <FramePicker
            lang={lang}
            wearer={{
              username: profile.username,
              display_name: profile.display_name,
              avatar_url: profile.avatar_url,
            }}
          />
        </SettingsCard>

        <SettingsCard
          id="profile-banner-title"
          icon={ImageIcon}
          title={tri(
            lang,
            "Banner do perfil",
            "Profile banner",
            "Banner del perfil",
          )}
          description={tri(
            lang,
            "Uma imagem panorâmica para o cabeçalho do seu perfil.",
            "A wide image for your profile header.",
            "Una imagen panorámica para la cabecera de tu perfil.",
          )}
        >
          {/* The profile's header in its own proportion, at most 220px
              tall, the picture cropped to it. */}
          <div className="relative grid aspect-[8/3] max-h-55 w-full place-items-center overflow-hidden rounded-9 border border-edge bg-inset text-muted">
            {profile.banner_url ? (
              <img
                className="size-full object-cover"
                src={getMediaUrl(profile.banner_url)}
                alt=""
              />
            ) : (
              <ImageIcon size={28} aria-hidden />
            )}
          </div>
          <ProfileImageHistory
            kind="BANNER"
            read={bannerHistory}
            current={getMediaUrl(profile.banner_url)}
            onSelect={(url) => reuseImage("banner", url)}
            focusFallback={bannerButton}
            lang={lang}
          />
          <div className="flex flex-wrap items-center gap-1.75 max-sm:items-stretch">
            <button
              type="button"
              ref={bannerButton}
              className={cn(settingsButtonClass, "max-sm:flex-1")}
              data-ui
              onClick={() => bannerInput.current?.click()}
              disabled={Boolean(pending)}
            >
              {pending === "banner" ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Upload size={15} aria-hidden />
              )}
              {profile.banner_url
                ? tri(lang, "Trocar banner", "Change banner", "Cambiar banner")
                : tri(lang, "Enviar banner", "Upload banner", "Subir banner")}
            </button>
            {profile.banner_url && (
              <button
                type="button"
                className={cn(settingsRemoveButtonClass, "max-sm:flex-1")}
                data-ui
                onClick={() => void removeImage("banner")}
                disabled={Boolean(pending)}
              >
                <Trash2 size={14} aria-hidden />
                {tri(lang, "Remover banner", "Remove banner", "Quitar banner")}
              </button>
            )}
            <small className="flex-[1_1_240px] text-11 leading-normal text-muted max-sm:basis-full">
              {tri(
                lang,
                "Recomendado: 1600×600px · Máx. 15 MB · JPG, PNG, WebP, GIF ou AVIF",
                "Recommended: 1600×600px · Max 15 MB · JPG, PNG, WebP, GIF, or AVIF",
                "Recomendado: 1600×600px · Máx. 15 MB · JPG, PNG, WebP, GIF o AVIF",
              )}
            </small>
          </div>
          <ImageNotice notice={imageNotice} kind="banner" />
          <ImageError error={imageError} kind="banner" />
          <input
            ref={avatarInput}
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            onChange={(event) => onFile(event, "avatar")}
          />
          <input
            ref={bannerInput}
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            onChange={(event) => onFile(event, "banner")}
          />
        </SettingsCard>
      </div>
      {/* The icon is the showcase block's in the Studio. */}
      <SettingsCard
        id="profile-showcase-title"
        icon={Sparkles}
        title={tri(lang, "Vitrine", "Showcase", "Vitrina")}
        description={tri(
          lang,
          "Um espaço livre em Markdown no seu perfil: destaque jogos, listas, spoilers e o que mais quiser.",
          "A free-form Markdown space on your profile: showcase games, lists, spoilers, and anything else.",
          "Un espacio libre en Markdown en tu perfil: destaca juegos, listas, spoilers y lo que quieras.",
        )}
        className="col-span-full"
      >
        {/* One line of placeholder. The editor draws a placeholder inline on
            the first line, and the two-paragraph one it had wrapped onto a
            line of its own, set off to the right of where the cursor waits.
            The frame takes the card's control radius, 8px, as the card's
            other fields do. */}
        <FullEditor
          value={drawer}
          onChange={(next) => {
            setDrawer(next);
            setDrawerMessage(null);
            setDrawerError(null);
          }}
          dialect="showcase"
          maxLength={dialectLimit("showcase", "drawer") ?? undefined}
          lang={lang}
          labelledBy="profile-showcase-title"
          frameClassName="rounded-8"
          placeholder={tri(
            lang,
            "Escreva em Markdown ou use a barra de ferramentas acima.",
            "Write in Markdown or use the toolbar above.",
            "Escribe en Markdown o usa la barra de herramientas de arriba.",
          )}
        />
        <footer className="profile-form-footer">
          {/* The same status as the details form: coloured by what happened,
              and read out when it changes. It used to inherit the success
              green, so "Alterações não salvas" showed in green. */}
          <span
            className="settings-save-status"
            data-state={
              pending === "drawer"
                ? "saving"
                : drawerError
                  ? "error"
                  : drawerDirty
                    ? "dirty"
                    : drawerMessage
                      ? "saved"
                      : undefined
            }
            role={drawerError ? "alert" : "status"}
          >
            {pending === "drawer" ? (
              <>
                <LoaderCircle className="spin" size={13} aria-hidden />
                {t.saving}
              </>
            ) : drawerError ? (
              <>
                <AlertTriangle size={18} aria-hidden />
                {drawerError}
              </>
            ) : drawerDirty ? (
              t.unsavedChanges
            ) : drawerMessage ? (
              <>
                <CheckCircle2 size={13} aria-hidden />
                {drawerMessage}
              </>
            ) : null}
          </span>
          <div className="profile-form-actions">
            {drawerDirty && (
              <button
                type="button"
                className={settingsRemoveButtonClass}
                data-ui
                onClick={() => {
                  setDrawer(savedDrawer);
                  setDrawerMessage(null);
                  setDrawerError(null);
                }}
              >
                <RotateCcw size={14} aria-hidden />
                {t.revert}
              </button>
            )}
            <button
              type="button"
              className={settingsButtonClass}
              data-ui
              onClick={() => void saveDrawer()}
              disabled={pending === "drawer"}
            >
              {pending === "drawer" ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Save size={15} aria-hidden />
              )}
              {pending === "drawer"
                ? t.saving
                : tri(
                    lang,
                    "Salvar vitrine",
                    "Save showcase",
                    "Guardar vitrina",
                  )}
            </button>
          </div>
        </footer>
      </SettingsCard>
      {crop && (
        <ImageCropDialog
          source={crop.source}
          file={crop.file}
          kind={crop.kind}
          lang={lang}
          onClose={() => {
            setCrop(null);
          }}
          onSaved={(url) =>
            imageChanged(
              crop.kind,
              url,
              crop.kind === "avatar"
                ? tri(
                    lang,
                    "Avatar atualizado e já visível no seu perfil.",
                    "Avatar updated and already live on your profile.",
                    "Avatar actualizado y ya visible en tu perfil.",
                  )
                : tri(
                    lang,
                    "Banner atualizado e já visível no seu perfil.",
                    "Banner updated and already live on your profile.",
                    "Banner actualizado y ya visible en tu perfil.",
                  ),
            )
          }
        />
      )}
    </div>
  );
}

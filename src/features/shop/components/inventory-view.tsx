"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  Gift,
  LoaderCircle,
  Package,
  Search,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { fieldClass } from "@/components/ui/field";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect } from "@/components/shared/filter-select";
import type { TileIcon } from "@/components/shared/page-sections";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate, localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { findMission } from "@/features/missions/mission-catalogue";
import { say, SHOP_TEXT } from "@/features/shop/shop-catalogue";
import {
  inventorySearch,
  type InventoryQuery,
} from "@/features/shop/inventory-query";
import {
  isFrame,
  SHOP_CATEGORIES,
  type InventoryState,
  type ShopCategory,
  type ShopInventoryAnswer,
  type ShopInventoryEntry,
  type ShopWearer,
} from "@/features/shop/shop-types";
import { EquipFrameButton } from "./frame-parts";
import { ShopArt, shopTint } from "./shop-art";
import { cardClass, PriceTag } from "./shop-parts";

/** The search shows once there is enough to search through. */
const SEARCH_FROM = 6;

function categoryLabel(lang: UiLang, category: ShopCategory | "all") {
  switch (category) {
    case "all":
      return uiText(lang).all;
    case "protections":
      return tri(lang, "Proteções", "Protections", "Protecciones");
    case "repairs":
      return tri(lang, "Reparos", "Repairs", "Reparaciones");
    case "rerolls":
      return tri(lang, "Trocas", "Swaps", "Cambios");
    case "cosmetics":
      return tri(lang, "Cosméticos", "Cosmetics", "Cosméticos");
  }
}

function stateLabel(lang: UiLang, state: InventoryState | "all") {
  switch (state) {
    case "all":
      return tri(lang, "Todos os estados", "Every state", "Todos los estados");
    case "available":
      return tri(lang, "Disponível", "Available", "Disponible");
    case "used":
      return tri(lang, "Usado", "Used", "Usado");
    case "gift_received":
      return tri(lang, "Presente recebido", "Gift received", "Regalo recibido");
    case "gift_sent":
      return tri(lang, "Presente enviado", "Gift sent", "Regalo enviado");
  }
}

/**
 * The inventory: the protections held against their ceilings, then every
 * thing from the shop, filtered by category, state and a search, newest
 * first or by name. A filter changes the address, which the server reads
 * again; more of the same filter is read here, a page at a time.
 */
export function InventoryView({
  lang,
  query,
  answer,
  nextCursor,
}: {
  lang: UiLang;
  query: InventoryQuery;
  answer: ShopInventoryAnswer;
  nextCursor: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [seen, setSeen] = useState(answer);
  const [entries, setEntries] = useState(answer.entries);
  const [cursor, setCursor] = useState(nextCursor);
  if (seen !== answer) {
    setSeen(answer);
    setEntries(answer.entries);
    setCursor(nextCursor);
  }
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [words, setWords] = useState(query.q);
  const typed = useRef(query.q);

  function update(next: Partial<InventoryQuery>) {
    startTransition(() => {
      router.replace(
        `/${lang}/shop/inventory${inventorySearch({ ...query, ...next })}`,
        { scroll: false },
      );
    });
  }

  useEffect(() => {
    if (words === typed.current) return;
    const timer = window.setTimeout(() => {
      typed.current = words;
      startTransition(() => {
        router.replace(
          `/${lang}/shop/inventory${inventorySearch({ ...query, q: words.trim() })}`,
          { scroll: false },
        );
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [words, query, lang, router]);

  async function more() {
    if (!cursor) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await api.get<{
        data: ShopInventoryAnswer;
        next_cursor: string | null;
      }>(`/shop/inventory${inventorySearch(query, { lang, cursor })}`);
      setEntries((current) => [...current, ...page.data.entries]);
      setCursor(page.next_cursor);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  const stateOptions = (
    ["all", "available", "used", "gift_received", "gift_sent"] as const
  ).map((state) => ({
    value: state,
    label: stateLabel(lang, state),
    count:
      state === "all" ? undefined : answer.counts[state].toLocaleString(lang),
  }));
  const stateField = (
    <FilterSelect
      icon={<Sparkles size={14} aria-hidden />}
      label={tri(lang, "Estado", "State", "Estado")}
      value={query.state}
      options={stateOptions}
      onChange={(value) => update({ state: value as InventoryState | "all" })}
    />
  );
  const sortField = (
    <FilterSelect
      label={tri(lang, "Ordem", "Order", "Orden")}
      value={query.sort}
      onChange={(value) => update({ sort: value as InventoryQuery["sort"] })}
      options={[
        {
          value: "recent",
          label: tri(lang, "Mais recentes", "Most recent", "Más recientes"),
          icon: <Sparkles size={14} aria-hidden />,
        },
        {
          value: "name",
          label: uiText(lang).name,
          icon: <Package size={14} aria-hidden />,
        },
      ]}
    />
  );
  const searchable = answer.counts.all >= SEARCH_FROM || query.q !== "";
  const filtersOn =
    (query.state !== "all" ? 1 : 0) + (query.sort !== "recent" ? 1 : 0);

  return (
    <div
      className="grid min-w-0 gap-6 sm:gap-8"
      aria-busy={pending || undefined}
    >
      <Holdings lang={lang} summary={answer.summary} />
      <section aria-labelledby="inventory-list" className="grid min-w-0 gap-3">
        <h2 id="inventory-list" className="sr-only">
          {tri(lang, "Itens", "Items", "Artículos")}
        </h2>
        <nav
          className={tabBarClass({ className: "gap-2" })}
          aria-label={tri(lang, "Categorias", "Categories", "Categorías")}
        >
          {(["all", ...SHOP_CATEGORIES] as const).map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={query.category === category}
              className={tabClass()}
              onClick={() => update({ category })}
              data-inventory-category={category}
              data-ui
            >
              {categoryLabel(lang, category)}{" "}
              <span
                className={tabCountClass({ count: answer.counts[category] })}
              >
                {answer.counts[category].toLocaleString(lang)}
              </span>
            </button>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="hidden items-center gap-3 sm:flex">
            {stateField}
            {sortField}
          </div>
          <Dialog.Root>
            <Dialog.Trigger
              className={buttonClass({
                tone: "neutral",
                size: "md",
                className: "sm:hidden",
              })}
              data-inventory-filters
              data-ui
            >
              <SlidersHorizontal size={15} aria-hidden />
              {tri(lang, "Filtros", "Filters", "Filtros")}
              {filtersOn > 0 && (
                <span className={tabCountClass()}>{filtersOn}</span>
              )}
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className={dialogBackdropClass()} />
              <Dialog.Content
                className={dialogPopupClass({ size: "sm" })}
                data-inventory-filter-sheet
              >
                <div className={dialogHeaderClass}>
                  <Dialog.Title className={dialogTitleClass}>
                    {tri(lang, "Filtros", "Filters", "Filtros")}
                  </Dialog.Title>
                  <Dialog.Close
                    data-ui
                    className={dialogCloseClass}
                    aria-label={uiText(lang).close}
                  >
                    <X size={18} aria-hidden />
                  </Dialog.Close>
                </div>
                <div className="grid gap-3">
                  {stateField}
                  {sortField}
                </div>
                <div className={dialogFooterClass}>
                  <Dialog.Close
                    data-ui
                    className={dialogActionClass({ tone: "primary" })}
                  >
                    {tri(lang, "Ver itens", "Show items", "Ver artículos")}
                  </Dialog.Close>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          {searchable && (
            <label className="relative flex min-w-0 flex-1 items-center sm:max-w-72">
              <Search
                size={15}
                aria-hidden
                className="pointer-events-none absolute left-3 text-muted"
              />
              <input
                type="search"
                value={words}
                onChange={(event) => setWords(event.target.value)}
                placeholder={tri(
                  lang,
                  "Buscar item, missão ou @pessoa",
                  "Search an item, mission or @person",
                  "Buscar artículo, misión o @persona",
                )}
                aria-label={tri(
                  lang,
                  "Buscar no inventário",
                  "Search the inventory",
                  "Buscar en el inventario",
                )}
                maxLength={40}
                className={fieldClass({ className: "pl-9" })}
                data-inventory-search
              />
            </label>
          )}
          {pending && (
            <LoaderCircle
              size={16}
              aria-hidden
              className="animate-spin text-muted"
            />
          )}
        </div>
        {entries.length === 0 ? (
          <Empty lang={lang} query={query} />
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {entries.map((entry) => (
              <EntryRow
                key={`${entry.state}:${entry.id}`}
                lang={lang}
                entry={entry}
                wearer={answer.wearer}
                equipped={entry.item === answer.equipped_frame}
              />
            ))}
          </ul>
        )}
        {cursor && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <button
              type="button"
              onClick={more}
              disabled={loading}
              className={buttonClass({ tone: "neutral", size: "md" })}
              data-inventory-more
              data-ui
            >
              {loading && (
                <LoaderCircle size={15} aria-hidden className="animate-spin" />
              )}
              {uiText(lang).loadMore}
            </button>
            {failed && (
              <p role="alert" className="m-0 text-13 text-danger">
                {tri(
                  lang,
                  "Não foi possível carregar mais agora.",
                  "Could not load more just now.",
                  "No se pudo cargar más ahora.",
                )}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Holdings({
  lang,
  summary,
}: {
  lang: UiLang;
  summary: ShopInventoryAnswer["summary"];
}) {
  const { earned, bought } = summary.protections;
  const tiles: Array<{
    key: string;
    icon: ReactNode;
    label: string;
    value: string;
    hint: string;
  }> = [
    {
      key: "bought",
      icon: <ShopArt item="streak-protection" size={36} />,
      label: tri(
        lang,
        "Proteção comprada",
        "Bought protection",
        "Protección comprada",
      ),
      value: `${bought.held}/${bought.max}`,
      hint: tri(
        lang,
        "Cobre um dia sem missão depois das ganhas, uma por semana.",
        "Covers a day without a mission after the earned ones, one a week.",
        "Cubre un día sin misión después de las ganadas, una por semana.",
      ),
    },
    {
      key: "earned",
      icon: (
        <span className="grid size-9 place-items-center rounded-9 border border-success/30 bg-success/10 text-success">
          <ShieldCheck size={18} aria-hidden />
        </span>
      ),
      label: tri(
        lang,
        "Proteções ganhas",
        "Earned protections",
        "Protecciones ganadas",
      ),
      value: `${earned.held}/${earned.max}`,
      hint: tri(
        lang,
        "Uma a cada 7 dias seguidos em Missões.",
        "One every 7 days in a row in Missions.",
        "Una cada 7 días seguidos en Misiones.",
      ),
    },
    {
      key: "reroll",
      icon: <ShopArt item="mission-reroll" size={36} />,
      label: tri(lang, "Troca de hoje", "Today's swap", "Cambio de hoy"),
      value: summary.reroll_used_today
        ? tri(lang, "Usada", "Used", "Usado")
        : tri(lang, "Livre", "Free", "Libre"),
      hint: tri(
        lang,
        "Uma por dia, numa missão ainda não feita.",
        "One a day, on a mission not done yet.",
        "Uno por día, en una misión aún no hecha.",
      ),
    },
  ];
  return (
    <section aria-labelledby="inventory-holdings" className="grid gap-3">
      <h2 id="inventory-holdings" className={cn(eyebrowClass, "m-0")}>
        {tri(lang, "Agora", "Right now", "Ahora")}
      </h2>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:gap-3">
        {tiles.map((tile) => (
          <li
            key={tile.key}
            data-inventory-holding={tile.key}
            className={cn(
              cardClass,
              "flex min-w-0 flex-col items-start gap-2 p-3 sm:flex-row sm:gap-3 sm:p-4",
            )}
          >
            <span className="flex-none">{tile.icon}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-12 text-dim">{tile.label}</span>
              <strong className="text-18 leading-6 font-semibold text-fg tabular-nums">
                {tile.value}
              </strong>
              <span className="hidden text-12 leading-5 text-muted sm:block">
                {tile.hint}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EntryRow({
  lang,
  entry,
  wearer,
  equipped,
}: {
  lang: UiLang;
  entry: ShopInventoryEntry;
  wearer: ShopWearer | null;
  /** A frame the reader wears now. */
  equipped: boolean;
}) {
  const tint = shopTint(entry.item);
  const frame = isFrame(entry.item) ? entry.item : null;
  const owned = frame !== null && entry.state === "available";
  const name = say(lang, SHOP_TEXT[entry.item].name);
  const when = localDate(entry.acquired_at, lang, "dayMonth");
  const day = entry.used_on
    ? calendarDate(entry.used_on, lang, "dayMonth")
    : "";
  const who = entry.person ? `@${entry.person.username}` : "";
  const mission = (slug: string) => {
    const found = findMission(slug);
    return found ? say(lang, found.name) : slug;
  };
  const origin =
    entry.state === "gift_sent"
      ? tri(lang, `Para ${who}`, `For ${who}`, `Para ${who}`)
      : entry.source === "gift"
        ? tri(
            lang,
            who ? `Presente de ${who}` : "Presente",
            who ? `A gift from ${who}` : "A gift",
            who ? `Regalo de ${who}` : "Regalo",
          )
        : tri(lang, "Comprado", "Bought", "Comprado");
  const effect =
    entry.item === "streak-protection"
      ? entry.state === "gift_sent"
        ? null
        : entry.used_on
          ? tri(
              lang,
              `Cobriu o dia ${day}, sem missão`,
              `Covered ${day}, a day without a mission`,
              `Cubrió el día ${day}, sin misión`,
            )
          : tri(
              lang,
              "Guardada: cobre o próximo dia sem missão, depois das ganhas",
              "Held: covers the next day without a mission, after the earned ones",
              "Guardada: cubre el próximo día sin misión, después de las ganadas",
            )
      : entry.item === "streak-repair"
        ? tri(
            lang,
            `Reparou a sequência de ${entry.restored ?? 0} dias no dia ${day}`,
            `Repaired the ${entry.restored ?? 0}-day streak on ${day}`,
            `Reparó la racha de ${entry.restored ?? 0} días el día ${day}`,
          )
        : entry.reroll
          ? tri(
              lang,
              `Em ${day}: ${mission(entry.reroll.from)} → ${mission(entry.reroll.to)}`,
              `On ${day}: ${mission(entry.reroll.from)} → ${mission(entry.reroll.to)}`,
              `El ${day}: ${mission(entry.reroll.from)} → ${mission(entry.reroll.to)}`,
            )
          : null;
  const pill =
    owned && equipped
      ? {
          tone: "brand" as const,
          text: tri(lang, "Equipada", "Wearing", "Equipado"),
        }
      : owned
        ? {
            tone: undefined,
            text: tri(
              lang,
              "Na coleção",
              "In your collection",
              "En tu colección",
            ),
          }
        : entry.state === "available"
          ? { tone: "success" as const, text: stateLabel(lang, "available") }
          : entry.state === "gift_sent"
            ? { tone: undefined, text: stateLabel(lang, "gift_sent") }
            : { tone: undefined, text: stateLabel(lang, "used") };
  return (
    <li
      data-inventory-entry={entry.item}
      data-inventory-state={entry.state}
      data-inventory-source={entry.source}
      className={cn(cardClass, "flex min-w-0 items-start gap-3 p-3 sm:p-3.5")}
    >
      <span
        className="grid size-12 flex-none place-items-center rounded-10"
        style={{
          background: `radial-gradient(80% 80% at 50% 35%, ${tint.glow}55, transparent 72%), ${tint.tile}`,
        }}
      >
        <ShopArt
          item={entry.item}
          size={40}
          tile={false}
          wearer={frame ? wearer : null}
          motion="hover"
        />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-14 font-semibold text-fg">{name}</span>
          <span className={statusPillClass({ tone: pill.tone })}>
            {pill.text}
          </span>
          {entry.source === "gift" && (
            <span className={statusPillClass({})}>
              <Gift size={12} aria-hidden />
              {tri(lang, "Presente", "Gift", "Regalo")}
            </span>
          )}
        </div>
        <span className="text-12 text-muted">
          {origin} ·{" "}
          <time dateTime={entry.acquired_at} suppressHydrationWarning>
            {when}
          </time>
        </span>
        {effect && (
          <span className="flex min-w-0 items-start gap-1.5 text-13 text-dim">
            {entry.item === "streak-protection" ? (
              <Snowflake
                size={14}
                aria-hidden
                className="mt-0.5 flex-none text-brand-bright"
              />
            ) : entry.item === "streak-repair" ? (
              <Wrench
                size={14}
                aria-hidden
                className="mt-0.5 flex-none text-warning"
              />
            ) : (
              <Shuffle
                size={14}
                aria-hidden
                className="mt-0.5 flex-none text-brand-bright"
              />
            )}
            <span className="min-w-0 text-pretty">{effect}</span>
          </span>
        )}
        {owned && (
          <EquipFrameButton
            lang={lang}
            frame={frame}
            equipped={equipped}
            tone="neutral"
            className="mt-1 self-start"
          />
        )}
      </div>
      {entry.paid ? (
        <PriceTag
          lang={lang}
          mineral={entry.paid.mineral}
          price={entry.paid.price}
          className="flex-none text-12"
        />
      ) : (
        <Gift size={16} aria-hidden className="mt-1 flex-none text-muted" />
      )}
    </li>
  );
}

function Empty({ lang, query }: { lang: UiLang; query: InventoryQuery }) {
  const toShop = (
    <Link
      href={`/${lang}/shop`}
      className={buttonClass({ tone: "primary", size: "md" })}
      data-ui
    >
      {tri(lang, "Ver a Loja", "See the shop", "Ver la Tienda")}
      <ArrowRight size={15} aria-hidden />
    </Link>
  );
  let icon: TileIcon = Package;
  let title: string;
  let lead: string | undefined;
  let action: ReactNode = toShop;
  if (query.category === "cosmetics") {
    icon = Sparkles;
    title = tri(
      lang,
      "Cosméticos chegam numa próxima fase",
      "Cosmetics come in a later phase",
      "Los cosméticos llegan en una próxima fase",
    );
    lead = tri(
      lang,
      "Molduras, placas e efeitos de perfil vão aparecer aqui.",
      "Frames, name plates and profile effects will show up here.",
      "Marcos, placas y efectos de perfil aparecerán aquí.",
    );
    action = undefined;
  } else if (query.q) {
    icon = Search;
    title = tri(
      lang,
      `Nada encontrado para "${query.q}"`,
      `Nothing found for "${query.q}"`,
      `Nada encontrado para "${query.q}"`,
    );
    lead = tri(
      lang,
      "Busque pelo nome do item, de uma missão trocada ou de quem deu ou recebeu um presente.",
      "Search by the item's name, a swapped mission, or who gave or received a gift.",
      "Busca por el nombre del artículo, de una misión cambiada o de quien dio o recibió un regalo.",
    );
    action = undefined;
  } else if (query.state === "available") {
    icon = Snowflake;
    title = tri(
      lang,
      "Nenhuma proteção guardada agora",
      "No protection held right now",
      "Ninguna protección guardada ahora",
    );
    lead = tri(
      lang,
      "Uma proteção extra cobre um dia sem missão depois das ganhas.",
      "An extra protection covers a day without a mission after the earned ones.",
      "Una protección extra cubre un día sin misión después de las ganadas.",
    );
  } else if (query.state === "used") {
    icon = ShieldCheck;
    title = tri(
      lang,
      "Nada usado ainda",
      "Nothing used yet",
      "Nada usado todavía",
    );
    lead = tri(
      lang,
      "Proteções gastas, reparos e trocas aparecem aqui com o dia em que agiram.",
      "Spent protections, repairs and swaps show up here with the day they acted on.",
      "Las protecciones gastadas, reparaciones y cambios aparecen aquí con el día en que actuaron.",
    );
    action = undefined;
  } else if (query.state === "gift_received") {
    icon = Gift;
    title = tri(
      lang,
      "Nenhum presente recebido ainda",
      "No gift received yet",
      "Ningún regalo recibido todavía",
    );
    lead = tri(
      lang,
      "Quem você segue e segue você de volta pode dar uma proteção extra.",
      "Somebody you follow who follows you back can give you an extra protection.",
      "Alguien a quien sigues y que te sigue de vuelta puede regalarte una protección extra.",
    );
    action = undefined;
  } else if (query.state === "gift_sent") {
    icon = Gift;
    title = tri(
      lang,
      "Você ainda não deu presentes",
      "You have not given a gift yet",
      "Todavía no regalaste nada",
    );
    lead = tri(
      lang,
      "Dê uma proteção extra para alguém que segue você de volta.",
      "Give an extra protection to somebody who follows you back.",
      "Regala una protección extra a alguien que te sigue de vuelta.",
    );
  } else if (query.category === "repairs") {
    icon = Wrench;
    title = tri(
      lang,
      "Nenhum reparo ainda",
      "No repair yet",
      "Ninguna reparación todavía",
    );
    lead = tri(
      lang,
      "Quando uma sequência de 3 dias ou mais quebrar, Missões oferece o reparo por até 48 horas.",
      "When a streak of 3 days or more breaks, Missions offers the repair for up to 48 hours.",
      "Cuando una racha de 3 días o más se rompe, Misiones ofrece la reparación hasta por 48 horas.",
    );
    action = undefined;
  } else if (query.category === "rerolls") {
    icon = Shuffle;
    title = tri(
      lang,
      "Nenhuma troca ainda",
      "No swap yet",
      "Ningún cambio todavía",
    );
    lead = tri(
      lang,
      "Em Missões, troque uma das missões de hoje ainda não feita.",
      "In Missions, swap one of today's missions not done yet.",
      "En Misiones, cambia una de las misiones de hoy aún no hecha.",
    );
    action = (
      <Link
        href={`/${lang}/missions`}
        className={buttonClass({ tone: "primary", size: "md" })}
        data-ui
      >
        {tri(lang, "Ir para Missões", "Go to Missions", "Ir a Misiones")}
        <ArrowRight size={15} aria-hidden />
      </Link>
    );
  } else if (query.category === "protections") {
    icon = Snowflake;
    title = tri(
      lang,
      "Nenhuma proteção ainda",
      "No protection yet",
      "Ninguna protección todavía",
    );
  } else {
    title = tri(
      lang,
      "Seu inventário está vazio",
      "Your inventory is empty",
      "Tu inventario está vacío",
    );
    lead = tri(
      lang,
      "O que você comprar, ganhar de presente ou der na Loja aparece aqui.",
      "What you buy, receive or give in the shop shows up here.",
      "Lo que compres, recibas o regales en la Tienda aparece aquí.",
    );
  }
  return (
    <EmptyState
      icon={icon}
      title={title}
      lead={lead}
      action={action}
      className={cn(cardClass, "py-12")}
      role="status"
    />
  );
}

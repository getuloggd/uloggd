"use client";

import {
  ArrowDown,
  ArrowUp,
  CloudUpload,
  Copy,
  GripVertical,
  MousePointerClick,
  Plus,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { eyebrowClass } from "@/components/ui/eyebrow";
import type { LayoutMediaMap } from "@/features/profile/layout/block-data";
import {
  BLOCKS,
  type BlockType,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  SECTION_TEMPLATES,
  findBlock,
  resizeColumns,
  setBlockVisibility,
  setSectionSpans,
  updateBlockConfig,
  updateBlockStyle,
  updatePage,
  updateSection,
  updateSectionBackground,
  type Outcome,
} from "@/features/profile/layout/layout-operations";
import {
  DEVICES,
  MIN_COLUMN_SPAN,
  resolveSectionGrid,
  type Device,
} from "@/features/profile/layout/profile-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { SectionBackgroundForm } from "./background-forms";
import { BLOCK_FORMS, BlockStyleForm, type FormProps } from "./block-forms";
import {
  Segmented,
  Stepper,
  SwitchRow,
  type PickImage,
} from "./studio-controls";
import { useStudioActions } from "./studio-context";
import {
  MoveToMenu,
  SectionTemplateItems,
  SpansGlyph,
  spansLabel,
} from "./studio-menus";
import {
  barButtonClass,
  dangerButtonClass,
  panelGroupClass,
  panelHeadingClass,
} from "./studio-ui";
import { blockLabel, deviceName, langIndex } from "./studio-text";
import type { RunOptions, Selection } from "./use-studio";

type Run = (
  operate: (layout: ProfileLayout) => Outcome,
  options?: RunOptions,
) => Outcome | null;

type Images = {
  /** Opens the workspace's image picker for whichever field asks. */
  pickImage: PickImage;
  /** The owner's uploads by id, for an uploaded image's picture. */
  media?: LayoutMediaMap;
};

/**
 * The right-hand panel (a sheet on smaller screens): the selected block's
 * content, look and visibility; the selected section's columns, spacing and
 * background; or, with nothing selected, the page's width and density.
 */
export function PropertiesPanel({
  layout,
  selection,
  device,
  lang,
  username,
  run,
  pickImage,
  media,
}: {
  layout: ProfileLayout;
  selection: Selection;
  device: Device;
  lang: UiLang;
  username: string;
  run: Run;
} & Images) {
  const images = { pickImage, media };
  if (selection?.kind === "block") {
    const place = findBlock(layout, selection.id);
    if (place)
      return (
        <BlockProperties
          key={place.block.id}
          layout={layout}
          blockId={place.block.id}
          lang={lang}
          username={username}
          run={run}
          device={device}
          {...images}
        />
      );
  }
  if (selection?.kind === "section") {
    const index = layout.sections.findIndex(
      (section) => section.id === selection.id,
    );
    if (index >= 0)
      return (
        <SectionProperties
          layout={layout}
          index={index}
          lang={lang}
          run={run}
          {...images}
        />
      );
  }
  return <PageProperties layout={layout} lang={lang} run={run} />;
}

/**
 * What is selected: its name, and over it the kind of block only when the
 * name is not already that ("Jogos" over "Jogos" said it twice, as did
 * "Seção" over "Seção 2" and "Página" over the whole profile). The kind is a
 * label over a title, so it keeps the small label's muted grey; the groups
 * below are headings over fields and take the text's colour.
 */
function PanelHeader({
  eyebrow,
  title,
  description,
  icon,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  icon?: ReactNode;
}) {
  return (
    <header className="flex items-start gap-3 border-b border-line px-4 py-4">
      {icon && (
        <span
          aria-hidden
          className="grid size-9 flex-none place-items-center rounded-8 border border-line bg-inset text-dim"
        >
          {icon}
        </span>
      )}
      <div className="flex min-w-0 flex-col gap-0.5">
        {eyebrow && <span className={eyebrowClass}>{eyebrow}</span>}
        <h2 className="truncate text-15 font-semibold text-fg">{title}</h2>
        {description && (
          <p className="text-11 leading-normal text-muted">{description}</p>
        )}
      </div>
    </header>
  );
}

function BlockProperties({
  layout,
  blockId,
  lang,
  username,
  run,
  device,
  pickImage,
  media,
}: {
  layout: ProfileLayout;
  blockId: string;
  lang: UiLang;
  username: string;
  run: Run;
  device: Device;
} & Images) {
  const actions = useStudioActions();
  const place = findBlock(layout, blockId)!;
  const block = place.block;
  const definition = BLOCKS[block.type];
  const Icon = BLOCK_ICONS[block.type];
  const Form = BLOCK_FORMS[block.type] as ComponentType<FormProps<BlockType>>;
  const update: FormProps<BlockType>["update"] = (patch, field) =>
    run((current) => updateBlockConfig(current, blockId, patch), {
      key: field ? `config:${blockId}:${field}` : undefined,
      type: block.type,
    });
  const style = (patch: Parameters<typeof updateBlockStyle>[2]) =>
    run((current) => updateBlockStyle(current, blockId, patch));
  const type = definition.name[langIndex(lang)];
  const label = blockLabel(lang, block);

  return (
    <div className="flex flex-col">
      <PanelHeader
        eyebrow={label === type ? undefined : type}
        title={label}
        description={definition.description[langIndex(lang)]}
        icon={<Icon size={17} />}
      />
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Conteúdo", "Content", "Contenido")}
        </h3>
        <Form
          block={block}
          lang={lang}
          username={username}
          update={update}
          pickImage={pickImage}
          media={media}
        />
      </section>
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Aparência", "Look", "Apariencia")}
        </h3>
        <BlockStyleForm
          type={block.type}
          style={block.style}
          lang={lang}
          media={media}
          pickImage={pickImage}
          onChange={style}
        />
      </section>
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Onde aparece", "Where it shows", "Dónde aparece")}
        </h3>
        {DEVICES.map((one) => (
          <SwitchRow
            key={one}
            label={deviceName(lang, one)}
            description={
              one === device
                ? tri(
                    lang,
                    "Aparelho na tela agora",
                    "Device on screen now",
                    "Dispositivo en pantalla ahora",
                  )
                : undefined
            }
            checked={block.visibility[one]}
            disabled={definition.required}
            onChange={(visible) =>
              run((current) =>
                setBlockVisibility(current, blockId, one, visible),
              )
            }
          />
        ))}
        {definition.required && (
          <p className="text-11 leading-normal text-muted">
            {tri(
              lang,
              "O cabeçalho aparece sempre, em todos os aparelhos.",
              "The header always shows, on every device.",
              "El encabezado siempre aparece, en todos los dispositivos.",
            )}
          </p>
        )}
      </section>
      <section className={cn(panelGroupClass, "flex-row flex-wrap")}>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.duplicateBlock(blockId)}
        >
          <Copy size={14} aria-hidden />
          {tri(lang, "Duplicar", "Duplicate", "Duplicar")}
        </button>
        <MoveToMenu blockId={blockId} lang={lang} labelled />
        {!definition.required && (
          <button
            type="button"
            data-ui
            className={cn(dangerButtonClass, "min-h-9 px-3 text-12")}
            onClick={() => actions.removeBlock(blockId)}
          >
            <Trash2 size={14} aria-hidden />
            {tri(lang, "Remover bloco", "Remove block", "Quitar bloque")}
          </button>
        )}
      </section>
    </div>
  );
}

function sameSpans(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((span, index) => span === b[index]);
}

function SectionProperties({
  layout,
  index,
  lang,
  run,
  pickImage,
  media,
}: {
  layout: ProfileLayout;
  index: number;
  lang: UiLang;
  run: Run;
} & Images) {
  const actions = useStudioActions();
  const section = layout.sections[index];
  const spans = section.columns.map((column) => column.span);
  const update = (patch: Parameters<typeof updateSection>[2]) =>
    run((current) => updateSection(current, section.id, patch));
  const tabletFits =
    section.columns.length > 1 &&
    resolveSectionGrid({ ...section, tablet: "columns" }).some(
      (placement) => placement.tablet.span !== 12,
    );
  const title = tri(
    lang,
    `Seção ${index + 1}`,
    `Section ${index + 1}`,
    `Sección ${index + 1}`,
  );

  return (
    <div className="flex flex-col">
      <PanelHeader
        title={title}
        description={spansLabel(lang, spans)}
        icon={<SpansGlyph spans={spans} className="w-6" />}
      />
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Colunas", "Columns", "Columnas")}
        </h3>
        <div
          role="group"
          aria-label={tri(
            lang,
            "Modelo de colunas",
            "Column template",
            "Modelo de columnas",
          )}
          className="grid grid-cols-4 gap-1.5"
        >
          {SECTION_TEMPLATES.map((template) => (
            <button
              key={template.join("-")}
              type="button"
              data-ui
              aria-pressed={sameSpans(template, spans)}
              aria-label={spansLabel(lang, template)}
              onClick={() =>
                run((current) => setSectionSpans(current, section.id, template))
              }
              className="grid min-h-10 cursor-pointer place-items-center rounded-8 border border-line bg-inset text-muted transition-colors duration-(--motion-quick) hover:border-line-strong hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:border-brand/50 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:min-h-11"
            >
              <SpansGlyph spans={template} className="w-10" />
            </button>
          ))}
        </div>
        {section.columns.length > 1 &&
          section.columns.slice(0, -1).map((column, divider) => {
            const right = section.columns[divider + 1].span;
            return (
              <Stepper
                key={column.id}
                label={tri(
                  lang,
                  `Coluna ${divider + 1} | coluna ${divider + 2}`,
                  `Column ${divider + 1} | column ${divider + 2}`,
                  `Columna ${divider + 1} | columna ${divider + 2}`,
                )}
                value={column.span}
                min={MIN_COLUMN_SPAN}
                max={column.span + right - MIN_COLUMN_SPAN}
                lang={lang}
                format={(left) => `${left} / ${column.span + right - left}`}
                onChange={(next) =>
                  run(
                    (current) =>
                      resizeColumns(
                        current,
                        section.id,
                        divider,
                        next - column.span,
                      ),
                    { key: `resize:${section.id}` },
                  )
                }
              />
            );
          })}
        <p className="text-11 leading-normal text-muted">
          {tri(
            lang,
            "Larguras em partes de 12. Mudar o modelo nunca apaga blocos: os de colunas que saem vão para a última coluna.",
            "Widths in twelfths. Changing the template never deletes blocks: those in columns that go move to the last column.",
            "Anchos en partes de 12. Cambiar el modelo nunca borra bloques: los de las columnas que se van pasan a la última columna.",
          )}
        </p>
      </section>
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(
            lang,
            "Em telas menores",
            "On smaller screens",
            "En pantallas más pequeñas",
          )}
        </h3>
        <Segmented
          label={tri(lang, "No tablet", "On a tablet", "En una tableta")}
          value={section.tablet}
          options={[
            {
              value: "columns",
              label: tri(lang, "Lado a lado", "Side by side", "Lado a lado"),
            },
            { value: "stack", label: tri(lang, "Empilhar", "Stack", "Apilar") },
          ]}
          onChange={(tablet) => update({ tablet })}
          hint={
            section.columns.length > 1 &&
            section.tablet === "columns" &&
            !tabletFits
              ? tri(
                  lang,
                  "Com essas larguras as colunas não cabem lado a lado no tablet, então empilham.",
                  "With these widths the columns do not fit side by side on a tablet, so they stack.",
                  "Con estos anchos las columnas no caben lado a lado en una tableta, así que se apilan.",
                )
              : undefined
          }
        />
        <Segmented
          label={tri(
            lang,
            "Ordem ao empilhar",
            "Stacked order",
            "Orden al apilar",
          )}
          value={section.stackOrder}
          options={[
            {
              value: "natural",
              label: tri(lang, "Normal", "Natural", "Normal"),
            },
            {
              value: "reverse",
              label: tri(lang, "Invertida", "Reversed", "Invertido"),
            },
          ]}
          onChange={(stackOrder) => update({ stackOrder })}
          hint={tri(
            lang,
            "Invertida põe a última coluna primeiro no celular, para uma barra lateral à direita.",
            "Reversed puts the last column first on a phone, for a sidebar on the right.",
            "Invertido pone la última columna primero en el móvil, para una barra lateral a la derecha.",
          )}
        />
      </section>
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Aparência", "Look", "Apariencia")}
        </h3>
        <Segmented
          label={tri(
            lang,
            "Espaço entre colunas",
            "Space between columns",
            "Espacio entre columnas",
          )}
          value={section.gap}
          options={[
            { value: "sm", label: tri(lang, "Pouco", "Tight", "Poco") },
            { value: "md", label: tri(lang, "Médio", "Medium", "Medio") },
            { value: "lg", label: tri(lang, "Amplo", "Wide", "Amplio") },
          ]}
          onChange={(gap) => update({ gap })}
        />
        <Segmented
          label={tri(lang, "Fundo", "Surface", "Fondo")}
          value={section.surface}
          options={[
            { value: "none", label: tri(lang, "Nenhum", "None", "Ninguno") },
            { value: "panel", label: tri(lang, "Painel", "Panel", "Panel") },
          ]}
          onChange={(surface) => update({ surface })}
        />
        <Segmented
          label={tri(
            lang,
            "Alinhamento vertical",
            "Vertical alignment",
            "Alineación vertical",
          )}
          value={section.valign}
          options={[
            { value: "start", label: tri(lang, "Topo", "Top", "Arriba") },
            { value: "center", label: tri(lang, "Centro", "Centre", "Centro") },
            {
              value: "stretch",
              label: tri(lang, "Esticar", "Stretch", "Estirar"),
            },
          ]}
          onChange={(valign) => update({ valign })}
        />
      </section>
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(
            lang,
            "Fundo da seção",
            "Section background",
            "Fondo de la sección",
          )}
        </h3>
        <SectionBackgroundForm
          background={section.background}
          lang={lang}
          media={media}
          pickImage={pickImage}
          onChange={(background) =>
            run((current) =>
              updateSectionBackground(current, section.id, background),
            )
          }
        />
      </section>
      <section className={cn(panelGroupClass, "flex-row flex-wrap")}>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          disabled={index === 0}
          onClick={() => actions.stepSection(section.id, -1)}
        >
          <ArrowUp size={14} aria-hidden />
          {tri(lang, "Subir", "Move up", "Subir")}
        </button>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          disabled={index === layout.sections.length - 1}
          onClick={() => actions.stepSection(section.id, 1)}
        >
          <ArrowDown size={14} aria-hidden />
          {tri(lang, "Descer", "Move down", "Bajar")}
        </button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button type="button" data-ui className={barButtonClass}>
              <Plus size={14} aria-hidden />
              {tri(lang, "Seção abaixo", "Section below", "Sección debajo")}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className="w-64">
              <SectionTemplateItems
                lang={lang}
                onPick={(template) => actions.addSection(template, index + 1)}
              />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.duplicateSection(section.id)}
        >
          <Copy size={14} aria-hidden />
          {tri(lang, "Duplicar", "Duplicate", "Duplicar")}
        </button>
        <button
          type="button"
          data-ui
          className={cn(dangerButtonClass, "min-h-9 px-3 text-12")}
          onClick={() => actions.removeSection(section.id)}
        >
          <Trash2 size={14} aria-hidden />
          {tri(lang, "Remover seção", "Remove section", "Quitar sección")}
        </button>
      </section>
    </div>
  );
}

function PageProperties({
  layout,
  lang,
  run,
}: {
  layout: ProfileLayout;
  lang: UiLang;
  run: Run;
}) {
  return (
    <div className="flex flex-col">
      <PanelHeader
        title={tri(
          lang,
          "O perfil inteiro",
          "The whole profile",
          "El perfil entero",
        )}
        description={tri(
          lang,
          "Selecione um bloco ou uma seção na tela para editar cada parte.",
          "Select a block or a section on the canvas to edit each part.",
          "Selecciona un bloque o una sección en el lienzo para editar cada parte.",
        )}
      />
      <section className={panelGroupClass}>
        <Segmented
          label={tri(lang, "Largura", "Width", "Ancho")}
          value={layout.page.width}
          options={[
            {
              value: "standard",
              label: tri(lang, "Padrão", "Standard", "Estándar"),
            },
            { value: "wide", label: tri(lang, "Larga", "Wide", "Ancha") },
          ]}
          onChange={(width) => run((current) => updatePage(current, { width }))}
          hint={tri(
            lang,
            "Larga usa toda a área de conteúdo, com margens estreitas.",
            "Wide uses the whole content area, with narrow margins.",
            "Ancha usa toda el área de contenido, con márgenes estrechos.",
          )}
        />
        <Segmented
          label={tri(
            lang,
            "Espaço entre seções",
            "Space between sections",
            "Espacio entre secciones",
          )}
          value={layout.page.density}
          options={[
            {
              value: "compact",
              label: tri(lang, "Compacto", "Compact", "Compacto"),
            },
            {
              value: "comfortable",
              label: tri(lang, "Confortável", "Comfortable", "Cómodo"),
            },
            {
              value: "spacious",
              label: tri(lang, "Amplo", "Spacious", "Amplio"),
            },
          ]}
          onChange={(density) =>
            run((current) => updatePage(current, { density }))
          }
        />
      </section>
      <EditingGuide lang={lang} />
    </div>
  );
}

/**
 * How the editor works, said once where an owner lands with nothing
 * selected: adding, editing, moving and removing a block, and when visitors
 * see any of it. Each step names the control it uses, as it is labelled.
 */
const GUIDE: { icon: LucideIcon; text: readonly [string, string, string] }[] = [
  {
    icon: Plus,
    text: [
      "Em Adicionar, escolha um bloco: ele entra depois do bloco selecionado.",
      "In Add, pick a block: it goes in after the selected block.",
      "En Añadir, elige un bloque: entra después del bloque seleccionado.",
    ],
  },
  {
    icon: MousePointerClick,
    text: [
      "Toque ou clique num bloco para editar o conteúdo, a aparência e onde ele aparece.",
      "Tap or click a block to edit its content, its look and where it shows.",
      "Toca o haz clic en un bloque para editar su contenido, su apariencia y dónde aparece.",
    ],
  },
  {
    icon: GripVertical,
    text: [
      "Arraste pela alça, ou use as setas na barra do bloco, para mudá-lo de lugar.",
      "Drag it by its handle, or use the arrows on the block's bar, to move it.",
      "Arrástralo por su asa, o usa las flechas de la barra del bloque, para moverlo.",
    ],
  },
  {
    icon: Trash2,
    text: [
      "Na mesma barra, oculte ou remova o bloco. Desfazer traz de volta.",
      "On the same bar, hide or remove the block. Undo brings it back.",
      "En la misma barra, oculta o quita el bloque. Deshacer lo recupera.",
    ],
  },
  {
    icon: CloudUpload,
    text: [
      "Tudo fica salvo como rascunho. Os visitantes só veem depois de Publicar.",
      "Everything is kept as a draft. Visitors only see it once you Publish.",
      "Todo queda guardado como borrador. Los visitantes solo lo ven al Publicar.",
    ],
  },
];

function EditingGuide({ lang }: { lang: UiLang }) {
  const index = langIndex(lang);
  return (
    <section className={panelGroupClass}>
      <h3 className={panelHeadingClass}>
        {tri(lang, "Como editar", "How to edit", "Cómo editar")}
      </h3>
      <ol className="flex flex-col gap-2.5">
        {GUIDE.map(({ icon: Icon, text }) => (
          <li key={text[0]} className="flex items-start gap-2.5">
            <span
              aria-hidden
              className="grid size-6 flex-none place-items-center rounded-6 border border-line bg-inset text-dim"
            >
              <Icon size={13} />
            </span>
            <span className="min-w-0 pt-0.5 text-11 leading-normal text-dim">
              {text[index]}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

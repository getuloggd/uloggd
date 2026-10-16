"use client";

import {
  ArrowDown,
  ArrowUp,
  BringToFront,
  Copy,
  Lock,
  LockOpen,
  Plus,
  SendToBack,
  Trash2,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import {
  rotateElement,
  setElementLocked,
  setElementOpacity,
  setElementVisibility,
  setLineThickness,
  setShapeKind,
  updateCanvas,
  updateElementBox,
  updateElementConfig,
  updateSectionBackground,
} from "@/features/profile/layout/canvas-operations";
import type { LayoutMediaMap } from "@/features/profile/layout/block-data";
import {
  BLOCKS,
  type BlockType,
  type CanvasElement,
  type CanvasSection,
  type ElementOf,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  LINE_THICKNESS,
  elementName,
  isLine,
  lineThickness,
} from "@/features/profile/layout/layout-canvas";
import { MIN_BOX_SIZE } from "@/features/profile/layout/profile-layout";
import {
  findElement,
  updateBlockConfig,
  updateBlockStyle,
  type Outcome,
} from "@/features/profile/layout/layout-operations";
import {
  CANVAS_ASPECT,
  DEVICES,
  LAYOUT_LIMITS,
  type Device,
} from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { SectionBackgroundForm } from "./background-forms";
import { BLOCK_FORMS, BlockStyleForm, type FormProps } from "./block-forms";
import { ASPECT_PRESETS, aspectPreset } from "./element-geometry";
import { bodyText } from "./studio-blocks";
import {
  ColorField,
  CornersField,
  Field,
  ImageSourceField,
  NumberField,
  Segmented,
  Stepper,
  SwitchRow,
  type PickImage,
} from "./studio-controls";
import { useStudioActions } from "./studio-context";
import { elementMenuText } from "./studio-chrome-text";
import { canvasLabel, elementLabel } from "./studio-element-text";
import { elementIcon } from "./studio-elements";
import { deviceName, langIndex } from "./studio-text";
import {
  barButtonClass,
  dangerButtonClass,
  inputClass,
  panelGroupClass,
  panelHeadingClass,
} from "./studio-ui";
import type { RunOptions } from "./use-studio";

/**
 * The properties of a canvas and of its elements: what an element shows
 * (by its type), where it sits and how big it is as numbers (the keyboard's
 * way of doing what a drag does), whether it is locked, where it shows, and
 * its actions; a canvas's shape, its phone mode and its background. The
 * fields read their limits from the model, so nothing here offers a value
 * the operations would refuse; a run of keystrokes in one field is one undo
 * step. The controls are the editor's own (`studio-controls.tsx`); images
 * are picked through the workspace's picker (`pickImage`).
 */

type Run = (
  operate: (layout: ProfileLayout) => Outcome,
  options?: RunOptions,
) => Outcome | null;

type Shared = {
  lang: UiLang;
  username: string;
  run: Run;
  pickImage: PickImage;
  media?: LayoutMediaMap;
};

/** The corners a rectangle takes; an image also takes a circle. */
const RADII = ["none", "sm", "md", "lg"] as const;
const IMAGE_RADII = [...RADII, "full"] as const;

const SHADOW_OPTIONS = (lang: UiLang) =>
  [
    { value: "none", label: tri(lang, "Nenhuma", "None", "Ninguna") },
    { value: "sm", label: tri(lang, "Leve", "Light", "Leve") },
    { value: "md", label: tri(lang, "Média", "Medium", "Media") },
    { value: "lg", label: tri(lang, "Forte", "Strong", "Fuerte") },
  ] as const;

function PanelHeader({
  eyebrow,
  title,
  description,
  icon,
}: {
  eyebrow: string;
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
        <span className={panelHeadingClass}>{eyebrow}</span>
        <h2 className="truncate text-15 font-semibold text-fg">{title}</h2>
        {description && (
          <p className="text-11 leading-normal text-muted">{description}</p>
        )}
      </div>
    </header>
  );
}

type Update = (patch: Record<string, unknown>, field?: string) => void;

function ImageElementForm({
  element,
  lang,
  update,
  pickImage,
  media,
}: {
  element: ElementOf<"image">;
  lang: UiLang;
  update: Update;
  pickImage: PickImage;
  media?: LayoutMediaMap;
}) {
  const config = element.config;
  return (
    <>
      <ImageSourceField
        source={config.source}
        alt={config.alt}
        lang={lang}
        media={media}
        pickImage={pickImage}
        onChange={(source) => update({ source })}
        onAltChange={(alt) => update({ alt }, "alt")}
      />
      <Segmented
        label={tri(lang, "Enquadramento", "Fit", "Encuadre")}
        value={config.fit}
        options={[
          { value: "cover", label: tri(lang, "Preencher", "Fill", "Rellenar") },
          { value: "contain", label: tri(lang, "Inteira", "Whole", "Entera") },
        ]}
        onChange={(fit) => update({ fit })}
      />
      <CornersField
        value={config.radius}
        corners={IMAGE_RADII}
        lang={lang}
        onChange={(radius) => update({ radius })}
      />
      <Segmented
        label={tri(lang, "Sombra", "Shadow", "Sombra")}
        value={config.shadow}
        options={SHADOW_OPTIONS(lang)}
        onChange={(shadow) => update({ shadow })}
      />
    </>
  );
}

function TextElementForm({
  element,
  lang,
  update,
}: {
  element: ElementOf<"text">;
  lang: UiLang;
  update: Update;
}) {
  const config = element.config;
  return (
    <>
      <Field
        label={tri(lang, "Texto", "Text", "Texto")}
        count={`${config.text.length}/${LAYOUT_LIMITS.canvasText}`}
      >
        {(id) => (
          <textarea
            id={id}
            data-studio-element-text
            className={cn(inputClass, "py-2 leading-normal")}
            value={config.text}
            maxLength={LAYOUT_LIMITS.canvasText}
            placeholder={tri(
              lang,
              "Uma frase sua",
              "A line of yours",
              "Una frase tuya",
            )}
            onChange={(event) =>
              update({ text: bodyText(event.target.value) }, "text")
            }
          />
        )}
      </Field>
      <Segmented
        label={tri(lang, "Fonte", "Font", "Fuente")}
        value={config.font}
        options={[
          {
            value: "display",
            label: tri(lang, "Destaque", "Display", "Destacada"),
          },
          { value: "body", label: tri(lang, "Texto", "Body", "Texto") },
          { value: "mono", label: "Mono" },
        ]}
        onChange={(font) => update({ font })}
      />
      <NumberField
        label={tri(
          lang,
          "Tamanho, em % da largura",
          "Size, in % of the width",
          "Tamaño, en % del ancho",
        )}
        value={Math.round(config.size * 1000) / 10}
        min={1}
        max={20}
        step={0.5}
        unit="%"
        hint={tri(
          lang,
          "Nunca menor que 12px, mesmo num celular.",
          "Never smaller than 12px, even on a phone.",
          "Nunca menor que 12px, ni en un móvil.",
        )}
        onChange={(percent) => update({ size: percent / 100 }, "size")}
      />
      <Segmented
        label={tri(lang, "Peso", "Weight", "Peso")}
        value={config.weight}
        options={[
          { value: "regular", label: tri(lang, "Normal", "Regular", "Normal") },
          { value: "semibold", label: tri(lang, "Médio", "Semibold", "Medio") },
          { value: "bold", label: tri(lang, "Negrito", "Bold", "Negrita") },
        ]}
        onChange={(weight) => update({ weight })}
      />
      <Segmented
        label={tri(lang, "Alinhamento", "Alignment", "Alineación")}
        value={config.align}
        options={[
          { value: "start", label: uiText(lang).start },
          { value: "center", label: tri(lang, "Centro", "Centre", "Centro") },
          { value: "end", label: tri(lang, "Fim", "End", "Final") },
        ]}
        onChange={(align) => update({ align })}
      />
      <Segmented
        label={tri(lang, "Espaço interno", "Padding", "Espacio interior")}
        value={config.padding}
        options={[
          { value: "none", label: tri(lang, "Nenhum", "None", "Ninguno") },
          { value: "sm", label: tri(lang, "Pouco", "Little", "Poco") },
          { value: "md", label: tri(lang, "Médio", "Medium", "Medio") },
        ]}
        onChange={(padding) => update({ padding })}
      />
    </>
  );
}

/**
 * A shape's look. A line has its own two: its colour and its thickness, in
 * % of the canvas width so it scales with the canvas (its box hugs the
 * stroke); a rectangle or a circle has a fill, a border and corners.
 */
function ShapeElementForm({
  element,
  lang,
  update,
  run,
}: {
  element: ElementOf<"shape">;
  lang: UiLang;
  update: Update;
  run: Run;
}) {
  const config = element.config;
  const shapeRow = (
    <Segmented
      label={tri(lang, "Forma", "Shape", "Forma")}
      value={config.shape}
      options={[
        {
          value: "rect",
          label: tri(lang, "Retângulo", "Rectangle", "Rectángulo"),
        },
        { value: "circle", label: tri(lang, "Círculo", "Circle", "Círculo") },
        { value: "line", label: tri(lang, "Linha", "Line", "Línea") },
      ]}
      onChange={(shape) =>
        run((current) => setShapeKind(current, element.id, shape))
      }
    />
  );
  if (config.shape === "line")
    return (
      <>
        {shapeRow}
        <ColorField
          label={tri(lang, "Cor da linha", "Line colour", "Color de la línea")}
          value={config.stroke ?? config.fill ?? "#5865f2"}
          lang={lang}
          onChange={(stroke) => stroke && update({ stroke }, "stroke")}
        />
        <NumberField
          label={tri(
            lang,
            "Espessura, em % da largura",
            "Thickness, in % of the width",
            "Grosor, en % del ancho",
          )}
          value={Math.round(lineThickness(config) * 1000) / 10}
          min={MIN_BOX_SIZE * 100}
          max={LINE_THICKNESS.max * 100}
          step={0.1}
          unit="%"
          hint={tri(
            lang,
            "Cresce e encolhe com o canvas, como o resto.",
            "Grows and shrinks with the canvas, like everything else.",
            "Crece y encoge con el lienzo, como lo demás.",
          )}
          onChange={(percent) =>
            run(
              (current) => setLineThickness(current, element.id, percent / 100),
              { key: `thickness:${element.id}` },
            )
          }
        />
      </>
    );
  return (
    <>
      {shapeRow}
      <ColorField
        label={tri(lang, "Preenchimento", "Fill", "Relleno")}
        value={config.fill}
        nullable
        lang={lang}
        onChange={(fill) => update({ fill }, "fill")}
      />
      <ColorField
        label={tri(lang, "Contorno", "Stroke", "Contorno")}
        value={config.stroke}
        nullable
        lang={lang}
        onChange={(stroke) => update({ stroke }, "stroke")}
      />
      {config.stroke && (
        <Stepper
          label={tri(
            lang,
            "Espessura do contorno",
            "Stroke width",
            "Grosor del contorno",
          )}
          value={config.strokeWidth}
          min={0}
          max={8}
          lang={lang}
          format={(value) => `${value}px`}
          onChange={(strokeWidth) => update({ strokeWidth })}
        />
      )}
      {config.shape === "rect" && (
        <CornersField
          value={config.radius}
          corners={RADII}
          lang={lang}
          onChange={(radius) => update({ radius })}
        />
      )}
    </>
  );
}

/** The embedded block's own form, through the block operations with the block's id. */
function EmbeddedBlockForm({
  element,
  lang,
  username,
  run,
  pickImage,
  media,
}: Shared & { element: ElementOf<"block"> }) {
  const block = element.config.block;
  const Form = BLOCK_FORMS[block.type] as ComponentType<FormProps<BlockType>>;
  const update: FormProps<BlockType>["update"] = (patch, field) =>
    run((current) => updateBlockConfig(current, block.id, patch), {
      key: field ? `config:${block.id}:${field}` : undefined,
      type: block.type,
    });
  return (
    <Form
      block={block}
      lang={lang}
      username={username}
      update={update}
      pickImage={pickImage}
      media={media}
    />
  );
}

/** The properties of one selected element. */
export function ElementProperties({
  layout,
  elementId,
  device,
  ...shared
}: Shared & {
  layout: ProfileLayout;
  elementId: string;
  device: Device;
}) {
  const { lang, run } = shared;
  const actions = useStudioActions();
  const place = findElement(layout, elementId);
  if (!place) return null;
  const { element, section } = place;
  const label = elementLabel(lang, element);
  // The actions' names are the element menu's, so the panel, the menu,
  // the toolbar and the shortcuts say the same thing.
  const menu = elementMenuText(lang, { count: 1, locked: element.locked });
  const update: Update = (patch, field) =>
    run((current) => updateElementConfig(current, elementId, patch), {
      key: field ? `element:${elementId}:${field}` : undefined,
    });
  const box = (field: "x" | "y" | "w" | "h", percent: number) =>
    run(
      (current) =>
        updateElementBox(current, elementId, { [field]: percent / 100 }),
      { key: `box:${elementId}:${field}` },
    );
  const aspectPercent = Math.round(section.aspect * 10000) / 100;
  const typeTitle =
    element.type === "block"
      ? BLOCKS[element.config.block.type].name[langIndex(lang)]
      : elementName(element.type, langIndex(lang));
  const percentOf = (value: number) => Math.round(value * 10000) / 100;
  const hugged =
    element.type === "text" || element.type === "block" || isLine(element);

  return (
    <div className="flex flex-col" data-studio-element-properties>
      <PanelHeader
        eyebrow={tri(lang, "Elemento", "Element", "Elemento")}
        title={label}
        description={`${typeTitle}${element.locked ? tri(lang, ", bloqueado", ", locked", ", bloqueado") : ""}`}
        icon={elementIcon(element, 17)}
      />
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Conteúdo", "Content", "Contenido")}
        </h3>
        {element.type === "image" && (
          <ImageElementForm
            element={element}
            lang={lang}
            update={update}
            pickImage={shared.pickImage}
            media={shared.media}
          />
        )}
        {element.type === "text" && (
          <TextElementForm element={element} lang={lang} update={update} />
        )}
        {element.type === "shape" && (
          <ShapeElementForm
            element={element}
            lang={lang}
            update={update}
            run={run}
          />
        )}
        {element.type === "block" && (
          <EmbeddedBlockForm element={element} {...shared} />
        )}
      </section>
      {element.type === "block" && (
        <section className={panelGroupClass}>
          <h3 className={panelHeadingClass}>
            {tri(lang, "Aparência", "Look", "Apariencia")}
          </h3>
          <BlockStyleForm
            style={element.config.block.style}
            lang={lang}
            media={shared.media}
            pickImage={shared.pickImage}
            onChange={(patch) =>
              run((current) =>
                updateBlockStyle(current, element.config.block.id, patch),
              )
            }
          />
        </section>
      )}
      {!element.locked && (
        <section className={panelGroupClass} data-studio-align-single>
          <h3 className={panelHeadingClass}>
            {tri(
              lang,
              "Alinhar ao canvas",
              "Align to the canvas",
              "Alinear al lienzo",
            )}
          </h3>
          <p className="text-11 leading-normal text-muted">
            {tri(
              lang,
              "Pelo que aparece na tela. Num texto, as palavras vão para o mesmo lado.",
              "By what shows on screen. In a text, the words go to the same side.",
              "Por lo que se ve en pantalla. En un texto, las palabras van al mismo lado.",
            )}
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {ALIGNMENTS(lang).map(([how, text]) => (
              <button
                key={how}
                type="button"
                data-ui
                className={cn(barButtonClass, "px-2")}
                onClick={() => actions.alignElements([elementId], how)}
              >
                {text}
              </button>
            ))}
          </div>
        </section>
      )}
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(
            lang,
            "Posição e tamanho",
            "Position and size",
            "Posición y tamaño",
          )}
        </h3>
        <p className="text-11 leading-normal text-muted">
          {tri(
            lang,
            `Em % da largura do canvas; a altura vai até ${aspectPercent}%. Na tela, as setas movem o elemento selecionado (com Shift, mais longe).`,
            `In % of the canvas width; the height runs to ${aspectPercent}%. On the canvas, the arrows move the selected element (with Shift, further).`,
            `En % del ancho del lienzo; la altura llega hasta ${aspectPercent}%. En el lienzo, las flechas mueven el elemento seleccionado (con Shift, más lejos).`,
          )}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="X"
            value={percentOf(element.box.x)}
            min={0}
            max={100}
            step={0.5}
            unit="%"
            onChange={(value) => box("x", value)}
          />
          <NumberField
            label="Y"
            value={percentOf(element.box.y)}
            min={0}
            max={aspectPercent}
            step={0.5}
            unit="%"
            onChange={(value) => box("y", value)}
          />
          <NumberField
            label={tri(lang, "Largura", "Width", "Ancho")}
            value={percentOf(element.box.w)}
            min={2}
            max={100}
            step={0.5}
            unit="%"
            onChange={(value) => box("w", value)}
          />
          {/* A text, a block and a line are as tall as what they hold. */}
          {!hugged && (
            <NumberField
              label={tri(lang, "Altura", "Height", "Altura")}
              value={percentOf(element.box.h)}
              min={2}
              max={aspectPercent}
              step={0.5}
              unit="%"
              onChange={(value) => box("h", value)}
            />
          )}
          <NumberField
            label={tri(lang, "Rotação", "Rotation", "Rotación")}
            value={element.rotation}
            min={-180}
            max={180}
            step={1}
            unit="°"
            onChange={(degrees) =>
              run((current) => rotateElement(current, elementId, degrees), {
                key: `rotate:${elementId}`,
              })
            }
          />
          <NumberField
            label={tri(lang, "Opacidade", "Opacity", "Opacidad")}
            value={Math.round(element.opacity * 100)}
            min={10}
            max={100}
            step={5}
            unit="%"
            onChange={(percent) =>
              run(
                (current) =>
                  setElementOpacity(current, elementId, percent / 100),
                { key: `opacity:${elementId}` },
              )
            }
          />
        </div>
        <SwitchRow
          label={tri(lang, "Bloqueado", "Locked", "Bloqueado")}
          description={tri(
            lang,
            "Não se move nem muda de tamanho na tela.",
            "Does not move or resize on the canvas.",
            "No se mueve ni cambia de tamaño en el lienzo.",
          )}
          checked={element.locked}
          onChange={(locked) =>
            run((current) => setElementLocked(current, elementId, locked))
          }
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
            checked={element.visibility[one]}
            onChange={(visible) =>
              run((current) =>
                setElementVisibility(current, elementId, one, visible),
              )
            }
          />
        ))}
      </section>
      <section className={cn(panelGroupClass, "flex-row flex-wrap")}>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.duplicateElements([elementId])}
        >
          <Copy size={14} aria-hidden />
          {menu.duplicate}
        </button>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.reorderElement(elementId, "front")}
        >
          <BringToFront size={14} aria-hidden />
          {menu.front}
        </button>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.reorderElement(elementId, "back")}
        >
          <SendToBack size={14} aria-hidden />
          {menu.back}
        </button>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() =>
            actions.setElementsLocked([elementId], !element.locked)
          }
        >
          {element.locked ? (
            <LockOpen size={14} aria-hidden />
          ) : (
            <Lock size={14} aria-hidden />
          )}
          {menu.lock}
        </button>
        <button
          type="button"
          data-ui
          className={cn(dangerButtonClass, "min-h-9 px-3 text-12")}
          onClick={() => actions.removeElements([elementId])}
        >
          <Trash2 size={14} aria-hidden />
          {menu.remove}
        </button>
      </section>
    </div>
  );
}

const ALIGNMENTS = (lang: UiLang) =>
  [
    ["left", tri(lang, "Esquerda", "Left", "Izquierda")],
    ["center", tri(lang, "Centro", "Centre", "Centro")],
    ["right", tri(lang, "Direita", "Right", "Derecha")],
    ["top", tri(lang, "Topo", "Top", "Arriba")],
    ["middle", tri(lang, "Meio", "Middle", "Medio")],
    ["bottom", tri(lang, "Base", "Bottom", "Abajo")],
  ] as const;

/** Several elements at once: what they have in common. */
export function MultiElementProperties({
  layout,
  ids,
  lang,
}: {
  layout: ProfileLayout;
  ids: readonly string[];
  lang: UiLang;
}) {
  const actions = useStudioActions();
  const elements = ids
    .map((id) => findElement(layout, id)?.element)
    .filter((element): element is CanvasElement => Boolean(element));
  const allLocked = elements.length > 0 && elements.every((one) => one.locked);
  return (
    <div className="flex flex-col" data-studio-element-properties>
      <PanelHeader
        eyebrow={tri(lang, "Seleção", "Selection", "Selección")}
        title={tri(
          lang,
          `${elements.length} elementos`,
          `${elements.length} elements`,
          `${elements.length} elementos`,
        )}
        description={tri(
          lang,
          "Alinhe, distribua, bloqueie ou remova todos de uma vez. Selecione um só para editar o conteúdo.",
          "Align, distribute, lock or remove them all at once. Select one alone to edit its content.",
          "Alinea, distribuye, bloquea o quita todos a la vez. Selecciona uno solo para editar su contenido.",
        )}
      />
      {!allLocked && (
        <section className={panelGroupClass}>
          <h3 className={panelHeadingClass}>
            {tri(
              lang,
              "Alinhar entre si",
              "Align to each other",
              "Alinear entre sí",
            )}
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            {ALIGNMENTS(lang).map(([how, text]) => (
              <button
                key={how}
                type="button"
                data-ui
                className={cn(barButtonClass, "px-2")}
                onClick={() => actions.alignElements(ids, how)}
              >
                {text}
              </button>
            ))}
          </div>
          {elements.length >= 3 && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <button
                type="button"
                data-ui
                className={barButtonClass}
                onClick={() => actions.distributeElements(ids, "x")}
              >
                {tri(
                  lang,
                  "Distribuir na horizontal",
                  "Distribute horizontally",
                  "Distribuir en horizontal",
                )}
              </button>
              <button
                type="button"
                data-ui
                className={barButtonClass}
                onClick={() => actions.distributeElements(ids, "y")}
              >
                {tri(
                  lang,
                  "Distribuir na vertical",
                  "Distribute vertically",
                  "Distribuir en vertical",
                )}
              </button>
            </div>
          )}
        </section>
      )}
      <section className={cn(panelGroupClass, "flex-row flex-wrap")}>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.duplicateElements(ids)}
        >
          <Copy size={14} aria-hidden />
          {tri(lang, "Duplicar", "Duplicate", "Duplicar")}
        </button>
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.setElementsLocked(ids, !allLocked)}
        >
          {allLocked ? (
            <LockOpen size={14} aria-hidden />
          ) : (
            <Lock size={14} aria-hidden />
          )}
          {allLocked
            ? tri(lang, "Desbloquear todos", "Unlock all", "Desbloquear todos")
            : tri(lang, "Bloquear todos", "Lock all", "Bloquear todos")}
        </button>
        <button
          type="button"
          data-ui
          className={cn(dangerButtonClass, "min-h-9 px-3 text-12")}
          onClick={() => actions.removeElements(ids)}
        >
          <Trash2 size={14} aria-hidden />
          {tri(lang, "Remover todos", "Remove all", "Quitar todos")}
        </button>
      </section>
    </div>
  );
}

/**
 * A canvas section's own properties: its shape (presets and any number in
 * between), what it does on a phone, its background, and its moves.
 */
export function CanvasProperties({
  layout,
  index,
  ...shared
}: Shared & { layout: ProfileLayout; index: number }) {
  const { lang, run } = shared;
  const actions = useStudioActions();
  const section = layout.sections[index] as CanvasSection;
  const preset = aspectPreset(section.aspect);
  const setAspect = (aspect: number, key?: string) =>
    run((current) => updateCanvas(current, section.id, { aspect }), {
      key,
    });
  return (
    <div className="flex flex-col" data-studio-canvas-properties>
      <PanelHeader
        eyebrow={tri(lang, "Seção", "Section", "Sección")}
        title={canvasLabel(lang, index)}
        description={tri(
          lang,
          "Uma área livre: imagens, textos e formas onde você quiser. A tela inteira encolhe junto num celular.",
          "A free area: images, text and shapes wherever you like. The whole canvas shrinks together on a phone.",
          "Un área libre: imágenes, textos y formas donde quieras. Todo el lienzo se encoge junto en un móvil.",
        )}
      />
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Formato", "Shape", "Formato")}
        </h3>
        <div
          role="group"
          aria-label={tri(lang, "Proporção", "Aspect ratio", "Proporción")}
          className="grid grid-cols-5 gap-1.5"
        >
          {ASPECT_PRESETS.map((one) => (
            <button
              key={one.label}
              type="button"
              data-ui
              data-aspect={one.label}
              aria-pressed={preset?.label === one.label}
              onClick={() => setAspect(one.aspect)}
              className="flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-8 border border-line bg-inset text-10 font-semibold text-muted transition-colors duration-(--motion-quick) hover:border-line-strong hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:border-brand/50 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright"
            >
              <span
                aria-hidden
                className="block w-5 rounded-2 border-[1.5px] border-current"
                style={{
                  aspectRatio: `1 / ${one.aspect}`,
                  width: one.aspect > 1 ? `${20 / one.aspect}px` : undefined,
                }}
              />
              {one.label}
            </button>
          ))}
        </div>
        <NumberField
          label={tri(
            lang,
            "Altura, em % da largura",
            "Height, in % of the width",
            "Altura, en % del ancho",
          )}
          value={Math.round(section.aspect * 1000) / 10}
          min={CANVAS_ASPECT.min * 100}
          max={CANVAS_ASPECT.max * 100}
          step={1}
          unit="%"
          hint={tri(
            lang,
            "Ao encurtar, os elementos sobem e, se precisar, diminuem para caber.",
            "Made shorter, the elements move up and, if they must, shrink to fit.",
            "Al acortarlo, los elementos suben y, si hace falta, se achican para caber.",
          )}
          onChange={(percent) =>
            setAspect(percent / 100, `aspect:${section.id}`)
          }
        />
        <Segmented
          label={tri(lang, "No celular", "On a phone", "En el móvil")}
          value={section.phone}
          options={[
            {
              value: "scale",
              label: tri(lang, "Encolher", "Scale down", "Encoger"),
            },
            {
              value: "stack",
              label: tri(lang, "Empilhar", "Stack", "Apilar"),
            },
          ]}
          onChange={(phone) =>
            run((current) => updateCanvas(current, section.id, { phone }))
          }
          hint={tri(
            lang,
            "Empilhar põe os elementos um embaixo do outro, na ordem das camadas, e deixa as formas de fora.",
            "Stack puts the elements one under another, in layer order, and leaves the shapes out.",
            "Apilar pone los elementos uno debajo del otro, en el orden de las capas, y deja fuera las formas.",
          )}
        />
      </section>
      <section className={panelGroupClass}>
        <h3 className={panelHeadingClass}>
          {tri(lang, "Fundo", "Background", "Fondo")}
        </h3>
        <SectionBackgroundForm
          background={section.background}
          lang={lang}
          media={shared.media}
          pickImage={shared.pickImage}
          canvas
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
        <button
          type="button"
          data-ui
          className={barButtonClass}
          onClick={() => actions.addCanvas(index + 1)}
        >
          <Plus size={14} aria-hidden />
          {tri(lang, "Canvas abaixo", "Canvas below", "Lienzo debajo")}
        </button>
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
          {tri(lang, "Remover canvas", "Remove canvas", "Quitar lienzo")}
        </button>
      </section>
    </div>
  );
}

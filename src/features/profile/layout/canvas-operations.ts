import {
  BLOCKS,
  createBlock,
  type CanvasElement,
  type CanvasSection,
  type ElementOf,
  type ProfileLayout,
} from "./layout-blocks";
import {
  boxesEqual,
  cascadeBoxes,
  clampBox,
  fitBoxToPicture,
  hugBox,
  LINE_THICKNESS,
  minimumSize,
  type ElementConfig,
  createElement,
  elementConfigs,
  isEmbeddableBlockType,
  normalizeRotation,
  roundUnit,
  DEFAULT_ELEMENT_BOX,
  type ElementBox,
  type ElementType,
  type EmbeddableBlockType,
  type NewElementOptions,
} from "./layout-canvas";
import {
  cannotAdd,
  cloneElement,
  commit,
  copy,
  countOfType,
  findElement,
  findSection,
  layoutIds,
  newLayoutId,
  refuse,
  updateElementVisibility,
  type Outcome,
  type Refusal,
} from "./layout-operations";
import {
  ALL_DEVICES,
  DEFAULT_CANVAS,
  LAYOUT_LIMITS,
  MIN_ELEMENT_SIZE,
  backgroundSchema,
  canvasSettingsSchema,
  type CanvasSettings,
  type Device,
  type LayoutBackground,
} from "./profile-layout";
import { layoutElements } from "./layout-validation";

/**
 * Every change the editor can make inside a canvas, as pure functions with
 * the same contract as `layout-operations.ts`: the next layout or a refusal,
 * the input untouched, the whole document checked before anything is
 * returned.
 *
 * Boxes are clamped rather than refused: a drag that runs past the edge
 * lands against it, and a resize that would leave the canvas stops at the
 * edge, which is what the editor's live preview shows (`clampBox` is the
 * one clamp both use). What cannot be clamped into sense is refused: a
 * locked element does not move, a group that cannot move at all answers
 * `edge`, a canvas that is full answers `limit`.
 */

/** How far a copy sits from its original, so the two can be told apart. */
export const DUPLICATE_OFFSET = 0.02;

export type NewElementSpec =
  | ({ type: Exclude<ElementType, "block"> } & NewElementOptions)
  | { type: "block"; block: EmbeddableBlockType; box?: Partial<ElementBox> };

export type ElementOrder = "front" | "back" | "forward" | "backward" | number;

/** What copying elements yields: plain data the editor keeps, pasted anywhere. */
export type CanvasClipboard = {
  elements: CanvasElement[];
  /** The aspect of the canvas they came from, so a paste can keep their shape. */
  aspect: number;
};

function canvasAt(layout: ProfileLayout, sectionId: string) {
  const found = findSection(layout, sectionId);
  if (!found) return null;
  return found.section.kind === "canvas"
    ? { section: found.section, index: found.index }
    : null;
}

function elementTotal(layout: ProfileLayout) {
  return [...layoutElements(layout)].length;
}

/** Why an element cannot be added to this canvas, or null when it can. */
export function cannotAddElement(
  layout: ProfileLayout,
  sectionId: string,
  spec?: Pick<NewElementSpec, "type"> & { block?: EmbeddableBlockType },
): Refusal | null {
  const found = findSection(layout, sectionId);
  if (!found) return "not_found";
  if (found.section.kind !== "canvas") return "canvas";
  if (found.section.elements.length >= LAYOUT_LIMITS.elementsPerCanvas)
    return "limit";
  if (elementTotal(layout) >= LAYOUT_LIMITS.elements) return "limit";
  if (spec?.type === "block" && spec.block) {
    if (!isEmbeddableBlockType(spec.block)) return "invalid";
    return cannotAdd(layout, spec.block);
  }
  return null;
}

export function addCanvasSection(
  layout: ProfileLayout,
  options: Partial<CanvasSettings> & { index?: number } = {},
): Outcome {
  if (layout.sections.length >= LAYOUT_LIMITS.sections) return refuse("limit");
  const settings = canvasSettingsSchema.safeParse({
    aspect: options.aspect ?? DEFAULT_CANVAS.aspect,
    phone: options.phone ?? DEFAULT_CANVAS.phone,
  });
  if (!settings.success)
    return refuse("invalid", settings.error.issues[0]?.message);
  const next = copy(layout);
  const section: CanvasSection = {
    ...DEFAULT_CANVAS,
    ...settings.data,
    aspect: roundUnit(settings.data.aspect),
    id: newLayoutId(layoutIds(next)),
    elements: [],
  };
  const index = options.index ?? next.sections.length;
  next.sections.splice(
    Math.min(Math.max(index, 0), next.sections.length),
    0,
    section,
  );
  return commit(next, section.id);
}

/**
 * The canvas's own settings. A new aspect that is shorter than the elements
 * reach moves them up and, when they still do not fit, shrinks them, so the
 * document stays valid and nothing is lost off the bottom.
 */
export function updateCanvas(
  layout: ProfileLayout,
  sectionId: string,
  patch: Partial<CanvasSettings>,
): Outcome {
  const found = canvasAt(layout, sectionId);
  if (!found)
    return refuse(findSection(layout, sectionId) ? "canvas" : "not_found");
  const settings = canvasSettingsSchema.safeParse({
    aspect: patch.aspect ?? found.section.aspect,
    phone: patch.phone ?? found.section.phone,
  });
  if (!settings.success)
    return refuse("invalid", settings.error.issues[0]?.message);
  const next = copy(layout);
  const section = next.sections[found.index] as CanvasSection;
  section.aspect = roundUnit(settings.data.aspect);
  section.phone = settings.data.phone;
  for (const element of section.elements)
    element.box = clampBox(element.box, section.aspect);
  return commit(next, sectionId);
}

/** A section's background, flow or canvas; null clears it. */
export function updateSectionBackground(
  layout: ProfileLayout,
  sectionId: string,
  background: LayoutBackground | null,
): Outcome {
  const found = findSection(layout, sectionId);
  if (!found) return refuse("not_found");
  const parsed = backgroundSchema.nullable().safeParse(background);
  if (!parsed.success)
    return refuse("invalid", parsed.error.issues[0]?.message);
  const next = copy(layout);
  next.sections[found.index].background = parsed.data;
  return commit(next, sectionId);
}

export function updatePageBackground(
  layout: ProfileLayout,
  background: LayoutBackground | null,
): Outcome {
  const parsed = backgroundSchema.nullable().safeParse(background);
  if (!parsed.success)
    return refuse("invalid", parsed.error.issues[0]?.message);
  const next = copy(layout);
  next.page = { ...next.page, background: parsed.data };
  return commit(next);
}

/**
 * Adds an element at the end of the canvas, which is the front of the
 * z-order and the end of the reading order. A block element gets a block of
 * that type with its defaults, counted like any other block of the profile.
 */
export function addElement(
  layout: ProfileLayout,
  sectionId: string,
  spec: NewElementSpec,
  index?: number,
): Outcome {
  const refusal = cannotAddElement(layout, sectionId, {
    type: spec.type,
    block: spec.type === "block" ? spec.block : undefined,
  });
  if (refusal) return refuse(refusal);
  const next = copy(layout);
  const found = canvasAt(next, sectionId)!;
  const taken = layoutIds(next);
  let element: CanvasElement;
  if (spec.type === "block") {
    if (!isEmbeddableBlockType(spec.block)) return refuse("invalid");
    const block = createBlock(spec.block, newLayoutId(taken));
    element = {
      id: newLayoutId(taken),
      type: "block",
      box: clampBox(
        { ...DEFAULT_ELEMENT_BOX.block, ...spec.box },
        found.section.aspect,
      ),
      rotation: 0,
      opacity: 1,
      locked: false,
      visibility: { ...ALL_DEVICES },
      config: { block },
    };
  } else {
    const config = elementConfigs[spec.type].safeParse({
      ...createElement(spec.type, "draft1", found.section.aspect).config,
      ...spec.config,
    });
    if (!config.success)
      return refuse("invalid", config.error.issues[0]?.message);
    element = {
      ...createElement(spec.type, newLayoutId(taken), found.section.aspect, {
        box: spec.box,
      }),
      config: config.data,
    } as CanvasElement;
  }
  const at = Math.min(
    Math.max(index ?? found.section.elements.length, 0),
    found.section.elements.length,
  );
  found.section.elements.splice(at, 0, element);
  return commit(next, element.id);
}

function updateElement(
  layout: ProfileLayout,
  elementId: string,
  change: (
    element: CanvasElement,
    section: CanvasSection,
  ) => CanvasElement | Refusal,
): Outcome {
  const place = findElement(layout, elementId);
  if (!place) return refuse("not_found");
  const changed = change(place.element, place.section);
  if (typeof changed === "string") return refuse(changed);
  const next = copy(layout);
  const section = next.sections[place.sectionIndex] as CanvasSection;
  section.elements[place.index] = changed;
  return commit(next, elementId);
}

/**
 * An image's, a text's or a shape's own configuration, checked by its
 * schema. A block element's content is its block: configure it through
 * `updateBlockConfig` with the block's id.
 */
export function updateElementConfig(
  layout: ProfileLayout,
  elementId: string,
  patch: Record<string, unknown>,
): Outcome {
  let detail: string | undefined;
  const outcome = updateElement(layout, elementId, (element) => {
    if (element.type === "block") {
      detail = "A block element is configured through its block.";
      return "invalid";
    }
    const parsed = elementConfigs[element.type].safeParse({
      ...element.config,
      ...patch,
    });
    if (!parsed.success) {
      detail = parsed.error.issues[0]?.message;
      return "invalid";
    }
    return { ...element, config: parsed.data } as CanvasElement;
  });
  return outcome.ok || !detail ? outcome : { ...outcome, detail };
}

/**
 * Any of x, y, w, h, clamped into the canvas and kept to the editor's
 * minimum (a line's box may be as thin as its stroke).
 */
export function updateElementBox(
  layout: ProfileLayout,
  elementId: string,
  patch: Partial<ElementBox>,
): Outcome {
  return updateElement(layout, elementId, (element, section) => {
    if (element.locked) return "locked";
    const box = clampBox(
      { ...element.box, ...patch },
      section.aspect,
      minimumSize(element),
    );
    return { ...element, box };
  });
}

/**
 * A box's height brought to what its content measures: a text's lines or
 * an embedded block's content, laid out at the reference width (the
 * editor measures; `hugBox`). Not a move, so a locked element hugs too, and
 * one already in step answers `edge`, which the editor ignores.
 */
export function hugElement(
  layout: ProfileLayout,
  elementId: string,
  height: number,
): Outcome {
  return updateElement(layout, elementId, (element, section) => {
    const box = hugBox(
      element.box,
      height,
      section.aspect,
      minimumSize(element),
    );
    return box.y === element.box.y && box.h === element.box.h
      ? "edge"
      : { ...element, box };
  });
}

/**
 * A line's thickness (a fraction of the canvas width), its box hugging the
 * new stroke around the same middle. A thickness is the line's content,
 * not its place, so a locked line takes it too.
 */
export function setLineThickness(
  layout: ProfileLayout,
  elementId: string,
  thickness: number,
): Outcome {
  let detail: string | undefined;
  const outcome = updateElement(layout, elementId, (element, section) => {
    if (element.type !== "shape" || element.config.shape !== "line")
      return "invalid";
    const config = elementConfigs.shape.safeParse({
      ...element.config,
      thickness: roundUnit(thickness),
    });
    if (!config.success) {
      detail = config.error.issues[0]?.message;
      return "invalid";
    }
    const t = config.data.thickness!;
    const middle = element.box.y + element.box.h / 2;
    return {
      ...element,
      config: config.data,
      box: clampBox(
        { ...element.box, y: middle - t / 2, h: t },
        section.aspect,
      ),
    };
  });
  return outcome.ok || !detail ? outcome : { ...outcome, detail };
}

/**
 * A shape turned into another: into a line, its box becomes the stroke
 * across its middle (its own thickness, or the default); out of one, the
 * box grows around that middle to a shape that can be seen.
 */
export function setShapeKind(
  layout: ProfileLayout,
  elementId: string,
  shape: ElementConfig<"shape">["shape"],
): Outcome {
  return updateElement(layout, elementId, (element, section) => {
    if (element.type !== "shape") return "invalid";
    if (element.config.shape === shape) return "edge";
    const middle = element.box.y + element.box.h / 2;
    if (shape === "line") {
      const t = element.config.thickness ?? LINE_THICKNESS.default;
      return {
        ...element,
        config: { ...element.config, shape, thickness: t },
        box: clampBox(
          { ...element.box, y: middle - t / 2, h: t },
          section.aspect,
        ),
      };
    }
    const h =
      element.config.shape === "line"
        ? Math.min(
            Math.max(element.box.w / 2, MIN_ELEMENT_SIZE),
            section.aspect,
          )
        : element.box.h;
    return {
      ...element,
      config: { ...element.config, shape },
      box: clampBox(
        { ...element.box, y: middle - h / 2, h },
        section.aspect,
        MIN_ELEMENT_SIZE,
      ),
    };
  });
}

/**
 * An image's frame brought to its picture's proportions (`fitBoxToPicture`),
 * once a picture is chosen; a locked frame stays as it is.
 */
export function fitImageToPicture(
  layout: ProfileLayout,
  elementId: string,
  natural: { width: number; height: number },
): Outcome {
  return updateElement(layout, elementId, (element, section) => {
    if (element.type !== "image") return "invalid";
    if (element.locked) return "locked";
    const box = fitBoxToPicture(element.box, natural, section.aspect);
    return boxesEqual(box, element.box) ? "edge" : { ...element, box };
  });
}

/** The whole box after a handle drag; the same clamp as `updateElementBox`. */
export function resizeElement(
  layout: ProfileLayout,
  elementId: string,
  box: ElementBox,
): Outcome {
  return updateElementBox(layout, elementId, box);
}

/**
 * Moves several elements together by (dx, dy) in canvas units. The whole
 * group stops when its first member reaches an edge, so a selection keeps
 * its arrangement. Locked members stay where they are; when nothing can
 * move the answer is `locked`, and a move that changes nothing is `edge`,
 * which a drag can ignore and a keyboard nudge can report.
 */
export function moveElements(
  layout: ProfileLayout,
  elementIds: readonly string[],
  dx: number,
  dy: number,
): Outcome {
  const places = elementIds
    .map((id) => findElement(layout, id))
    .filter((place): place is NonNullable<typeof place> => place !== null);
  if (!places.length) return refuse("not_found");
  const movable = places.filter((place) => !place.element.locked);
  if (!movable.length) return refuse("locked");
  // Every member must stay inside: the delta is limited by the one with the
  // least room in the direction of travel.
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const { element, section } of movable) {
    const { x, y, w, h } = element.box;
    minDx = Math.max(minDx, -x);
    maxDx = Math.min(maxDx, 1 - (x + w));
    minDy = Math.max(minDy, -y);
    maxDy = Math.min(maxDy, section.aspect - (y + h));
  }
  const stepX = roundUnit(Math.min(Math.max(dx, minDx), maxDx));
  const stepY = roundUnit(Math.min(Math.max(dy, minDy), maxDy));
  if (stepX === 0 && stepY === 0) return refuse("edge");
  const next = copy(layout);
  for (const place of movable) {
    const section = next.sections[place.sectionIndex] as CanvasSection;
    const element = section.elements[place.index];
    element.box = clampBox(
      { ...element.box, x: element.box.x + stepX, y: element.box.y + stepY },
      section.aspect,
    );
  }
  return commit(next, movable[0].element.id);
}

export function rotateElement(
  layout: ProfileLayout,
  elementId: string,
  degrees: number,
): Outcome {
  return updateElement(layout, elementId, (element) =>
    element.locked
      ? "locked"
      : { ...element, rotation: normalizeRotation(degrees) },
  );
}

export function setElementOpacity(
  layout: ProfileLayout,
  elementId: string,
  opacity: number,
): Outcome {
  if (!Number.isFinite(opacity)) return refuse("invalid");
  const clamped = Math.round(Math.min(Math.max(opacity, 0.1), 1) * 100) / 100;
  return updateElement(layout, elementId, (element) => ({
    ...element,
    opacity: clamped,
  }));
}

/**
 * Z-order and reading order are the one order: to the front is the end of
 * the array, to the back the start, forward and backward one step, or a
 * number for the layers panel's drop. A step that cannot go further is
 * `edge`.
 */
export function reorderElement(
  layout: ProfileLayout,
  elementId: string,
  to: ElementOrder,
): Outcome {
  const place = findElement(layout, elementId);
  if (!place) return refuse("not_found");
  const last = place.section.elements.length - 1;
  const target =
    to === "front"
      ? last
      : to === "back"
        ? 0
        : to === "forward"
          ? place.index + 1
          : to === "backward"
            ? place.index - 1
            : Math.min(Math.max(Math.round(to), 0), last);
  if (target < 0 || target > last || target === place.index)
    return refuse("edge");
  const next = copy(layout);
  const section = next.sections[place.sectionIndex] as CanvasSection;
  const [element] = section.elements.splice(place.index, 1);
  section.elements.splice(target, 0, element);
  return commit(next, elementId);
}

/**
 * Copies of elements, each right in front of its original and a little
 * offset from it, with fresh identities (the embedded block's too). All or
 * nothing when a copy would pass a limit, as a section copy is.
 */
export function duplicateElements(
  layout: ProfileLayout,
  elementIds: readonly string[],
): Outcome {
  const places = elementIds
    .map((id) => findElement(layout, id))
    .filter((place): place is NonNullable<typeof place> => place !== null)
    .sort((a, b) => a.sectionIndex - b.sectionIndex || a.index - b.index);
  if (!places.length) return refuse("not_found");
  const refusal = roomFor(
    layout,
    places.map((place) => place.element),
  );
  if (refusal) return refusal;
  // The copies of one canvas move together, a little off their originals,
  // and further while that spot is taken (a copy held against an edge, or a
  // second copy of the same element): never exactly on top of anything.
  const boxes = new Map<string, ElementBox>();
  for (const sectionIndex of new Set(
    places.map((place) => place.sectionIndex),
  )) {
    const section = layout.sections[sectionIndex] as CanvasSection;
    const group = places.filter((place) => place.sectionIndex === sectionIndex);
    const moved = cascadeBoxes(
      group.map(({ element }) => ({
        ...element.box,
        x: element.box.x + DUPLICATE_OFFSET,
        y: element.box.y + DUPLICATE_OFFSET,
      })),
      section.aspect,
      section.elements.map((element) => element.box),
    );
    group.forEach((place, index) => boxes.set(place.element.id, moved[index]));
  }
  const next = copy(layout);
  const taken = layoutIds(next);
  const created: string[] = [];
  // Later indexes first, so earlier insertions do not shift them.
  for (const place of [...places].reverse()) {
    const section = next.sections[place.sectionIndex] as CanvasSection;
    const clone = cloneElement(place.element, taken);
    clone.box = boxes.get(place.element.id)!;
    section.elements.splice(place.index + 1, 0, clone);
    created.unshift(clone.id);
  }
  return commit(next, created[0], created);
}

/** Whether these elements, added where they are, would pass a limit. */
function roomFor(
  layout: ProfileLayout,
  elements: readonly CanvasElement[],
  into?: CanvasSection,
): Outcome | null {
  if (elementTotal(layout) + elements.length > LAYOUT_LIMITS.elements)
    return refuse("limit");
  if (
    into &&
    into.elements.length + elements.length > LAYOUT_LIMITS.elementsPerCanvas
  )
    return refuse("limit");
  const blocks = elements.flatMap((element) =>
    element.type === "block" ? [element.config.block] : [],
  );
  const counts = new Map<EmbeddableBlockType, number>();
  for (const block of blocks)
    counts.set(block.type, (counts.get(block.type) ?? 0) + 1);
  for (const [type, adding] of counts)
    if (countOfType(layout, type) + adding > BLOCKS[type].max)
      return refuse("max_of_type", type);
  return null;
}

export function removeElements(
  layout: ProfileLayout,
  elementIds: readonly string[],
): Outcome {
  const ids = new Set(elementIds);
  const places = [...layoutElements(layout)].filter(({ element }) =>
    ids.has(element.id),
  );
  if (!places.length) return refuse("not_found");
  const next = copy(layout);
  for (const section of next.sections)
    if (section.kind === "canvas")
      section.elements = section.elements.filter(
        (element) => !ids.has(element.id),
      );
  return commit(next);
}

export function setElementLocked(
  layout: ProfileLayout,
  elementId: string,
  locked: boolean,
): Outcome {
  return updateElement(layout, elementId, (element) => ({
    ...element,
    locked,
  }));
}

export function setElementVisibility(
  layout: ProfileLayout,
  elementId: string,
  device: Device,
  visible: boolean,
): Outcome {
  const place = findElement(layout, elementId);
  if (!place) return refuse("not_found");
  return updateElementVisibility(layout, place, { [device]: visible });
}

/** An element hidden everywhere is still in the canvas, ready to be shown again. */
export function setElementHidden(
  layout: ProfileLayout,
  elementId: string,
  hidden: boolean,
): Outcome {
  const place = findElement(layout, elementId);
  if (!place) return refuse("not_found");
  return updateElementVisibility(layout, place, {
    mobile: !hidden,
    tablet: !hidden,
    desktop: !hidden,
  });
}

/**
 * The elements as data the editor keeps for a paste, in z-order, with the
 * canvas's aspect so a paste can keep their shape. Null when none exists.
 */
export function copyElements(
  layout: ProfileLayout,
  elementIds: readonly string[],
): CanvasClipboard | null {
  const ids = new Set(elementIds);
  const picked = [...layoutElements(layout)].filter(({ element }) =>
    ids.has(element.id),
  );
  if (!picked.length) return null;
  return {
    elements: picked.map(({ element }) => structuredClone(element)),
    aspect: picked[0].section.aspect,
  };
}

/**
 * Pastes copied elements into a canvas (this one or another) with fresh
 * identities, in front of everything there. Where they land: at `at`, the
 * group's top-left corner, when the editor gives it (the pointer, say); else
 * where they were, offset a little, so a paste into the same canvas is
 * visibly a copy. Always clamped into the target canvas.
 */
export function pasteElements(
  layout: ProfileLayout,
  sectionId: string,
  clipboard: CanvasClipboard,
  at?: { x: number; y: number },
): Outcome {
  const found = canvasAt(layout, sectionId);
  if (!found)
    return refuse(findSection(layout, sectionId) ? "canvas" : "not_found");
  if (!clipboard.elements.length) return refuse("not_found");
  const refusal = roomFor(layout, clipboard.elements, found.section);
  if (refusal) return refusal;
  const left = Math.min(...clipboard.elements.map((element) => element.box.x));
  const top = Math.min(...clipboard.elements.map((element) => element.box.y));
  const shiftX = at ? at.x - left : DUPLICATE_OFFSET;
  const shiftY = at ? at.y - top : DUPLICATE_OFFSET;
  // Pasted again where a paste already landed (the same pointer, or no
  // pointer at all), the group steps aside like any copy.
  const boxes = cascadeBoxes(
    clipboard.elements.map(({ box }) => ({
      ...box,
      x: box.x + shiftX,
      y: box.y + shiftY,
    })),
    found.section.aspect,
    found.section.elements.map((element) => element.box),
  );
  const next = copy(layout);
  const section = next.sections[found.index] as CanvasSection;
  const taken = layoutIds(next);
  const created: string[] = [];
  clipboard.elements.forEach((element, index) => {
    const clone = cloneElement(element, taken);
    clone.box = boxes[index];
    section.elements.push(clone);
    created.push(clone.id);
  });
  return commit(next, created[0], created);
}

/** The element's type-specific config, narrowed, for forms. */
export function elementOf<T extends CanvasElement["type"]>(
  layout: ProfileLayout,
  elementId: string,
  type: T,
): ElementOf<T> | null {
  const place = findElement(layout, elementId);
  return place && place.element.type === type
    ? (place.element as ElementOf<T>)
    : null;
}

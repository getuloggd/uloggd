"use client";

import type { AnyExtension, Node } from "@tiptap/core";
import { ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import type { ComponentType } from "react";

export type NodeViews = Record<string, ComponentType<ReactNodeViewProps>>;

/**
 * The editor's React views on the schema's nodes, by name
 * (`extensionsFor`'s list is flat for this): the schema files stay free of
 * React and the DOM, so the codec and its tests build the same schema in
 * Node. Each editor passes only the views its dialects use, so the compact
 * chunk carries no picture or game view. A node the dialect does not hold
 * has no extension to attach to.
 */
export function withNodeViews(
  extensions: AnyExtension[],
  views: NodeViews,
): AnyExtension[] {
  return extensions.map((extension) => {
    const view = views[extension.name];
    if (!view || extension.type !== "node") return extension;
    return (extension as Node).extend({
      addNodeView() {
        return ReactNodeViewRenderer(view);
      },
    });
  });
}

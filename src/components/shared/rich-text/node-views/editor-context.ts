"use client";

import { createContext, useContext } from "react";
import type { UiLang } from "@/shared/i18n/ui-text";
import type { DialectName } from "@/shared/text/markdown/dialects";

/**
 * What the node views need from the editor around them. They are drawn by
 * TipTap through portals inside `Tiptap.Content`, so a provider around it
 * reaches them, as Base UI's portal context does.
 */
export const RichEditorContext = createContext<{
  lang: UiLang;
  dialect: DialectName;
}>({ lang: "pt-BR", dialect: "review" });

export const useRichEditor = () => useContext(RichEditorContext);

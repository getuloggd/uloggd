import { loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/plugins/lucide-icons";
import { docs } from "@/.source/server";
import { docsI18n } from "./i18n";

// `icon:` in a page's front matter, or in a tab's meta.json, names a Lucide
// icon: the tabs and the sidebar draw it beside the title.
export const source = loader({
  baseUrl: "/developers/docs",
  i18n: docsI18n,
  source: docs.toFumadocsSource(),
  plugins: [lucideIconsPlugin()],
});

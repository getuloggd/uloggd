"use client";

import { Accessibility, Gem, SwatchBook, Type } from "lucide-react";
import { useSyncExternalStore, type CSSProperties } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { saveThemePreference, THEME_CHANGE_EVENT } from "./theme-manager";
import {
  isThemePreference,
  type ThemePreference,
} from "@/features/settings/theme";
import {
  type InterfaceFont,
  type InterfacePreferences,
  type ReadingSize,
} from "@/features/settings/interface-preferences";
import {
  updateInterfacePreferences as writeInterfacePreferences,
  useInterfacePreferences,
} from "@/features/settings/use-interface-preferences";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  ChoiceDot,
  SettingsCard,
  SettingsSwitchRow,
  settingsChoiceItemClass,
} from "./settings-card";

/**
 * The colours of each theme's miniature. Fixed on purpose: a preview of the
 * light theme has to look light while the page around it is dark.
 */
type Swatch = { canvas: string; panel: string; raised: string };
const DARK: Swatch = { canvas: "#0f0e11", panel: "#17151b", raised: "#25232a" };
const LIGHT: Swatch = {
  canvas: "#f5f6f8",
  panel: "#ffffff",
  raised: "#dfe2e7",
};

const themes: Array<{
  id: ThemePreference;
  swatch: Swatch;
  label: Record<UiLang, string>;
  description: Record<UiLang, string>;
}> = [
  {
    id: "auto",
    swatch: DARK,
    label: { "pt-BR": "Automático", en: "Automatic", es: "Automático" },
    description: {
      "pt-BR": "Acompanha a aparência do seu dispositivo.",
      en: "Follows your device appearance.",
      es: "Sigue la apariencia de tu dispositivo.",
    },
  },
  {
    id: "light",
    swatch: LIGHT,
    label: { "pt-BR": "Claro", en: "Light", es: "Claro" },
    description: {
      "pt-BR": "Superfícies claras com contraste confortável.",
      en: "Light surfaces with comfortable contrast.",
      es: "Superficies claras con contraste cómodo.",
    },
  },
  {
    id: "gray",
    swatch: { canvas: "#2b2d31", panel: "#313338", raised: "#4a4d54" },
    label: { "pt-BR": "Cinza", en: "Gray", es: "Gris" },
    description: {
      "pt-BR": "Cinza médio e suave, entre o claro e o escuro.",
      en: "A soft mid gray, between light and dark.",
      es: "Gris medio y suave, entre el claro y el oscuro.",
    },
  },
  {
    id: "dark",
    swatch: DARK,
    label: { "pt-BR": "Escuro", en: "Dark", es: "Oscuro" },
    description: {
      "pt-BR": "A experiência clássica do uloggd.",
      en: "The classic uloggd experience.",
      es: "La experiencia clásica de uloggd.",
    },
  },
  {
    id: "onyx",
    swatch: { canvas: "#050506", panel: "#0b0b0d", raised: "#202024" },
    label: { "pt-BR": "Ônix", en: "Onyx", es: "Ónix" },
    description: {
      "pt-BR": "Pretos profundos para ambientes com pouca luz.",
      en: "Deep blacks for low-light environments.",
      es: "Negros profundos para entornos con poca luz.",
    },
  },
];

function swatchStyle(swatch: Swatch) {
  return {
    "--preview-canvas": swatch.canvas,
    "--preview-panel": swatch.panel,
    "--preview-raised": swatch.raised,
  } as CSSProperties;
}

/** A sidebar and three content bars, in one theme's colours. */
function Miniature() {
  return (
    <>
      <span className="block bg-(--preview-panel)" />
      <span className="grid content-start gap-1.5 px-1.75 py-2.5">
        <span className="block h-1.5 w-full rounded-2 bg-(--preview-raised)" />
        <span className="block h-1.5 w-[72%] rounded-2 bg-(--preview-raised)" />
        <span className="block h-5 w-[86%] rounded-2 bg-(--preview-raised)" />
      </span>
    </>
  );
}

/**
 * The box drawn inside each choice on this tab. Inside the radio item rather
 * than on it, for the reason given at `settingsChoiceClass`, and drawn as
 * that box is, so a choice looks the same on every tab: filled as a field
 * (`--field-fill`, the inset well in the dark themes and white in light),
 * edged in the quiet card edge in the dark themes and the field's outline
 * in light, at the same 9px corner, a hover that strengthens the edge. The
 * tiles had been raised over the card in the dark themes, beside the
 * sunken choices of Privacidade and Preferências. The chosen tile's edge
 * is the strongest in its row in every theme. Hovered, a tile answers as
 * the rows do, chosen or not (`settingsChoiceClass`).
 */
const optionBoxClass =
  "relative rounded-9 border border-(--choice-border) bg-(--field-fill) text-left transition-[background-color,border-color,scale] duration-(--motion-quick) group-hover:border-(--choice-border-hover) group-hover:bg-hover group-active:scale-[0.985] group-data-checked:border-(--choice-border-checked) group-data-checked:bg-brand-wash group-data-checked:group-hover:border-brand-bright group-data-checked:group-hover:bg-brand/20";

export function AppearanceSettings({ lang }: { lang: UiLang }) {
  const selected = useSyncExternalStore(
    (notify) => {
      window.addEventListener(THEME_CHANGE_EVENT, notify);
      return () => window.removeEventListener(THEME_CHANGE_EVENT, notify);
    },
    () => {
      const preference = document.documentElement.dataset.themePreference;
      return isThemePreference(preference) ? preference : "auto";
    },
    () => "auto" as ThemePreference,
  );

  return (
    <div className="grid min-w-0 gap-4">
      <SettingsCard
        id="appearance-title"
        icon={SwatchBook}
        title={tri(lang, "Tema do uloggd", "uloggd theme", "Tema de uloggd")}
        description={tri(
          lang,
          "Escolha como as superfícies, textos e controles aparecem neste dispositivo. A alteração é aplicada na hora.",
          "Choose how surfaces, text, and controls appear on this device. Changes apply immediately.",
          "Elige cómo se ven las superficies, los textos y los controles en este dispositivo. El cambio se aplica al instante.",
        )}
      >
        <div className="@container">
          {/* One choice of five, so a round mark rather than a checkbox's
              square. Up to three columns: five themes in a row of four or
              five leave one alone underneath. Below three (three 280px tracks
              and two gaps, 860px), automatic takes the whole first row and
              the four fixed themes pair up under it, the light ones and then
              the dark ones, from two 280px tracks (570px), so a tablet at
              768px pairs them as 1024px does rather than stacking five. */}
          <RadioGroup
            className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(280px,calc((100%_-_20px)/3))),1fr))] gap-2.5"
            value={selected}
            onValueChange={(value) =>
              saveThemePreference(value as ThemePreference)
            }
            aria-labelledby="appearance-title"
          >
            {themes.map((theme) => (
              <RadioGroupItem
                className={cn(
                  settingsChoiceItemClass,
                  theme.id === "auto" && "@max-[860px]:col-span-full",
                )}
                data-theme-preview={theme.id}
                key={theme.id}
                value={theme.id}
              >
                <span
                  className={cn(
                    optionBoxClass,
                    "grid min-h-24 grid-cols-[72px_minmax(0,1fr)_18px] items-center gap-3 overflow-hidden p-2.5 sm:grid-cols-[82px_minmax(0,1fr)_18px]",
                  )}
                >
                  <span
                    className="relative grid h-15 w-18 grid-cols-[19px_minmax(0,1fr)] overflow-hidden rounded-7 border border-[rgb(127_127_127/24%)] bg-(--preview-canvas) sm:h-17 sm:w-20.5"
                    style={swatchStyle(theme.swatch)}
                    aria-hidden
                  >
                    <Miniature />
                    {/* Automatic overlays a light copy of the same miniature,
                        cut diagonally, so the split runs across the canvas,
                        the rail and the bars alike. */}
                    {theme.id === "auto" && (
                      <span
                        className="absolute inset-0 grid grid-cols-[19px_minmax(0,1fr)] bg-(--preview-canvas) [clip-path:polygon(0_0,62%_0,38%_100%,0_100%)]"
                        style={swatchStyle(LIGHT)}
                      >
                        <Miniature />
                      </span>
                    )}
                  </span>
                  <span className="grid min-w-0 gap-1">
                    <strong className="text-12 font-[620] text-fg">
                      {theme.label[lang]}
                    </strong>
                    <small className="text-11 leading-[1.45] text-muted">
                      {theme.description[lang]}
                    </small>
                  </span>
                  <ChoiceDot />
                </span>
              </RadioGroupItem>
            ))}
          </RadioGroup>
        </div>
        <p className="m-0 text-10 text-muted">
          {tri(
            lang,
            "Esta preferência é salva somente neste navegador.",
            "This preference is saved only in this browser.",
            "Esta preferencia se guarda solo en este navegador.",
          )}
        </p>
      </SettingsCard>
      <InterfacePreferencesCard lang={lang} />
    </div>
  );
}

/**
 * Font, reading size and motion. Here rather than in Preferências: they are
 * how the site looks and moves, which is where people look for them.
 */
function InterfacePreferencesCard({ lang }: { lang: UiLang }) {
  const interfacePreferences = useInterfacePreferences();

  function update(changes: Partial<InterfacePreferences>) {
    writeInterfacePreferences(interfacePreferences, changes);
  }

  const fontOptions: Array<{
    id: InterfaceFont;
    title: string;
    sample: string;
    family: string;
  }> = [
    {
      id: "inter",
      title: "Inter",
      sample: tri(
        lang,
        "Clara e familiar",
        "Clear and familiar",
        "Clara y familiar",
      ),
      family: "[font-family:var(--font-inter),sans-serif]",
    },
    {
      id: "system",
      title: tri(lang, "Do sistema", "System", "Del sistema"),
      sample: tri(
        lang,
        "Combina com o aparelho",
        "Matches your device",
        "Combina con tu dispositivo",
      ),
      family:
        '[font-family:-apple-system,BlinkMacSystemFont,"Segoe_UI",sans-serif]',
    },
    {
      id: "source-sans",
      title: "Source Sans 3",
      sample: tri(
        lang,
        "Aberta e equilibrada",
        "Open and balanced",
        "Abierta y equilibrada",
      ),
      family: "[font-family:var(--font-source-sans),sans-serif]",
    },
    {
      id: "readable",
      title: "Atkinson Hyperlegible",
      sample: tri(
        lang,
        "Letras mais distintas",
        "More distinct letters",
        "Letras más distintas",
      ),
      family: "[font-family:var(--font-readable),Verdana,Tahoma,sans-serif]",
    },
    {
      id: "serif",
      title: "Source Serif 4",
      sample: tri(
        lang,
        "Confortável para textos",
        "Comfortable for reading",
        "Cómoda para leer",
      ),
      family: "[font-family:var(--font-source-serif),Georgia,serif]",
    },
  ];
  const sizeOptions: Array<{ id: ReadingSize; label: string; sample: string }> =
    [
      {
        id: "standard",
        label: tri(lang, "Padrão", "Standard", "Estándar"),
        sample: "text-12",
      },
      {
        id: "large",
        label: tri(lang, "Grande", "Large", "Grande"),
        sample: "text-15",
      },
      {
        id: "extra-large",
        label: tri(lang, "Maior", "Extra large", "Más grande"),
        sample: "text-18",
      },
    ];

  return (
    <SettingsCard
      id="interface-title"
      icon={Type}
      title={tri(
        lang,
        "Texto e acessibilidade",
        "Text and accessibility",
        "Texto y accesibilidad",
      )}
      description={tri(
        lang,
        "Ajustes locais aplicados imediatamente neste dispositivo.",
        "Local adjustments applied immediately on this device.",
        "Ajustes locales aplicados de inmediato en este dispositivo.",
      )}
      bodyClassName="gap-5"
    >
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend
          id="interface-font-legend"
          className="mb-2.25 p-0 text-11 font-[620] text-dim"
        >
          {tri(
            lang,
            "Fonte da interface",
            "Interface font",
            "Fuente de la interfaz",
          )}
        </legend>
        {/* Five fonts in one row once each has 140px (732px); narrower,
            three over two, the two below taking half the row each. Filling
            the row with as many as fit left "Source Serif 4" alone under
            the other four at 768px. A phone lists them one per row. */}
        <div className="@container">
          <RadioGroup
            className="grid gap-2 sm:grid-cols-6 @min-[732px]:grid-cols-5"
            value={interfacePreferences.font}
            aria-labelledby="interface-font-legend"
            onValueChange={(next) => update({ font: next as InterfaceFont })}
          >
            {fontOptions.map((option, index) => (
              <RadioGroupItem
                className={cn(
                  settingsChoiceItemClass,
                  index < 3 ? "sm:col-span-2" : "sm:col-span-3",
                  "@min-[732px]:col-span-1",
                )}
                data-font={option.id}
                value={option.id}
                key={option.id}
              >
                <span
                  className={cn(
                    optionBoxClass,
                    option.family,
                    "grid min-h-17 grid-cols-[42px_minmax(0,1fr)_18px] items-center gap-x-3 p-3.25 sm:min-h-26 sm:grid-cols-1 sm:content-start sm:justify-items-start",
                  )}
                >
                  <span
                    className="row-span-2 text-24 font-[650] tracking-[-0.05em] text-fg sm:row-span-1"
                    aria-hidden
                  >
                    Aa
                  </span>
                  <strong className="block max-w-full min-w-0 truncate text-11 leading-tight font-[620] text-fg sm:mt-1.75">
                    {option.title}
                  </strong>
                  <span className="row-span-2 sm:absolute sm:top-2.5 sm:right-2.5">
                    <ChoiceDot />
                  </span>
                  <small className="block max-w-full min-w-0 truncate text-10 text-muted sm:mt-0.75">
                    {option.sample}
                  </small>
                </span>
              </RadioGroupItem>
            ))}
          </RadioGroup>
        </div>
      </fieldset>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend
          id="interface-size-legend"
          className="mb-2.25 p-0 text-11 font-[620] text-dim"
        >
          {tri(lang, "Tamanho de leitura", "Reading size", "Tamaño de lectura")}
        </legend>
        <RadioGroup
          className="grid gap-2 sm:grid-cols-3"
          value={interfacePreferences.readingSize}
          aria-labelledby="interface-size-legend"
          onValueChange={(next) => update({ readingSize: next as ReadingSize })}
        >
          {sizeOptions.map((option) => (
            <RadioGroupItem
              className={settingsChoiceItemClass}
              data-size={option.id}
              value={option.id}
              key={option.id}
            >
              <span
                className={cn(
                  optionBoxClass,
                  "flex min-h-13 items-center justify-center gap-2.25 px-3 py-2",
                )}
              >
                <b
                  className={cn("font-[620] text-fg", option.sample)}
                  aria-hidden
                >
                  Aa
                </b>
                <span className="text-10 font-semibold text-muted">
                  {option.label}
                </span>
                <span className="absolute top-1/2 right-3 -translate-y-1/2">
                  <ChoiceDot />
                </span>
              </span>
            </RadioGroupItem>
          ))}
        </RadioGroup>
      </fieldset>
      <SettingsSwitchRow
        icon={Accessibility}
        title={tri(
          lang,
          "Reduzir movimento",
          "Reduce motion",
          "Reducir movimiento",
        )}
        detail={tri(
          lang,
          "Remove deslocamentos e animações automáticas.",
          "Removes movement and automatic animations.",
          "Elimina desplazamientos y animaciones automáticas.",
        )}
        control={
          <Switch
            id="reduce-interface-motion"
            aria-label={tri(
              lang,
              "Reduzir movimento",
              "Reduce motion",
              "Reducir movimiento",
            )}
            checked={interfacePreferences.reduceMotion}
            onCheckedChange={(reduceMotion) => update({ reduceMotion })}
          />
        }
      />
      <SettingsSwitchRow
        icon={Gem}
        title={tri(
          lang,
          "Avisos de minério",
          "Mineral notices",
          "Avisos de minerales",
        )}
        detail={tri(
          lang,
          "O aviso no canto quando você ganha um minério. Desligar não muda o que você ganha, só deixa de avisar.",
          "The notice in the corner when you get a mineral. Turning it off does not change what you earn, only whether you are told.",
          "El aviso en la esquina cuando consigues un mineral. Desactivarlo no cambia lo que ganas, solo si se te avisa.",
        )}
        control={
          <Switch
            id="mineral-notices"
            aria-label={tri(
              lang,
              "Avisos de minério",
              "Mineral notices",
              "Avisos de minerales",
            )}
            checked={interfacePreferences.mineralNotices}
            onCheckedChange={(mineralNotices) => update({ mineralNotices })}
          />
        }
      />
    </SettingsCard>
  );
}

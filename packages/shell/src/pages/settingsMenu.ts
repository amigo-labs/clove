import { SETTINGS_PAGES, type GameUi, type SettingsPage, type UiField } from "@clove/core";
import type { Settings } from "../settings";
import { ask, type PageContext, type PageGame } from "./context";
import { offlinePage, savesPage } from "./data";
import {
  applyAudio,
  applyControls,
  applyDisplay,
  audioFields,
  audioPage,
  controlsFields,
  displayFields,
  displayPage,
} from "./forms";
import { keysPage } from "./keys";

const LANGUAGES: readonly (readonly [Settings["language"], string])[] = [
  ["de", "Deutsch"],
  ["en", "English"],
  ["ru", "Русский"],
];

/** Abschnitt: jedes Feld ohne eigene Gruppe bekommt die Überschrift `group`. */
function section(group: string, fields: readonly UiField[]): UiField[] {
  return fields.map((f) => ({ ...f, group: f.group ?? group }));
}

/** Alle Felder der Seite: Sprache, dann Ton, Darstellung und Steuerung als Abschnitte. */
function allFields(c: PageContext): UiField[] {
  const t = c.t();
  const locale = c.locale();
  return [
    {
      kind: "choice",
      id: "language",
      label: t("language"),
      options: [
        { value: "auto", label: t("languageAuto") },
        ...LANGUAGES.map(([value, label]) => ({ value, label })),
      ],
      value: c.settings().language,
    },
    ...section(SETTINGS_PAGES.audio[locale], audioFields(c)),
    ...section(SETTINGS_PAGES.display[locale], displayFields(c)),
    ...section(t("controls"), controlsFields(c)),
  ];
}

/** Eine gemeinsame Seite, wie sie die Spiele über `GameUi.settings` öffnen. */
export async function settingsPage(
  ui: GameUi,
  c: PageContext,
  page: SettingsPage,
  game?: PageGame,
): Promise<void> {
  switch (page) {
    case "keys":
      if (game?.keys) await keysPage(ui, c, { ...game, keys: game.keys });
      return;
    case "audio":
      return audioPage(ui, c);
    case "display":
      return displayPage(ui, c);
  }
}

/**
 * `#/settings`: eine Seite mit allen Einstellungen, jede Änderung gilt sofort.
 * Eigene Seiten haben nur die Tastenbelegung je Spiel, die Spielstände und die
 * Spieldaten. Endet mit Zurück; ein Sprachwechsel baut die Route neu auf.
 */
export async function settingsMenu(ui: GameUi, c: PageContext): Promise<void> {
  for (;;) {
    const t = c.t();
    const locale = c.locale();
    const r = await ask(ui, c, {
      kind: "form",
      title: t("settings"),
      fields: allFields(c),
      actions: [
        ...c.games
          .filter((g) => g.keys)
          .map((g) => ({ id: `keys:${g.id}`, label: `${SETTINGS_PAGES.keys[locale]} ${g.title}` })),
        { id: "saves", label: t("saves") },
        { id: "offline", label: t("offline") },
        { id: "back", label: t("back") },
      ],
      back: "back",
      onChange: (values, changed) => {
        if (changed === "language") {
          const v = values["language"];
          const lang = v === "auto" ? "auto" : LANGUAGES.find(([id]) => id === v)?.[0];
          if (lang) c.update({ language: lang });
          return;
        }
        applyAudio(c, values, changed);
        applyDisplay(c, values, changed);
        applyControls(c, values, changed);
        return allFields(c);
      },
    });
    const [page, id] = r.id.split(":");
    switch (page) {
      case "keys":
        await settingsPage(
          ui,
          c,
          "keys",
          c.games.find((g) => g.id === id),
        );
        break;
      case "saves":
        await savesPage(ui, c);
        break;
      case "offline":
        await offlinePage(ui, c);
        break;
      default:
        return;
    }
  }
}

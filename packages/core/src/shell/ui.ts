import type { ControlsSheet, HudSprite, LocalLabel } from "./GameModule";

/**
 * HTML-Bildschirme der Shell. Das Spiel behält Ablauf, Regeln und Speicherstände;
 * wo früher ein eigener Menü- oder Zwischenbildschirm lief, beschreibt es ihn als
 * Daten und wartet mit `GameHost.ui.show()` auf die Antwort. Die Shell zeichnet
 * generische Bausteine (Menü, Formular, Text, Eingabe, Abfrage, Hinweis, Video, Bühne) und
 * kennt keine spielspezifischen Seiten. Texte kommen fertig übersetzt vom Spiel.
 */

/** Bild aus den Original-Assets: Ausschnitt eines Bildes (`sprite`) oder ein ganzes Bild. */
export type UiImage =
  | { readonly sprite: HudSprite; readonly alt?: string }
  | { readonly url: string; readonly w: number; readonly h: number; readonly alt?: string };

/** Auswählbarer Eintrag (Menüpunkt, Knopf). */
export interface UiItem {
  readonly id: string;
  readonly label: string;
  /** Zweite Zeile bzw. Hinweis neben dem Eintrag. */
  readonly hint?: string;
  readonly disabled?: boolean;
  /** Vorschaubild, gezeigt solange der Eintrag gewählt ist (z. B. Levelauswahl). */
  readonly image?: UiImage;
  /** Weiterer Inhalt in der Vorschau, solange der Eintrag gewählt ist (z. B. Tastenübersicht). */
  readonly preview?: readonly UiBlock[];
  /** Bild im Eintrag selbst (Spielkarte im Launcher). */
  readonly icon?: UiImage;
  /** Akzent eines Spiels für diesen Eintrag (`data-game`, Spielkarten im Launcher). */
  readonly theme?: string;
}

/** Inhalt neben oder über den Einträgen. */
export type UiBlock =
  | {
      readonly kind: "lines";
      readonly lines: readonly string[];
      readonly heading?: string;
      readonly tone?: "normal" | "accent" | "dim";
      readonly align?: "left" | "center";
      /** Feste Zeichenbreite (Readme, Tabellen aus dem Original). */
      readonly mono?: boolean;
      /** Auftritt: `spread` läuft mit wachsendem Zeichenabstand auf (NEO-ARTS „presents“). */
      readonly effect?: "spread";
    }
  | {
      readonly kind: "table";
      readonly caption?: string;
      readonly head?: readonly string[];
      readonly rows: readonly (readonly string[])[];
      /** Hervorgehobene Zeile (eigener Eintrag), 0-basiert. */
      readonly highlight?: number;
    }
  | {
      readonly kind: "controls";
      readonly sheet: ControlsSheet;
      /** Spiel, dessen Belegung (Tasten, Pad) die Übersicht zeigt; Vorgabe das laufende. */
      readonly game?: string;
    }
  | { readonly kind: "image"; readonly image: UiImage };

/** Gemeinsames aller Felder: Gruppe (Abschnittsüberschrift), z. B. „Spieler 2“. */
interface UiFieldBase {
  readonly group?: string;
}

/** Feld eines Formulars (Optionen). Werte: Auswahl als Text, Bereich als Zahl, Taste als Code. */
export type UiField = UiFieldBase &
  (
    | {
        readonly kind: "choice";
        readonly id: string;
        readonly label: string;
        readonly options: readonly { readonly value: string; readonly label: string }[];
        readonly value: string;
        readonly hint?: string;
      }
    | {
        readonly kind: "range";
        readonly id: string;
        readonly label: string;
        readonly min: number;
        readonly max: number;
        readonly step: number;
        readonly value: number;
        /** Anzeige des Werts (z. B. „90 %“). */
        readonly text?: string;
      }
    | {
        /**
         * Tastenbelegung: Bestätigen nimmt die nächste Taste dazu (ist das Feld voll,
         * ersetzt sie die letzte), Rücktaste entfernt die letzte. Wert in `UiValues`:
         * die Codes durch Leerzeichen getrennt.
         */
        readonly kind: "key";
        readonly id: string;
        readonly label: string;
        /** Belegte Tasten (`KeyboardEvent.code`). */
        readonly value: readonly string[];
        /** Höchstens so viele Tasten. */
        readonly max: number;
        /** Hervorheben, z. B. doppelt belegt. */
        readonly warn?: boolean;
      }
    | {
        readonly kind: "info";
        readonly id: string;
        readonly text: string;
        readonly tone?: "normal" | "dim" | "warn";
      }
  );

export type UiValues = Readonly<Record<string, string | number>>;

interface UiBase {
  readonly title?: string;
  /** Zweite Titelzeile (z. B. der Levelname in der Pause). */
  readonly subtitle?: string;
  /** Akzent eines Spiels (`data-game`), wo die Seite selbst keinem gehört (Einstellungen). */
  readonly theme?: string;
  /** `none`: ohne Rahmen und Marke (Vorspann-Bilder wie das NEO-ARTS-Logo). */
  readonly chrome?: "none";
  /** Über dem eingefrorenen Spielbild (Pause, Continue); sonst ersetzt der Bildschirm es. */
  readonly over?: "level";
  /** Antwort-ID für Esc bzw. Pad-B; ohne sie ist Zurück wirkungslos. */
  readonly back?: string;
  /** Geräusche des Spiels für Bewegen und Bestätigen. */
  readonly sounds?: { readonly move?: () => void; readonly select?: () => void };
}

/** Menü: Einträge, Esc → `back`. Antwort `{ id }`. */
export interface UiMenu extends UiBase {
  readonly kind: "menu";
  /** Großes Logo (Hauptmenü); sonst zeigt die Shell das Markenlogo klein im Kopf (`brand`). */
  readonly logo?: UiImage;
  readonly items: readonly UiItem[];
  /** Vorgewählter Eintrag. */
  readonly selected?: string;
  /** Inhalt über den Einträgen. */
  readonly blocks?: readonly UiBlock[];
  /** Inhalt in einer zweiten Spalte (z. B. Highscores, Tastenübersicht). */
  readonly aside?: readonly UiBlock[];
  /** Einträge als Raster mit so vielen Spalten (z. B. Speicherplätze). */
  readonly columns?: number;
  /** Tippfolgen (Kleinbuchstaben) → Antwort-ID, z. B. das Osterei „lov“. */
  readonly secret?: Readonly<Record<string, string>>;
}

/**
 * Formular (Optionen): Felder und Aktionen. Jede Änderung meldet `onChange` mit allen
 * Werten; die Rückgabe ersetzt die Felder (abgeleitete Anzeigen, Abhängigkeiten).
 * Antwort `{ id, values }` mit der gewählten Aktion bzw. `back`.
 */
export interface UiForm extends UiBase {
  readonly kind: "form";
  readonly fields: readonly UiField[];
  readonly actions: readonly UiItem[];
  readonly blocks?: readonly UiBlock[];
  readonly onChange?: (values: UiValues, changed: string) => readonly UiField[] | void;
  /** Prüft eine aufgenommene Taste; `false` verwirft sie. */
  readonly acceptKey?: (code: string) => boolean;
  /** Anzeigename einer Taste. */
  readonly keyText?: (code: string) => string;
}

/** Text (Info, Credits): Blöcke und optional ein hohes Bild. Antwort `{ id: "done" }` bzw. `back`. */
export interface UiText extends UiBase {
  readonly kind: "text";
  readonly blocks: readonly UiBlock[];
  readonly image?: UiImage;
  /** `manual`: mit Pfeilen blättern; sonst läuft der Text von selbst durch und endet. */
  readonly scroll: "manual" | { readonly pxPerSecond: number };
  /** Beschriftung des Knopfs, der den Bildschirm schließt. */
  readonly done: string;
}

/** Texteingabe (Namen). Antwort `{ id: "ok", values }`. */
export interface UiInput extends UiBase {
  readonly kind: "input";
  readonly lines?: readonly string[];
  readonly fields: readonly {
    readonly id: string;
    readonly label: string;
    readonly max: number;
    readonly value?: string;
  }[];
  readonly ok: string;
}

/**
 * Abfrage (Continue): Einträge und optional ein Countdown, der ohne Antwort mit
 * `{ id: "timeout" }` endet.
 */
export interface UiConfirm extends UiBase {
  readonly kind: "confirm";
  readonly image?: UiImage;
  readonly lines?: readonly string[];
  readonly items: readonly UiItem[];
  readonly selected?: string;
  readonly countdown?: {
    readonly from: number;
    readonly ms: number;
    /** Zurück (Esc) zählt so viel schneller weiter, statt den Bildschirm zu schließen. */
    readonly faster?: number;
  };
}

/**
 * Hinweis (Get Ready, Ladebildschirm, Abschied). Endet je nach `until` auf
 * Bestätigen/Zurück (`key`), auf jede Taste (`any`), sobald `progress()` 1
 * erreicht, oder nach einer Zeit.
 */
export interface UiNotice extends UiBase {
  readonly kind: "notice";
  readonly lines?: readonly string[];
  readonly blocks?: readonly UiBlock[];
  readonly image?: UiImage;
  /** Ladefortschritt 0…1 (Balken); bei `until: "key"`/`"any"` gilt die Taste erst bei 1. */
  readonly progress?: () => number;
  /** Aufforderung, sobald eine Taste weiterführt (z. B. „Press any key to start!“). */
  readonly prompt?: string;
  readonly until: "key" | "any" | "progress" | { readonly ms: number };
}

/** Video der Original-Assets (DoveZ). Antwort `{ id: "done" }` (zu Ende, Esc, Fehler). */
export interface UiVideo extends UiBase {
  readonly kind: "video";
  readonly url: string;
  /** Text bis das Video läuft. */
  readonly loading?: string;
}

/**
 * Ein Element der Bühne (`UiStage`), in logischen Pixeln der Bühne. Die Shell
 * zeichnet jedes als HTML-Element: Bildausschnitt, Fläche bzw. Leuchtfleck, Text.
 */
export type UiStageItem =
  | {
      readonly kind: "sprite";
      readonly sprite: HudSprite;
      readonly x: number;
      readonly y: number;
      /** Zielgröße; Vorgabe die des Ausschnitts. */
      readonly w?: number;
      readonly h?: number;
      readonly alpha?: number;
      /** Additiv über das Bisherige (Leuchten). */
      readonly add?: boolean;
      /** Drehung um die Mitte in Grad. */
      readonly rotate?: number;
    }
  | {
      readonly kind: "fill";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      /** CSS-Farbe. */
      readonly color: string;
      readonly alpha?: number;
      readonly add?: boolean;
      /** Weicher runder Fleck (zur Mitte deckend) statt einer Fläche. */
      readonly glow?: boolean;
    }
  | {
      readonly kind: "text";
      readonly text: string;
      readonly x: number;
      readonly y: number;
      /** Schrifthöhe in logischen Pixeln. */
      readonly size: number;
      readonly color: string;
      readonly alpha?: number;
      /** `center`: `x` ist die Mitte, `right`: das rechte Ende. */
      readonly align?: "left" | "center" | "right";
    };

/**
 * Bühne: eine Original-Animation außerhalb der Level (Vorspann, Logos, Abspann) als
 * HTML. Das Spiel rechnet weiter im eigenen Takt und liefert je Anzeigebild die
 * Elemente; `null` beendet sie mit `{ id: "done" }`. Bestätigen, Zurück oder ein
 * Klick überspringen sie mit `{ id: "skip" }`.
 */
export interface UiStage extends UiBase {
  readonly kind: "stage";
  readonly width: number;
  readonly height: number;
  /** CSS-Farbe hinter den Elementen (Vorgabe Schwarz). */
  readonly background?: string;
  /** Bilder, die vor dem ersten Bild geladen sein sollen (URLs). */
  readonly preload?: readonly string[];
  /** `ms` seit dem ersten Bild. Die Elemente von hinten nach vorn. */
  frame(ms: number): readonly UiStageItem[] | null;
}

export type UiScreen =
  | UiMenu
  | UiForm
  | UiText
  | UiInput
  | UiConfirm
  | UiNotice
  | UiVideo
  | UiStage;

export interface UiReply {
  readonly id: string;
  readonly values?: UiValues;
}

/** Einstellungsseiten der Shell, die die Spiele in ihren Optionen anbieten. */
export type SettingsPage = "keys" | "audio" | "display";

/** Gleiche Beschriftung der gemeinsamen Seiten in beiden Spielen. */
export const SETTINGS_PAGES: Readonly<Record<SettingsPage, LocalLabel>> = {
  keys: { de: "Tastenbelegung", en: "Key bindings", ru: "Раскладка клавиш" },
  audio: { de: "Ton", en: "Sound", ru: "Звук" },
  display: { de: "Darstellung", en: "Display", ru: "Изображение" },
};

/** Ist `id` eine der gemeinsamen Seiten (Antwort eines Menüs mit `settingsItems`)? */
export function isSettingsPage(id: string): id is SettingsPage {
  return Object.hasOwn(SETTINGS_PAGES, id);
}

/** Menüpunkte der gemeinsamen Seiten, beschriftet in `lang`. */
export function settingsItems(lang: keyof LocalLabel): UiItem[] {
  return (Object.keys(SETTINGS_PAGES) as SettingsPage[]).map((id) => ({
    id,
    label: SETTINGS_PAGES[id][lang],
  }));
}

/** Highscoreliste als Tabelle: Platz, Name, Punkte; `highlight` markiert den eigenen Platz. */
export function highscoreTable(
  list: readonly { readonly name: string; readonly score: number }[],
  o: { readonly caption?: string | undefined; readonly highlight?: number | undefined } = {},
): UiBlock {
  return {
    kind: "table",
    ...(o.caption ? { caption: o.caption } : {}),
    rows: list.map((e, i) => [`${i + 1}.`, e.name, String(e.score)]),
    ...(o.highlight !== undefined && o.highlight >= 0 ? { highlight: o.highlight } : {}),
  };
}

/** Gleiche Texte der Pause in beiden Spielen. */
export const PAUSE_TEXTS = {
  title: { de: "Pause", en: "Pause", ru: "Пауза" },
  resume: { de: "Weiter", en: "Resume", ru: "Продолжить" },
  quit: { de: "Spiel beenden", en: "Quit game", ru: "Выйти из игры" },
} as const satisfies Readonly<Record<string, LocalLabel>>;

export interface GameUi {
  /**
   * Zeigt einen Bildschirm, bis er beantwortet ist. Ein neuer Aufruf ersetzt einen
   * offenen; `signal` schließt ihn vorzeitig (Antwort `{ id: "aborted" }`).
   */
  show(screen: UiScreen, signal?: AbortSignal): Promise<UiReply>;
  /**
   * Öffnet eine Einstellungsseite der Shell (dieselbe wie unter `#/settings`)
   * und kehrt zurück, wenn sie geschlossen wird. Änderungen gelten sofort.
   */
  settings?(page: SettingsPage, signal?: AbortSignal): Promise<void>;
  /**
   * Marke des Spiels für den Kopf aller Seitenbildschirme (einmal beim Start):
   * so tragen Untermenüs, Texte und Hinweise beider Spiele denselben Kopf.
   */
  brand?(brand: UiBrand): void;
}

export interface UiBrand {
  readonly name: string;
  readonly logo?: UiImage;
}

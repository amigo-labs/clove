import type { ProbeEntity } from "@clove/core";

/** Format von `pin.json`; `docs/verification/pins/README.md` beschreibt die Felder. */
export const PIN_VERSION = 1;

/** Ein Objekt in der Nähe der markierten Stelle, mit Abstand zu seinem Rechteck. */
export interface PinEntity extends ProbeEntity {
  /** Abstand der Stelle zum Rechteck in Spielpixeln (0: die Stelle liegt darin). */
  readonly distance: number;
}

/** Vergleich eines nachgestellten Pins mit seinem Ausgangs-Pin (`pin:drive reshoot`). */
export interface PinComparison {
  readonly parentId: string;
  readonly sameLevel: boolean;
  readonly sameTick: boolean;
  /** Nur wenn beide Pins einen Kontroll-Hash tragen (DOVE). */
  readonly sameSimHash?: boolean;
  /** Dieselben Objekte an denselben Stellen in der Nähe. */
  readonly sameNearby: boolean;
  /** Anteil abweichender Pixel in `view.png` (0…1); `null` bei verschiedener Bildgröße. */
  readonly pixelsDiffering: number | null;
}

export interface Pin {
  readonly version: typeof PIN_VERSION;
  readonly id: string;
  readonly createdAt: string;
  /** `human`: im Browser mit F2 gesetzt; `agent`: von `pin:drive` geschossen. */
  readonly origin: "human" | "agent";
  /** Pin, den dieser nachstellt (`pin:drive reshoot`). */
  readonly parentId?: string;
  /** Die Beschreibung des Problems — der Auftrag an den Agenten. */
  readonly note: string;
  readonly game: string;
  /** Level wie in der URL-Option `level`; `null`, wenn kein Level lief. */
  readonly level: string | null;
  readonly tick: number | null;
  readonly seed: number | null;
  /** Kontroll-Hash der Simulation im gepinnten Tick (nur DOVE). */
  readonly simHash?: number;
  /** Markierte Stelle in Spielpixeln des Canvas (links oben = 0, 0). */
  readonly position: { readonly x: number; readonly y: number };
  /** Objekte im Umkreis der Stelle, nächste zuerst. */
  readonly nearby: readonly PinEntity[];
  /** Anzahl aller Objekte im Level zu diesem Tick. */
  readonly entityCount: number;
  readonly display: {
    readonly hud: string;
    readonly scale: string;
    readonly resolution: string;
    readonly scanlines: boolean;
    readonly motion: string;
    /**
     * Gezeichnete Grafikqualität (Einstellung „Grafik“, Auto schon aufgelöst); fehlt in
     * Pins von vor der Einstellung.
     */
    readonly graphics?: "low" | "high";
    /** Logische Größe des Spielbilds. */
    readonly logical: { readonly width: number; readonly height: number };
    /** Canvas in Gerätepixeln (so groß sind `view.png` und `mark.png`). */
    readonly canvas: { readonly width: number; readonly height: number };
    readonly viewport: { readonly width: number; readonly height: number };
    readonly dpr: number;
  };
  /** Einstellungen, die in die Eingabe der Simulation eingehen. */
  readonly input: { readonly autofire: boolean; readonly pointer: boolean };
  /** URL-Optionen der Sitzung (ohne `pin`). */
  readonly options: Readonly<Record<string, string>>;
  readonly url: string;
  /**
   * `exact`: ohne Spielereingabe aus den URL-Optionen entstanden, ein Nachstellen trifft
   * denselben Zustand. `approximate`: ein Mensch hat gespielt; nachgestellt werden Level,
   * Tick und Darstellung, nicht das Schiff und was es ausgelöst hat.
   */
  readonly reproduction: "exact" | "approximate";
  /** Die letzten Konsolenzeilen der Sitzung. */
  readonly console: readonly string[];
  readonly client: { readonly userAgent: string; readonly language: string };
  readonly comparison?: PinComparison;
}

/** Was der Browser an `POST __pin` schickt bzw. `clovePin.capture` zurückgibt. */
export interface PinUpload {
  readonly pin: Pin;
  /** Dateiname → PNG als Base64 (`view.png`, `mark.png`). */
  readonly files: Readonly<Record<string, string>>;
}

/** Schnittstelle für `pin:drive` (`window.clovePin`, nur mit `?pin=1`). */
export interface PinApi {
  /** Level und Tick, sobald ein Level läuft. */
  state(): Promise<{ level: string; tick: number } | null>;
  /** Die Uhr des Spiels anhalten bzw. weiterlaufen lassen. */
  freeze(on: boolean): void;
  /** Pin an der Stelle aufnehmen, ohne ihn zu speichern. */
  capture(request: {
    readonly x: number;
    readonly y: number;
    readonly note: string;
    readonly origin?: "human" | "agent";
    readonly parentId?: string;
    readonly reproduction?: "exact" | "approximate";
  }): Promise<PinUpload>;
}

const pad = (n: number, l = 2) => String(n).padStart(l, "0");

/** Kennung eines Pins aus der Uhrzeit: `20261208-141502-417`. */
export function pinId(d: Date): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`
  );
}

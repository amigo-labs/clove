/**
 * Wie ein Pin nachgestellt wird (`pin:drive reshoot`): rein, ohne Browser, damit Tests es
 * prüfen. Mit URL-Option `level` gestartete Pins nehmen ihre Optionen unverändert, über
 * das Menü gestartete starten das Level kurz vor dem Tick des Pins; beide behalten die
 * Ansicht (`view=flat`).
 */
import type { Pin } from "../src/debug/pinTypes";

/** Vorlauf in Ticks, wenn ein Pin ohne URL-Option `level` entstand (Start über das Menü). */
export const LEAD = 600;

/** Eine Aufnahme: Route, Tick, Stelle, Notiz, Einstellungen und Fenster. */
export interface Shot {
  /** Hash-Route mit Optionen, z. B. `#/dove?level=1&seed=1&from=2100`. */
  readonly url: string;
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  readonly note: string;
  readonly settings: Readonly<Record<string, string | boolean>>;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly parentId?: string;
  readonly reproduction?: "exact" | "approximate";
}

/** Die Aufnahme, die `pin` nachstellt. */
export function reshotOf(pin: Pin, note: string | undefined): Shot {
  if (pin.level === null || pin.tick === null) {
    throw new Error(`Pin ${pin.id} wurde außerhalb eines Levels gesetzt; nichts nachzustellen`);
  }
  const fromUrl = pin.options["level"] !== undefined;
  const options: Record<string, string> = fromUrl
    ? { ...pin.options }
    : {
        level: pin.level,
        from: String(Math.max(0, pin.tick - LEAD)),
        invincible: "1",
        ...(pin.seed !== null ? { seed: String(pin.seed) } : {}),
        // die Ansicht des Pins (z. B. `view=flat`) gilt auch beim Nachstellen
        ...(pin.options["view"] !== undefined ? { view: pin.options["view"] } : {}),
      };
  delete options["nosound"];
  return {
    url: `#/${pin.game}?${new URLSearchParams(options).toString()}`,
    tick: pin.tick,
    x: pin.position.x,
    y: pin.position.y,
    note: note ?? `Reshoot of ${pin.id}: ${pin.note}`,
    settings: {
      hud: pin.display.hud,
      scale: pin.display.scale,
      resolution: pin.display.resolution,
      scanlines: pin.display.scanlines,
      motion: pin.display.motion,
      // die gezeichnete Qualität, nicht Auto: headless (SwiftShader) wäre Auto niedrig
      ...(pin.display.graphics ? { graphics: pin.display.graphics } : {}),
      autofire: pin.input.autofire,
      pointer: pin.input.pointer,
    },
    viewport: pin.display.viewport,
    parentId: pin.id,
    reproduction: pin.reproduction,
  };
}

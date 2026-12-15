import type { GameHost, GraphicsQuality } from "@clove/core";

/**
 * Grafikqualität des nächsten Bildes: bei jedem Aufruf neu von der Shell gelesen, so dass
 * eine Änderung der Einstellung im laufenden Level das nächste Bild betrifft. Die flache
 * Ansicht (`view=flat`) zeichnet immer ohne Licht, Schatten und Seiten.
 */
export function frameQuality(host: Pick<GameHost, "graphics">, flat: boolean): GraphicsQuality {
  return flat ? "low" : (host.graphics?.() ?? "high");
}

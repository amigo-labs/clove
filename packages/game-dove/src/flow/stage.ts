import type { SpriteBatch } from "@clove/three-kit";

/** Etwas, das sein zuletzt aufgebautes Bild in den Batch schreibt. */
export interface Drawable {
  draw(batch: SpriteBatch): void;
}

/**
 * Was der Canvas zeigt: die gezeigten Bildschirme in der Reihenfolge des
 * Hinzufügens. Merkt sich, ob seit der letzten Abfrage einer hinzugekommen oder
 * entfernt wurde — dann ist das nächste Bild zu zeichnen, auch ohne neuen Tick.
 */
export class Stage {
  private readonly items: Drawable[] = [];
  private changed = true;

  add(item: Drawable): void {
    const i = this.items.indexOf(item);
    if (i >= 0) this.items.splice(i, 1);
    this.items.push(item);
    this.changed = true;
  }

  remove(item: Drawable): void {
    const i = this.items.indexOf(item);
    if (i < 0) return;
    this.items.splice(i, 1);
    this.changed = true;
  }

  /** Geändert seit der letzten Abfrage? Setzt die Marke zurück; anfangs gesetzt. */
  takeChanged(): boolean {
    const was = this.changed;
    this.changed = false;
    return was;
  }

  draw(batch: SpriteBatch): void {
    for (const item of this.items) item.draw(batch);
  }
}

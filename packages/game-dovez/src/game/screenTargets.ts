import { type Node, type Painter, RenderTex } from "../render/gfx";

/**
 * Render-Ziel der Momentaufnahme fürs Mosaik (`shot`, Kopie des letzten Bilds), einmal
 * je Spiel angelegt; in HD folgt es der Auflösung.
 */
export class ScreenTargets {
  readonly shot = new RenderTex(800, 600, false);

  constructor(readonly painter: Painter) {}

  /** Zeichnet `root` nach `target`; `clear` löscht vorher schwarz. */
  draw(root: Node, target: RenderTex, clear = false): void {
    this.painter.follow(target, false);
    this.painter.render(root, target, clear, 1);
  }

  destroy(): void {
    this.shot.destroy();
  }
}

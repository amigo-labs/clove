import { f32, type VbRnd } from "../sim/vb";

/** Rechteck `x1, y1, x2, y2`. */
export type Rect = readonly [number, number, number, number];

export const FADE_TICKS = 80;

/**
 * `FadeOut(richtung, abbrechbar)` (`0x545C70`): 80 Durchläufe à `Wait 16`.
 * Je Durchlauf wird das Bild in das Rechteck `rect` (16 px zu einer Seite
 * gestaucht) auf sich selbst kopiert, 20 % abgedunkelt und das Anfangsbild
 * mit α = `Me.518` (0,95 − 0,05 je Durchlauf) darübergelegt — eine Abblende
 * nach Schwarz. Richtung 0 staucht oben und unten, sonst eine zufällige
 * Seite (`Int(Rnd · 4)`); danach ein weiteres, hier unbenutztes `Rnd`.
 */
export class FadeLogic {
  readonly rect: Rect;
  alpha = 0.95;
  tick = 0;

  constructor(direction: number, rnd: VbRnd) {
    let [x1, y1, x2, y2] = [0, 0, 800, 600];
    if (direction === 0) {
      y1 = 16;
      y2 -= 16;
    } else {
      switch (Math.floor(rnd.next() * 4)) {
        case 0:
          x1 = 16;
          break;
        case 1:
          y1 = 16;
          break;
        case 2:
          x2 -= 16;
          break;
        case 3:
          y2 -= 16;
          break;
      }
    }
    // `Me.71C = CLng(60 · Rnd − 30)`
    rnd.next();
    this.rect = [x1, y1, x2, y2];
  }

  get done(): boolean {
    return this.tick >= FADE_TICKS;
  }

  step(): void {
    this.alpha = f32(this.alpha - 0.05);
    if (this.alpha <= 0) this.alpha = 0;
    this.tick++;
  }
}

/** Start-Logos und Osterei als Bühne der Shell; Dauerfeuer. */
import { describe, expect, test } from "bun:test";
import type { GameHost, HudSprite, UiStage } from "@clove/core";
import { withAutofire } from "../src/game/input";
import { LoveLogic, TEXT_TICK } from "../src/game/love";
import { intergeniesStage, loveStage, partnerLogoStage } from "../src/game/stages";
import { NO_INPUT } from "../src/sim/player";
import { VbRnd } from "../src/sim/vb";

const logo: HudSprite = {
  url: "logo.webp",
  x: 0,
  y: 0,
  w: 800,
  h: 600,
  sheetW: 1601,
  sheetH: 1802,
};

/** Dauer der Bühne in ms (in 4-ms-Schritten abgetastet). */
function duration(stage: UiStage, limit = 60000): number {
  for (let ms = 0; ms < limit; ms += 4) if (!stage.frame(ms)) return ms;
  return -1;
}

describe("Start-Logos", () => {
  test("Intergenies: Glitch 91 × 31 ms, Anzeige 72 × 25 ms, Abblende 80 × 16 ms; Ton endet", () => {
    let stopped = 0;
    const d = duration(intergeniesStage(logo, undefined, new VbRnd(), () => stopped++));
    expect(d).toBeGreaterThan(91 * 31 + 72 * 25 + 80 * 16 - 50);
    expect(d).toBeLessThan(91 * 31 + 72 * 25 + 80 * 16 + 200);
    expect(stopped).toBe(1);
  });

  test("Toxeen/Clockwork: Einblenden 70 × 25 ms und Tunnel 50 × 16 ms", () => {
    const stage = partnerLogoStage(logo, new VbRnd());
    stage.frame(0);
    const first = stage.frame(25) as unknown as { alpha?: number }[];
    expect(first[0]?.alpha ?? 1).toBeLessThan(0.1);
    const d = duration(partnerLogoStage(logo, new VbRnd()));
    expect(d).toBeGreaterThan(70 * 25 + 50 * 16 - 50);
    expect(d).toBeLessThan(70 * 25 + 50 * 16 + 200);
  });
});

describe("Osterei als Bühne", () => {
  test("erst schwarz, dann Plasma und 44 Leuchtpunkte, später der Text", () => {
    const logic = new LoveLogic(new VbRnd());
    const stage = loveStage(logic, undefined);
    expect(stage.frame(0)).toEqual([]);
    expect(stage.frame(999)).toEqual([]);
    stage.frame(1000);
    const items = stage.frame(1018) as unknown as { kind: string; add?: boolean }[];
    expect(items.filter((i) => i.kind === "fill" && i.add).length).toBe(44);
    for (let ms = 1036; logic.t <= TEXT_TICK; ms += 18) stage.frame(ms);
    const later = stage.frame(1e9) as unknown as { kind: string; text?: string }[];
    expect(later.find((i) => i.kind === "text")?.text).toBe("Ich liebe dich");
  });
});

const host = (on: boolean) => ({ autofire: () => on }) as unknown as GameHost;

describe("Dauerfeuer", () => {
  test("Feuer gilt als gehalten, außer der Beam lädt oder die Einstellung ist aus", () => {
    expect(withAutofire(host(true), NO_INPUT).fire).toBe(true);
    expect(withAutofire(host(true), { ...NO_INPUT, beam: true }).fire).toBe(false);
    expect(withAutofire(host(false), NO_INPUT)).toBe(NO_INPUT);
  });
});

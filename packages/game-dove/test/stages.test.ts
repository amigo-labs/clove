/** Intro und Abspann als Bühne der Shell: Ablauf im 14-ms-Takt, Elemente statt Canvas. */
import { describe, expect, test } from "bun:test";
import type { DoveIntro } from "@clove/formats";
import { introStage, outroStage, type StageEnv } from "../src/flow/stages";

function env(sounds: string[] = []): StageEnv {
  return {
    sprite: (id, [x, y, w, h]) => ({ url: `${id}.webp`, x, y, w, h, sheetW: 640, sheetH: 480 }),
    effect: (name) => sounds.push(name),
    below: () => 0,
  };
}

/** Lässt die Bühne in 14-ms-Schritten laufen; liefert die Bilder bis zum Ende. */
function run(stage: { frame(ms: number): readonly unknown[] | null }, max = 100000) {
  const frames: (readonly unknown[])[] = [];
  for (let ms = 0; ms < max * 14; ms += 14) {
    const f = stage.frame(ms);
    if (!f) return { frames, ended: true };
    frames.push(f);
  }
  return { frames, ended: false };
}

describe("Abspann", () => {
  test("zehn Zeilen à 300 Ticks, fünf Dias, Text unter dem Bild", () => {
    const stage = outroStage(env(), false, "Kauto");
    expect(stage.preload).toHaveLength(5);
    const { frames, ended } = run(stage);
    expect(ended).toBe(true);
    // der erste Aufruf startet nur die Uhr, danach ein Bild je Tick bis 10 · 300
    expect(frames.length).toBe(3000);
    const first = frames[1] as { kind: string; text?: string; sprite?: { url: string } }[];
    expect(first[0]?.sprite?.url).toBe("image/b1.webp");
    expect(first.at(-1)?.text).toBe("The big explosion told you: you are the winner.");
    const last = frames.at(-1) as { sprite?: { url: string } }[];
    expect(last[0]?.sprite?.url).toBe("image/b5.webp");
  });
});

describe("Intro", () => {
  const intro = {
    scenes: [
      { duration: 0, background: "", sheet: "", rects: [], objects: [], explosions: [] },
      {
        duration: 3,
        background: "Background1.spr",
        sheet: "Intro.spr",
        rects: [{ l: 0, t: 0, r: 10, b: 20 }],
        objects: [
          {
            sprite: 1,
            keys: [
              {
                t: 0,
                x: 5,
                y: 6,
                scale: 200,
                frame0: 0,
                frames: 0,
                ticksPerFrame: 1,
                lerp: 0,
                visible: true,
              },
            ],
          },
        ],
        explosions: [{ tick: 1, x: 100, y: 100, size: 1 }],
      },
    ],
  } as unknown as DoveIntro;

  test("leere Szenen entfallen, Objekte nach Keyframes, Explosion streut Funken, Ende nach der Dauer", () => {
    const stage = introStage(env(), intro);
    expect(stage.preload).toEqual(["image/ss.webp", "image/background1.webp", "image/intro.webp"]);
    const { frames, ended } = run(stage);
    expect(ended).toBe(true);
    expect(frames.length).toBe(3);
    const f = frames[1] as { kind: string; w?: number; h?: number; x: number }[];
    expect(f[0]).toMatchObject({ kind: "sprite", x: 0 });
    expect(f[1]).toMatchObject({ kind: "sprite", x: 5, w: 20, h: 40 });
    expect((frames[2] as { kind: string }[]).some((i) => i.kind === "fill")).toBe(true);
  });
});

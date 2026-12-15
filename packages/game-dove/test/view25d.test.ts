import { describe, expect, test } from "bun:test";
import type { SpriteBatch, SpriteLayer } from "@clove/three-kit";
import type { FrameCache } from "../src/render/FrameCache";
import { Renderer } from "../src/render/Renderer";
import { tinyLevel } from "./helpers";

/** Ein Aufruf von `SpriteBatch.add`: Ebene, Tiefe und Helligkeit. */
interface Added {
  readonly layer: SpriteLayer;
  readonly z: number;
  readonly scale: number;
  readonly shade: number;
}

/** Zeichnet nichts, merkt sich nur, welche Ebene wie hinzugefügt wird. */
function recorder(): { batch: SpriteBatch; added: Added[] } {
  const added: Added[] = [];
  const batch = {
    add(layer: SpriteLayer, _dx = 0, _dy = 0, z = 0, scale = 1, _cx = 0, _cy = 0, shade = 1) {
      added.push({ layer, z, scale, shade });
    },
  } as unknown as SpriteBatch;
  return { batch, added };
}

/** Der Renderer zeichnet in diesen Tests keine Bildausschnitte. */
const noFrames = { white: undefined } as unknown as FrameCache;

function draw(flat: boolean) {
  const r = new Renderer(noFrames, tinyLevel([]), {
    calm: () => false,
    modernHud: () => true,
    scriptLine: () => undefined,
  });
  const field = recorder();
  const hud = recorder();
  r.draw({ field: field.batch, hud: hud.batch, flat });
  return { field: field.added, hud: hud.added };
}

describe("DOVE 2,5D: Tiefe durch extrudierte Sprites", () => {
  test("flach: jede Ebene einmal, auf der Spielfeldebene", () => {
    const { field } = draw(true);
    expect(field.every((a) => a.z === 0 && a.scale === 1 && a.shade === 1)).toBe(true);
  });

  test("hintere Ebenen zuerst, in der Tiefe und so vergrößert, dass sie gleich erscheinen", () => {
    const { field } = draw(false);
    const back = field.filter((a) => a.scale !== 1);
    expect(back.length).toBe(4);
    expect(field.slice(0, 4)).toEqual(back);
    for (const a of back) expect(a.z).toBeLessThan(-32);
    expect(back.map((a) => a.z)).toEqual(back.map((a) => a.z).toSorted((p, q) => p - q));
  });

  test("8 Schichten je Sprite-Ebene, hinten zuerst und dunkler, die Vorderseiten zuletzt", () => {
    const { field } = draw(false);
    const sides = field.filter((a) => a.scale === 1 && a.z < 0);
    const depths = [...new Set(sides.map((a) => a.z))];
    expect(depths).toEqual([-32, -28, -24, -20, -16, -12, -8, -4]);
    const shadeAt = (z: number) => sides.find((a) => a.z === z)!.shade;
    expect(shadeAt(-32)).toBeCloseTo(0.4);
    expect(shadeAt(-4)).toBeCloseTo(0.85);
    // die Vorderseiten nach allen Seiten
    const lastSide = field.lastIndexOf(sides.at(-1)!);
    const fronts = field.slice(lastSide + 1);
    expect(fronts.every((a) => a.z === 0 && a.shade === 1)).toBe(true);
  });

  test("Funken und Texte im Feld bekommen keine Seiten", () => {
    const { field } = draw(false);
    const fronts = field.filter((a) => a.z === 0);
    const sided = new Set(field.filter((a) => a.z < 0 && a.scale === 1).map((a) => a.layer));
    const flatOnly = fronts.filter((a) => !sided.has(a.layer));
    // die Funken und die Texte im Feld
    expect(flatOnly.length).toBe(2);
  });
});

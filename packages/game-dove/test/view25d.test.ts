import { describe, expect, test } from "bun:test";
import type { KeyState, PointerState } from "@clove/core";
import { DOVE_DEPTH, PlayfieldView, type SpriteBatch, type SpriteLayer } from "@clove/three-kit";
import { DoveInput } from "../src/input";
import { SHIP_HIT } from "../src/sim/constants";
import { targetOf } from "../src/sim/input";
import type { FrameCache } from "../src/render/FrameCache";
import { Renderer } from "../src/render/Renderer";
import { tinyLevel } from "./helpers";

/** Ein Aufruf von `SpriteBatch.add`: Ebene, Tiefe und Helligkeit. */
interface Added {
  readonly layer: SpriteLayer;
  readonly z: number;
  readonly scale: number;
  readonly shade: number;
  readonly opacity: number;
}

/** Zeichnet nichts, merkt sich nur, welche Ebene wie hinzugefügt wird. */
function recorder(): { batch: SpriteBatch; added: Added[]; lights: number[][] } {
  const added: Added[] = [];
  const lights = Array.from({ length: 9 }, () => [0, 0, 0]);
  const batch = {
    add(
      layer: SpriteLayer,
      _dx = 0,
      _dy = 0,
      z = 0,
      scale = 1,
      _cx = 0,
      _cy = 0,
      shade = 1,
      opacity = 1,
    ) {
      added.push({ layer, z, scale, shade, opacity });
    },
    lights: lights.map((l) => ({
      set(x: number, y: number, z: number) {
        l[0] = x;
        l[1] = y;
        l[2] = z;
      },
    })),
  } as unknown as SpriteBatch;
  return { batch, added, lights };
}

/** Der Renderer zeichnet in diesen Tests keine Bildausschnitte. */
const noFrames = { white: undefined } as unknown as FrameCache;

function draw(flat: boolean, quality: "low" | "high" = "high", world = tinyLevel([])) {
  const r = new Renderer(noFrames, world, {
    calm: () => false,
    modernHud: () => true,
    scriptLine: () => undefined,
  });
  const field = recorder();
  const hud = recorder();
  r.draw({ field: field.batch, hud: hud.batch, flat, quality });
  return { field: field.added, hud: hud.added, lights: field.lights };
}

describe("DOVE 2,5D: Tiefe durch extrudierte Sprites", () => {
  test("flach: jede Ebene einmal, auf der Spielfeldebene", () => {
    const { field } = draw(true);
    expect(field.every((a) => a.z === 0 && a.scale === 1 && a.shade === 1)).toBe(true);
  });

  test("hintere Ebenen zuerst, in der Tiefe und so vergrößert, dass sie gleich erscheinen", () => {
    const { field } = draw(false);
    // vergrößert und farbig: die hinteren Ebenen (die Schatten sind schwarz)
    const back = field.filter((a) => a.scale !== 1 && a.shade > 0);
    expect(back.length).toBe(4);
    expect(field.slice(0, 4)).toEqual(back);
    for (const a of back) expect(a.z).toBeLessThan(-32);
    expect(back.map((a) => a.z)).toEqual(back.map((a) => a.z).toSorted((p, q) => p - q));
  });

  test("8 Schichten je Sprite-Ebene, hinten zuerst und dunkler, die Vorderseiten zuletzt", () => {
    const { field } = draw(false);
    const sides = field.filter((a) => a.scale === 1 && a.z < 0 && a.shade > 0);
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

  test("Seiten haben nur die Begrenzungen: Landschaftsobjekte und Wände", () => {
    const { field } = draw(false);
    const sided = new Set(
      field.filter((a) => a.z < 0 && a.scale === 1 && a.shade > 0).map((a) => a.layer),
    );
    // genau zwei Ebenen (Objekte, Kacheln), jede mit allen 8 Schichten
    expect(sided.size).toBe(2);
    for (const layer of sided) {
      expect(field.filter((a) => a.layer === layer && a.z < 0 && a.shade > 0).length).toBe(8);
    }
  });

  test("Schüsse beider Seiten und Extras sind Kugeln, sonst Relief", () => {
    const { field } = draw(false);
    const fronts = new Set(field.filter((a) => a.z === 0).map((a) => a.layer));
    const spheres = [...fronts].filter((l) => l.shape === "sphere");
    expect(spheres.length).toBe(3);
  });
});

describe("DOVE 2,5D: Licht, Schatten und Grafikqualität", () => {
  test("Hoch: Schatten als schwarze, halbdurchsichtige Silhouetten hinter den Seiten", () => {
    const { field } = draw(false);
    const shadows = field.filter((a) => a.shade === 0);
    expect(shadows.length).toBeGreaterThan(0);
    for (const a of shadows) {
      expect(a.z).toBe(-40);
      expect(a.opacity).toBeCloseTo(0.45);
    }
    // nach den hinteren Ebenen, vor der tiefsten Seite
    const firstShadow = field.indexOf(shadows[0]!);
    const firstSide = field.findIndex((a) => a.z === -32);
    expect(firstShadow).toBeGreaterThan(3);
    expect(firstShadow).toBeLessThan(firstSide);
  });

  test("Niedrig: ohne Schatten und Seiten, wie flach", () => {
    const low = draw(false, "low").field;
    const flat = draw(true).field;
    expect(low.map((a) => [a.z, a.scale, a.shade])).toEqual(
      flat.map((a) => [a.z, a.scale, a.shade]),
    );
  });

  test("Punktlichter: die neuesten Explosionen zuerst, abklingend, der Rest aus", () => {
    const world = tinyLevel([]);
    const slots = [0, 1, 2];
    slots.forEach((i, k) => {
      world.explosions.active[i] = 1;
      world.expFrame[i] = 1 + k * 10;
      world.expX[i] = 100 * k;
      world.expY[i] = 50;
    });
    const { lights } = draw(false, "high", world);
    // Mitte der Explosion (50 × 50), die neueste am stärksten
    expect(lights[0]!.slice(0, 2)).toEqual([25, 75]);
    expect(lights[0]![2]!).toBeGreaterThan(lights[1]![2]!);
    expect(lights[1]![2]!).toBeGreaterThan(lights[2]![2]!);
    expect(lights[3]![2]).toBe(0);
  });
});

describe("DOVE 2,5D: der Zeiger trifft, was unter ihm gezeichnet ist", () => {
  test("das Ziel ist der Spielfeldpunkt unter dem Zeiger, wie in der flachen Ansicht", () => {
    const view = new PlayfieldView(DOVE_DEPTH, 640, 480);
    const noKeys: KeyState = { isDown: () => false };
    // im Feldinneren (am Rand klemmt das Ziel wie bisher)
    for (const [x, y] of [
      [100, 50],
      [320, 205],
      [600, 380],
    ] as const) {
      const pointer: PointerState = {
        active: true,
        kind: "mouse",
        x,
        y,
        buttons: 0,
        touches: 0,
        takeWheel: () => 0,
        deactivate: () => undefined,
      };
      const target = targetOf(new DoveInput(noKeys, () => pointer).read({ x: 0, y: 0 }))!;
      // Ziel = Schiffsecke; die Schiffsmitte (Griff) liegt unter dem Zeiger
      const grip = { x: SHIP_HIT.w >> 1, y: SHIP_HIT.dy + (SHIP_HIT.h >> 1) };
      const drawn = view.toPicture(target.x + grip.x, target.y + grip.y);
      expect(Math.abs(drawn.x - x)).toBeLessThan(0.01);
      expect(Math.abs(drawn.y - y)).toBeLessThan(0.01);
    }
  });
});

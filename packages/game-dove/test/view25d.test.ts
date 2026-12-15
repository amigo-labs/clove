import { describe, expect, test } from "bun:test";
import type { KeyState, PointerState } from "@clove/core";
import {
  DOVE_DEPTH,
  PlayfieldView,
  type SpriteBatch,
  type SpriteLayer,
  depthScale,
} from "@clove/three-kit";
import { DoveInput } from "../src/input";
import { SHIP_HIT } from "../src/sim/constants";
import { targetOf } from "../src/sim/input";
import type { FrameCache } from "../src/render/FrameCache";
import { type LayerName, Renderer } from "../src/render/Renderer";
import { tinyLevel } from "./helpers";

/** Ein Aufruf von `SpriteBatch.add`: Ebene, Tiefe und Helligkeit. */
interface Added {
  readonly layer: SpriteLayer;
  readonly dx: number;
  readonly dy: number;
  readonly z: number;
  readonly scale: number;
  readonly cx: number;
  readonly cy: number;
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
      dx = 0,
      dy = 0,
      z = 0,
      scale = 1,
      cx = 0,
      cy = 0,
      shade = 1,
      opacity = 1,
    ) {
      added.push({ layer, dx, dy, z, scale, cx, cy, shade, opacity });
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

/** Spielfeld-Ebenen ohne Seiten (AC-03 von dove-25d-view); Funken und Texte kommen dazu. */
const FLAT_NAMES = [
  "ship",
  "extras",
  "meteors",
  "enemies",
  "boss",
  "bands",
  "shots",
  "laser",
  "eshots",
  "orbiters",
  "beam",
  "explosions",
] as const satisfies readonly LayerName[];

/** Sortiert Ebenen nach ihrer Stelle in `order`. */
function byIndex(order: readonly SpriteLayer[]) {
  return (p: SpriteLayer, q: SpriteLayer) => order.indexOf(p) - order.indexOf(q);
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
  return { r, field: field.added, hud: hud.added, lights: field.lights };
}

describe("DOVE 2,5D: Tiefe durch extrudierte Sprites", () => {
  test("flach: jede Ebene einmal, auf der Spielfeldebene", () => {
    const { field } = draw(true);
    expect(field.every((a) => a.z === 0 && a.scale === 1 && a.shade === 1)).toBe(true);
  });

  test("hintere Ebenen zuerst, in der Tiefe und so vergrößert, dass sie gleich erscheinen", () => {
    const { r, field } = draw(false);
    // vergrößert und farbig: die hinteren Ebenen (die Schatten sind schwarz)
    const back = field.filter((a) => a.scale !== 1 && a.shade > 0);
    expect(back.length).toBe(4);
    expect(field.slice(0, 4)).toEqual(back);
    for (const a of back) {
      expect(a.z).toBeLessThan(-32);
      // um die Spielfeldmitte genau so vergrößert, dass jeder Punkt am Platz der flachen Ansicht erscheint
      expect(a.scale).toBe(depthScale(DOVE_DEPTH, a.z));
      expect([a.cx, a.cy]).toEqual([DOVE_DEPTH.width / 2, DOVE_DEPTH.height / 2]);
      const view = new PlayfieldView(DOVE_DEPTH, 640, 480);
      for (const [x, y] of [
        [0, 0],
        [640, 410],
        [100, 300],
      ] as const) {
        const scaled = { x: a.cx + (x - a.cx) * a.scale, y: a.cy + (y - a.cy) * a.scale };
        const drawn = view.toPicture(scaled.x, scaled.y, a.z);
        expect(Math.abs(drawn.x - x)).toBeLessThan(0.01);
        expect(Math.abs(drawn.y - y)).toBeLessThan(0.01);
      }
    }
    expect(back.map((a) => a.z)).toEqual(back.map((a) => a.z).toSorted((p, q) => p - q));
    expect(new Set(back.map((a) => a.layer))).toEqual(
      new Set(
        ["background", "starsBack", "starsFront", "deco"].map((n) => r.layerFor(n as LayerName)),
      ),
    );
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
    const { r, field } = draw(false);
    const sides = field.filter((a) => a.z < 0 && a.scale === 1 && a.shade > 0);
    expect(new Set(sides.map((a) => a.layer))).toEqual(
      new Set([r.layerFor("objects"), r.layerFor("tiles")]),
    );
    // jede der beiden Ebenen mit allen 8 Schichten, 4 bis 32 Pixel tief
    for (const name of ["objects", "tiles"] as const) {
      const depths = sides.filter((a) => a.layer === r.layerFor(name)).map((a) => a.z);
      expect(depths).toEqual([-32, -28, -24, -20, -16, -12, -8, -4]);
    }
  });

  test("alle übrigen Spielfeld-Sprites, Funken und Texte liegen flach auf der Spielfeldebene", () => {
    const { r, field } = draw(false);
    const flatLayers = [...FLAT_NAMES.map((n) => r.layerFor(n)), r.sparkLayer, r.layerFor("texts")];
    for (const layer of flatLayers) {
      // nur die Vorderseite (dazu höchstens der schwarze Schatten von dove-25d-lighting)
      const colored = field.filter((a) => a.layer === layer && a.shade > 0);
      expect(colored.length).toBe(1);
      expect(colored[0]).toMatchObject({ z: 0, scale: 1, shade: 1 });
    }
  });

  test("Schüsse beider Seiten und Extras sind Kugeln, Gegner und Bosse Körper, sonst Relief", () => {
    const { r } = draw(false);
    const shapeOf = (n: LayerName) => r.layerFor(n).shape;
    for (const n of ["shots", "eshots", "extras"] as const) expect(shapeOf(n)).toBe("sphere");
    for (const n of ["enemies", "boss"] as const) expect(shapeOf(n)).toBe("body");
    // Licht gilt den Spielfeld-Sprites: hintere Ebenen und Feldtexte unbeleuchtet
    for (const n of ["background", "starsBack", "starsFront", "deco", "texts"] as const) {
      expect(shapeOf(n)).toBe("unlit");
    }
    const relief = ["ship", "objects", "tiles", "meteors", "bands", "laser"] as const;
    for (const n of [...relief, "orbiters", "beam", "explosions"] as const) {
      expect(shapeOf(n)).toBe("relief");
    }
  });
});

describe("DOVE 2,5D: Licht, Schatten und Grafikqualität", () => {
  test("Hoch: jedes feste Spielfeld-Sprite wirft genau einen Schatten, 6/8 versetzt, hinter den Seiten", () => {
    const { r, field } = draw(false);
    const shadows = field.filter((a) => a.shade === 0);
    const solid = [...FLAT_NAMES, "objects", "tiles"].map((n) => r.layerFor(n as LayerName));
    // genau die festen Ebenen, jede einmal; Funken, Texte und hintere Ebenen ohne Schatten
    expect(shadows.map((a) => a.layer).toSorted(byIndex(solid))).toEqual(solid);
    for (const a of shadows) {
      expect(a).toMatchObject({ dx: 6, dy: 8, z: -40 });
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

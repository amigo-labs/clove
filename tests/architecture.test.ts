/**
 * Architektur-Gate für die deterministische Simulation.
 *
 * oxlint (`.oxlintrc.json`, Override auf `packages/<pkg>/src/sim/`) sperrt Pixi- und
 * three.js-Importe sowie `window`, `document` und `performance`. `Math.random` und `Date.now` sind
 * Eigenschaftszugriffe, die sich dort nicht zuverlässig sperren lassen — daher
 * zusätzlich dieses Grep über denselben Pfad.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

const FORBIDDEN: readonly [RegExp, string][] = [
  [/\bfrom\s+["'](?:pixi\.js|@pixi\/|@clove\/pixi-kit)/, "Pixi-Import"],
  [/\bfrom\s+["'](?:three(?:\/[^"']*)?|@clove\/three-kit)["']/, "three.js-Import"],
  [/\bwindow\./, "window"],
  [/\bdocument\./, "document"],
  [/\bperformance\./, "performance"],
  [/\bMath\.random\b/, "Math.random"],
  [/\bDate\.now\b/, "Date.now"],
];

function simViolations(source: string): string[] {
  return FORBIDDEN.filter(([re]) => re.test(source)).map(([, what]) => what);
}

describe("Simulation bleibt deterministisch", () => {
  test("das Gate erkennt jede verbotene Form", () => {
    expect(
      simViolations(
        'import { Sprite } from "pixi.js";\nimport { Mesh } from "three";\nwindow.x; document.y; performance.now(); Math.random(); Date.now();',
      ),
    ).toEqual([
      "Pixi-Import",
      "three.js-Import",
      "window",
      "document",
      "performance",
      "Math.random",
      "Date.now",
    ]);
    expect(simViolations('import { SpriteBatch } from "@clove/three-kit";')).toEqual([
      "three.js-Import",
    ]);
    expect(simViolations("const rng = xorshift32(seed);")).toEqual([]);
  });

  test("kein sim/**-Modul verwendet verbotene APIs", async () => {
    const found: string[] = [];
    for await (const file of new Glob("packages/*/src/sim/**/*.ts").scan(ROOT)) {
      const hits = simViolations(await Bun.file(join(ROOT, file)).text());
      if (hits.length > 0) found.push(`${file}: ${hits.join(", ")}`);
    }
    expect(found).toEqual([]);
  });
});

/**
 * Debug-Werkzeuge (Verifikations-Pins, `docs/verification/pins/README.md`) lesen die Welt
 * nur von außen: kein `sim/**`-Modul kennt sie, und die Spiele laden ihren Zustandsleser
 * (`src/debug/probe.ts`) erst bei Bedarf nach — er steht in keinem statischen Import.
 */
describe("Debug-Werkzeuge bleiben außerhalb des Ticks", () => {
  test("kein sim/**-Modul importiert aus debug/", async () => {
    const found: string[] = [];
    for await (const file of new Glob("packages/*/src/sim/**/*.ts").scan(ROOT)) {
      if (/\bfrom\s+["'][^"']*\/debug\//.test(await Bun.file(join(ROOT, file)).text())) {
        found.push(file);
      }
    }
    expect(found).toEqual([]);
  });

  test("der Zustandsleser wird nur dynamisch geladen", async () => {
    const statically: string[] = [];
    let dynamically = 0;
    for await (const file of new Glob("packages/*/src/**/*.ts").scan(ROOT)) {
      const source = await Bun.file(join(ROOT, file)).text();
      if (/\bfrom\s+["'][^"']*debug\/probe["']/.test(source)) statically.push(file);
      if (/\bimport\(["'][^"']*debug\/probe["']\)/.test(source)) dynamically++;
    }
    expect(statically).toEqual([]);
    expect(dynamically).toBe(2);
  });
});

/**
 * `@clove/formats` und `@clove/core` laufen im Browser (Debug-Modus lädt
 * Originaldateien per Drag & Drop, die Engine liest Manifest und Level-Assets).
 * Dateisystem, Bun-APIs und native Encoder gehören nach `@clove/assetkit`.
 */
const NODE_ONLY = /\bfrom\s+["'](?:node:[^"']+|bun|sharp|fs|path|os|crypto)["']|\bBun\./;

describe("isomorphe Pakete bleiben I/O-frei", () => {
  test("das Gate erkennt Node-, Bun- und sharp-Importe", () => {
    for (const src of [
      'import { readFileSync } from "node:fs";',
      'import { Glob } from "bun";',
      'import sharp from "sharp";',
      'import { join } from "path";',
      "await Bun.file(p).bytes();",
    ]) {
      expect(NODE_ONLY.test(src)).toBe(true);
    }
    expect(NODE_ONLY.test('import { decodeBmp } from "./bmp/BmpDecoder";')).toBe(false);
  });

  test("packages/{formats,core}/src importieren nichts Node-Spezifisches", async () => {
    const found: string[] = [];
    for await (const file of new Glob("packages/{formats,core}/src/**/*.ts").scan(ROOT)) {
      if (NODE_ONLY.test(await Bun.file(join(ROOT, file)).text())) found.push(file);
    }
    expect(found).toEqual([]);
  });
});

/**
 * Beide Spiele zeichnen mit three.js (`docs/specs/dove-threejs-renderer.md`,
 * `docs/specs/dovez-threejs-renderer.md`): kein Modul eines Spiels kennt Pixi, und kein
 * Paket eines Spiels hängt davon ab. `remove-pixi` entfernt danach die Pakete selbst.
 */
describe.each(["game-dove", "game-dovez"])("%s ohne Pixi", (pkgName) => {
  test("kein Modul des Spiels importiert Pixi", async () => {
    const found: string[] = [];
    for await (const file of new Glob(`packages/${pkgName}/src/**/*.ts`).scan(ROOT)) {
      const source = await Bun.file(join(ROOT, file)).text();
      if (/\bfrom\s+["'](?:pixi\.js|@pixi\/|@clove\/pixi-kit)/.test(source)) found.push(file);
    }
    expect(found).toEqual([]);
  });

  test("das Paket des Spiels nennt weder pixi.js noch @clove/pixi-kit", async () => {
    const pkg = (await Bun.file(join(ROOT, `packages/${pkgName}/package.json`)).json()) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(
      names.filter((n) => n === "pixi.js" || n.startsWith("@pixi/") || n === "@clove/pixi-kit"),
    ).toEqual([]);
    expect(names).toContain("@clove/three-kit");
  });
});

/**
 * PixiJS hat das Repository verlassen (`docs/specs/remove-pixi.md`): kein Paket nennt es,
 * das Lockfile enthält es nicht, `packages/pixi-kit` gibt es nicht mehr.
 */
describe("ohne PixiJS im Repository", () => {
  const PIXI_NAME = /^(?:pixi\.js|@pixi\/.*|@clove\/pixi-kit)$/;

  test("kein package.json nennt PixiJS", async () => {
    const found: string[] = [];
    for await (const file of new Glob("{package.json,packages/*/package.json}").scan(ROOT)) {
      const pkg = (await Bun.file(join(ROOT, file)).json()) as Record<string, unknown>;
      for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
        const deps = (pkg[field] ?? {}) as Record<string, string>;
        for (const name of Object.keys(deps))
          if (PIXI_NAME.test(name)) found.push(`${file}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });

  test("das Lockfile enthält kein PixiJS, packages/pixi-kit gibt es nicht", async () => {
    const lock = await Bun.file(join(ROOT, "bun.lock")).text();
    expect(lock.match(/"(?:pixi\.js|@pixi\/[^"]+|@clove\/pixi-kit)"/g) ?? []).toEqual([]);
    expect(await Bun.file(join(ROOT, "packages/pixi-kit/package.json")).exists()).toBe(false);
  });

  test("kein Modul unter packages, scripts oder tests importiert PixiJS", async () => {
    const found: string[] = [];
    const pattern = "{packages/*/src,packages/*/test,packages/*/scripts,scripts}/**/*.ts";
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const source = await Bun.file(join(ROOT, file)).text();
      if (/\bfrom\s+["'](?:pixi\.js|@pixi\/|@clove\/pixi-kit)/.test(source)) found.push(file);
    }
    expect(found).toEqual([]);
  });
});

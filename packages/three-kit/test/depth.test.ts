import { describe, expect, test } from "bun:test";
import { PerspectiveCamera } from "three";
import {
  DOVE_DEPTH as o,
  FollowCamera,
  fitDistance,
  followAngles,
  placeCamera,
  project,
  toWorld,
  unproject,
} from "../src/depth";

const distance = fitDistance(o);
const extremes = [-o.follow, 0, o.follow];

function camera(yaw: number, pitch: number): PerspectiveCamera {
  const c = new PerspectiveCamera();
  placeCamera(c, o, yaw, pitch, distance);
  return c;
}

describe("2,5D-Ansicht: Kamera und Projektion", () => {
  test("das Spielfeld bleibt in jeder Lage ganz im Bild und füllt mindestens 90 % der Breite", () => {
    for (const yaw of extremes) {
      for (const pitch of extremes) {
        const c = camera(yaw, pitch);
        const ps = [
          [0, 0],
          [o.width, 0],
          [0, o.height],
          [o.width, o.height],
        ].map(([x, y]) => project(c, o, toWorld(o, x!, y!)));
        for (const p of ps) {
          expect(p.x).toBeGreaterThanOrEqual(-1e-6);
          expect(p.x).toBeLessThanOrEqual(o.width + 1e-6);
          expect(p.y).toBeGreaterThanOrEqual(-1e-6);
          expect(p.y).toBeLessThanOrEqual(o.height + 1e-6);
        }
        const xs = ps.map((p) => p.x);
        expect((Math.max(...xs) - Math.min(...xs)) / o.width).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  test("Parallax: die Hintergrundebenen wandern um mindestens 2 Pixel anders als das Spielfeld", () => {
    const corner = followAngles(o, o.width, 0);
    for (const z of [-100, -300]) {
      const at = (yaw: number, pitch: number, depth: number) =>
        project(camera(yaw, pitch), o, toWorld(o, 320, 205, depth));
      const field = at(corner.yaw, corner.pitch, 0).sub(at(0, 0, 0));
      const back = at(corner.yaw, corner.pitch, z).sub(at(0, 0, z));
      expect(back.distanceTo(field)).toBeGreaterThanOrEqual(2);
    }
  });

  test("Folgewinkel: Mitte 0°, Ränder ±3°, nie mehr", () => {
    expect(followAngles(o, 320, 205)).toEqual({ yaw: 0, pitch: 0 });
    expect(followAngles(o, 640, 410)).toEqual({ yaw: 3, pitch: 3 });
    expect(followAngles(o, -50, -50)).toEqual({ yaw: -3, pitch: -3 });
  });

  test("die Kamera legt in 0,5 s mindestens 90 % des Wegs zurück, ohne Schiff zur Ruhelage", () => {
    const f = new FollowCamera(o, 14);
    const ticks = Math.floor(500 / 14) + 1;
    for (let i = 0; i < ticks; i++) f.step({ x: 640, y: 0 });
    expect(f.yaw).toBeGreaterThanOrEqual(0.9 * 3);
    expect(f.yaw).toBeLessThanOrEqual(3);
    expect(f.pitch).toBeLessThanOrEqual(-0.9 * 3);
    for (let i = 0; i < ticks; i++) f.step(undefined);
    expect(Math.abs(f.yaw)).toBeLessThanOrEqual(0.1 * 3 + 1e-9);
  });

  test("Zeiger: ein Bildpunkt trifft die Spielfeldposition, die dort gezeichnet ist (unter 1 Pixel)", () => {
    for (const yaw of extremes) {
      for (const pitch of extremes) {
        const c = camera(yaw, pitch);
        for (const [x, y] of [
          [0, 0],
          [100, 300],
          [639, 409],
          [320, 205],
        ]) {
          const p = project(c, o, toWorld(o, x!, y!));
          const back = unproject(c, o, p.x, p.y)!;
          expect(Math.abs(back.x - x!)).toBeLessThan(1);
          expect(Math.abs(back.y - y!)).toBeLessThan(1);
        }
      }
    }
  });
});

/**
 * Zustand des laufenden Levels für Debug-Werkzeuge (Verifikations-Pins der Shell). Wird
 * erst bei `GameInstance.probe()` nachgeladen und liest die Welt nur: nichts hiervon
 * läuft im Tick, kein Replay-Hash kann sich dadurch ändern.
 */
import type { LevelProbe, ProbeEntity } from "@clove/core";
import { EXTRA_SIZE, METEOR_SIZE, SHIP_H, SHIP_W } from "../sim/constants";
import { roundHalfEven } from "../sim/math";
import type { World } from "../sim/world";

/** Spieler, Gegner, Bossteile, Meteore, Extras, Schüsse und Tiles mit ihren Rechtecken. */
export function probeWorld(w: World, seed: number): LevelProbe {
  const out: ProbeEntity[] = [];
  const level = w.level;
  out.push({ kind: "player", index: 0, x: w.px, y: w.py, w: SHIP_W, h: SHIP_H });
  for (let i = 0; i < w.enemies.capacity; i++) {
    if (!w.enemies.active[i]) continue;
    const type = level.enemies[w.enType[i] as number];
    out.push({
      kind: "enemy",
      index: i,
      ...(type ? { name: type.name } : {}),
      x: roundHalfEven(w.enX[i] as number),
      y: roundHalfEven(w.enY[i] as number),
      w: type?.w ?? 0,
      h: type?.h ?? 0,
      hp: w.enHP[i] as number,
    });
  }
  for (let p = 0; p < w.bossType.length; p++) {
    const t = w.bossType[p] as number;
    if (t < 0 || !w.bossVisible[p]) continue;
    const type = level.enemies[t];
    out.push({
      kind: "boss",
      index: p,
      ...(type ? { name: type.name } : {}),
      x: w.bossX[p] as number,
      y: w.bossY[p] as number,
      w: type?.w ?? 0,
      h: type?.h ?? 0,
      hp: w.bossHP[p] as number,
    });
  }
  for (let i = 0; i < w.meteors.capacity; i++) {
    if (!w.meteors.active[i]) continue;
    out.push({
      kind: "meteor",
      index: i,
      x: w.metX[i] as number,
      y: w.metY[i] as number,
      w: METEOR_SIZE,
      h: METEOR_SIZE,
      hp: w.metHP[i] as number,
    });
  }
  for (let i = 0; i < w.extras.capacity; i++) {
    if (!w.extras.active[i]) continue;
    out.push({
      kind: "extra",
      index: i,
      name: `art ${w.extraArt[i]}`,
      x: w.extraX[i] as number,
      y: w.extraY[i] as number,
      w: EXTRA_SIZE,
      h: EXTRA_SIZE,
    });
  }
  for (let i = 0; i < w.eshots.capacity; i++) {
    if (!w.eshots.active[i]) continue;
    out.push({
      kind: "enemyShot",
      index: i,
      name: `kind ${w.eshotKind[i]}`,
      x: w.eshotX[i] as number,
      y: w.eshotY[i] as number,
      w: w.eshotW[i] as number,
      h: w.eshotH[i] as number,
    });
  }
  for (let i = 0; i < w.shots.capacity; i++) {
    if (!w.shots.active[i]) continue;
    out.push({
      kind: "shot",
      index: i,
      name: `type ${w.shotType[i]}`,
      x: w.shotX[i] as number,
      y: w.shotY[i] as number,
      w: 0,
      h: 0,
    });
  }
  for (let i = 0; i < w.tiles.capacity; i++) {
    if (!w.tiles.active[i]) continue;
    const type = level.tiles[w.tileType[i] as number];
    out.push({
      kind: "tile",
      index: i,
      name: `type ${w.tileType[i]}`,
      x: w.tileX[i] as number,
      y: w.tileY[i] as number,
      w: type?.w ?? 0,
      h: type?.h ?? 0,
    });
  }
  return { level: String(level.number), tick: w.tick, seed, hash: w.hash(), entities: out };
}

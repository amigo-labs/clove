/**
 * Zustand des laufenden Levels für Debug-Werkzeuge (Verifikations-Pins der Shell). Wird
 * erst bei `GameInstance.probe()` nachgeladen und liest die Welt nur: nichts hiervon
 * läuft im Tick, kein Level-Hash kann sich dadurch ändern.
 */
import type { LevelProbe, ProbeEntity } from "@clove/core";
import type { World } from "../sim/world";

/** Spieler, Gegner und Gegnerschüsse; Gegner mit ihrem Umriss, soweit die Welt ihn führt. */
export function probeWorld(w: World, slug: string): LevelProbe {
  const out: ProbeEntity[] = [];
  w.players.forEach((p, index) => {
    if (!p.alive) return;
    out.push({ kind: "player", index, x: p.x, y: p.y, w: 0, h: 0, hp: p.energy });
  });
  w.enemies.items.forEach((e, index) => {
    if (!e?.alive) return;
    const [l, t, width, height] = e.bbox;
    const boxed = width > 0 && height > 0;
    out.push({
      kind: "enemy",
      index,
      name: `type ${e.type}, route ${e.route}`,
      x: boxed ? l : e.actor.x,
      y: boxed ? t : e.actor.y,
      w: boxed ? width : 0,
      h: boxed ? height : 0,
      hp: e.actor.hp,
    });
  });
  w.fire.shots.forEach((s, index) => {
    if (!s.active) return;
    out.push({
      kind: "enemyShot",
      index,
      name: `type ${s.shotType}`,
      x: s.actor.x,
      y: s.actor.y,
      w: 0,
      h: 0,
    });
  });
  return { level: slug, tick: w.tick, seed: null, entities: out };
}

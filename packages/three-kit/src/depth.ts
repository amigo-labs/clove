import { MathUtils, PerspectiveCamera, Plane, Ray, Vector2, Vector3 } from "three";

/**
 * Perspektive eines 2D-Spielfelds (2,5D): Das Spielfeld liegt als Ebene z = 0 im Raum,
 * die Kamera schaut aus der Ruhelage leicht von unten darauf (der obere Rand weicht
 * zurück) und dreht sich um die Feldmitte ein paar Grad zum Schiff hin. Alle Lagen
 * und Größen in Spielfeldpixeln; die Weltkoordinaten haben y nach oben, Ursprung in
 * der Feldmitte (`toWorld`).
 */
export interface DepthViewOptions {
  /** Spielfeld in Pixeln (DOVE 640 × 410). */
  readonly width: number;
  readonly height: number;
  /** Senkrechter Bildwinkel in Grad. */
  readonly fov: number;
  /** Neigung der Ruhelage in Grad (Kamera unterhalb der Normalen). */
  readonly restTilt: number;
  /** Größter Folgewinkel je Achse in Grad. */
  readonly follow: number;
}

export const DOVE_DEPTH: DepthViewOptions = {
  width: 640,
  height: 410,
  fov: 30,
  restTilt: 6,
  follow: 3,
};

/** Auf -1…1 begrenzt. */
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Folgewinkel (Grad) je Achse für eine Schiffsposition (Mitte in Spielfeldpixeln). */
export function followAngles(
  o: DepthViewOptions,
  x: number,
  y: number,
): { readonly yaw: number; readonly pitch: number } {
  return {
    // rechts vom Feld: die Kamera dreht nach rechts (sieht das Schiff mehr von vorn)
    yaw: o.follow * clamp((x - o.width / 2) / (o.width / 2)),
    // unten im Feld: die Kamera senkt sich
    pitch: o.follow * clamp((y - o.height / 2) / (o.height / 2)),
  };
}

/** Spielfeldpunkt → Weltpunkt (y nach oben, Ursprung Feldmitte, Tiefe `z`, hinten negativ). */
export function toWorld(o: DepthViewOptions, x: number, y: number, z = 0): Vector3 {
  return new Vector3(x - o.width / 2, o.height / 2 - y, z);
}

/** Kamera in Lage `yaw`/`pitch` (Grad über der Ruhelage) im Abstand `distance` zur Feldmitte. */
export function placeCamera(
  camera: PerspectiveCamera,
  o: DepthViewOptions,
  yaw: number,
  pitch: number,
  distance: number,
): void {
  const tilt = MathUtils.degToRad(o.restTilt + pitch);
  const turn = MathUtils.degToRad(yaw);
  camera.fov = o.fov;
  camera.aspect = o.width / o.height;
  camera.near = distance / 20;
  camera.far = distance * 20;
  camera.position.set(
    distance * Math.cos(tilt) * Math.sin(turn),
    -distance * Math.sin(tilt),
    distance * Math.cos(tilt) * Math.cos(turn),
  );
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** Weltpunkt → Spielfeldpixel des Bildes (das Spielfeldrechteck des Bildes, oben links 0,0). */
export function project(camera: PerspectiveCamera, o: DepthViewOptions, p: Vector3): Vector2 {
  const v = p.clone().project(camera);
  return new Vector2(((v.x + 1) / 2) * o.width, ((1 - v.y) / 2) * o.height);
}

/**
 * Bildpunkt (Spielfeldrechteck des Bildes) → Spielfeldposition auf der Ebene z = 0,
 * entlang des Sehstrahls; `undefined`, wenn der Strahl die Ebene verfehlt.
 */
export function unproject(
  camera: PerspectiveCamera,
  o: DepthViewOptions,
  px: number,
  py: number,
): Vector2 | undefined {
  const ndc = new Vector3((px / o.width) * 2 - 1, 1 - (py / o.height) * 2, 0.5);
  const target = ndc.unproject(camera);
  const ray = new Ray(camera.position.clone(), target.sub(camera.position).normalize());
  const hit = ray.intersectPlane(new Plane(new Vector3(0, 0, 1), 0), new Vector3());
  return hit ? new Vector2(hit.x + o.width / 2, o.height / 2 - hit.y) : undefined;
}

/** Die vier Ecken des Spielfelds in Weltkoordinaten. */
function corners(o: DepthViewOptions): Vector3[] {
  return [
    toWorld(o, 0, 0),
    toWorld(o, o.width, 0),
    toWorld(o, 0, o.height),
    toWorld(o, o.width, o.height),
  ];
}

/**
 * Kleinster Abstand, bei dem das ganze Spielfeld in jeder erlaubten Lage (Ruhelage ±
 * Folgewinkel) ins Bild passt — so bleibt es nie teilweise außer Sicht.
 */
export function fitDistance(o: DepthViewOptions): number {
  const camera = new PerspectiveCamera();
  const fits = (d: number) => {
    for (const yaw of [-o.follow, 0, o.follow]) {
      for (const pitch of [-o.follow, 0, o.follow]) {
        placeCamera(camera, o, yaw, pitch, d);
        for (const c of corners(o)) {
          const p = project(camera, o, c);
          if (p.x < 0 || p.x > o.width || p.y < 0 || p.y > o.height) return false;
        }
      }
    }
    return true;
  };
  // untere Schranke: die ungeneigte Kamera zeigt das Feld genau bildfüllend
  let lo = o.height / 2 / Math.tan(MathUtils.degToRad(o.fov / 2));
  let hi = lo * 2;
  while (!fits(hi)) hi *= 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Die Kamera folgt dem Schiff mit Verzögerung: je Tick ein fester Anteil des
 * restlichen Wegs, so dass sie nach `settleMs` 90 % zurückgelegt hat. Ohne Ziel (kein
 * Schiff) oder bewegungsarm kehrt sie in die Ruhelage zurück.
 */
export class FollowCamera {
  yaw = 0;
  pitch = 0;
  private readonly rate: number;

  constructor(
    private readonly o: DepthViewOptions,
    tickMs: number,
    settleMs = 500,
  ) {
    // (1 - rate)^(settleMs / tickMs) = 0,1
    this.rate = 1 - Math.pow(0.1, tickMs / settleMs);
  }

  /** Ein Tick: dem Schiff (Mitte in Spielfeldpixeln) folgen, ohne Schiff zur Ruhelage. */
  step(ship: { readonly x: number; readonly y: number } | undefined): void {
    const target = ship ? followAngles(this.o, ship.x, ship.y) : { yaw: 0, pitch: 0 };
    this.yaw += (target.yaw - this.yaw) * this.rate;
    this.pitch += (target.pitch - this.pitch) * this.rate;
  }
}

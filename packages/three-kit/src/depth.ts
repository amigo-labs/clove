import { MathUtils, PerspectiveCamera, Vector3 } from "three";

/**
 * Tiefe für ein 2D-Spielfeld (2,5D) bei unveränderter Perspektive: Das Spielfeld liegt
 * als Ebene z = 0 im Raum, eine gerade, feste Kamera zeigt sie genau so, wie die flache
 * Ansicht sie zeigt — jeder Punkt der Ebene landet auf demselben Bildpunkt. Was davor
 * oder dahinter liegt (extrudierte Seiten, hintere Ebenen), erscheint perspektivisch:
 * abseits der Bildmitte werden Seitenflächen sichtbar. Weltkoordinaten haben y nach
 * oben und den Ursprung in der Feldmitte (`toWorld`); Lagen in Spielfeldpixeln.
 */
export interface DepthViewOptions {
  /** Spielfeld in Pixeln (DOVE 640 × 410). */
  readonly width: number;
  readonly height: number;
  /** Senkrechter Bildwinkel in Grad: je größer, desto stärker die Seitenflächen. */
  readonly fov: number;
}

/** DOVEs Spielfeld: 640 × 410 Pixel, senkrechter Bildwinkel 30°. */
export const DOVE_DEPTH: DepthViewOptions = { width: 640, height: 410, fov: 30 };

/** Abstand der Kamera zur Spielfeldebene, bei dem diese genau das Spielfeld füllt. */
export function cameraDistance(o: DepthViewOptions): number {
  return o.height / 2 / Math.tan(MathUtils.degToRad(o.fov / 2));
}

/**
 * Vergrößerung einer Ebene in der Tiefe `z` (hinten negativ), damit sie um die
 * Feldmitte genau so groß erscheint wie auf der Spielfeldebene.
 */
export function depthScale(o: DepthViewOptions, z: number): number {
  const d = cameraDistance(o);
  return (d - z) / d;
}

/** Spielfeldpunkt → Weltpunkt (y nach oben, Ursprung Feldmitte, Tiefe `z`, hinten negativ). */
export function toWorld(o: DepthViewOptions, x: number, y: number, z = 0): Vector3 {
  return new Vector3(x - o.width / 2, o.height / 2 - y, z);
}

/**
 * Die Kamera eines Bildes von `pictureWidth` × `pictureHeight` Pixeln, dessen obere
 * `o.height` Zeilen das Spielfeld zeigen (der Rest gehört dem HUD).
 */
export class PlayfieldView {
  readonly camera = new PerspectiveCamera();
  readonly distance: number;

  constructor(
    readonly o: DepthViewOptions,
    private readonly pictureWidth: number,
    private readonly pictureHeight: number,
  ) {
    this.distance = cameraDistance(o);
    const c = this.camera;
    c.fov = o.fov;
    c.aspect = o.width / o.height;
    c.near = this.distance / 20;
    c.far = this.distance * 20;
    c.position.set(0, 0, this.distance);
    c.lookAt(0, 0, 0);
    // das Spielfeld füllt die oberen Zeilen des größeren Bildes
    c.setViewOffset(o.width, o.height, 0, 0, pictureWidth, pictureHeight);
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
  }

  /** Punkt der Welt (Spielfeldpixel, Tiefe `z`) → Bildpunkt. */
  toPicture(x: number, y: number, z = 0): { readonly x: number; readonly y: number } {
    const v = toWorld(this.o, x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.pictureWidth, y: ((1 - v.y) / 2) * this.pictureHeight };
  }
}

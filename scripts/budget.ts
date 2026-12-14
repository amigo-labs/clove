/**
 * Größenbudget der gebauten Site (`bun run build` vorher): Der Code (JS, gzip) bleibt
 * unter 500 KB, `index.html` unter 20 KB, jedes einzelne Bundle unter 120 KB. Die Spiel-
 * assets (~150 MB) zählen nicht: sie laden je Level bzw. beim Offline-Installieren.
 * Gesamtgrenze vorübergehend 500 statt 450 KB, solange Pixi (DoveZ) und three.js (DOVE)
 * nebeneinander ausgeliefert werden (Design-Spec „Renderer three.js“); `remove-pixi`
 * senkt sie wieder.
 */
const TOTAL_KB = 500;
import { gzipSync } from "node:zlib";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const DIST = join(import.meta.dir, "../packages/shell/dist");
const KB = 1024;
const failures: string[] = [];

const assets = readdirSync(join(DIST, "assets")).filter((f) => f.endsWith(".js"));
let total = 0;
for (const f of assets) {
  const gz = gzipSync(readFileSync(join(DIST, "assets", f))).length;
  total += gz;
  if (gz > 120 * KB) failures.push(`${f}: ${(gz / KB).toFixed(1)} KB gzip (Grenze 120 KB)`);
}
const html = statSync(join(DIST, "index.html")).size;
console.log(`JS gesamt: ${(total / KB).toFixed(1)} KB gzip in ${assets.length} Dateien`);
console.log(`index.html: ${(html / KB).toFixed(1)} KB`);
if (total > TOTAL_KB * KB)
  failures.push(`JS gesamt ${(total / KB).toFixed(1)} KB gzip (Grenze ${TOTAL_KB} KB)`);
if (html > 20 * KB) failures.push(`index.html ${(html / KB).toFixed(1)} KB (Grenze 20 KB)`);

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("Größenbudget eingehalten.");

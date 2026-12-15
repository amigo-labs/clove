import { describe, expect, test } from "bun:test";
import { enemyNormals } from "../src/index";

describe("DOVE 2,5D: aufgeblasene Gegner", () => {
  test("die Gegner-Atlanten aller Level werden aufgeblasen, alles andere bleibt Relief", () => {
    for (let n = 1; n <= 12; n++) expect(enemyNormals(`image/feinde${n}`)).toBe("inflated");
    for (const id of ["image/ss", "image/landschaft1", "image/explosion", "image/metroid"])
      expect(enemyNormals(id)).toBe("relief");
  });
});

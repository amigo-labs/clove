import { describe, expect, test } from "bun:test";
import type { GraphicsQuality } from "@clove/core";
import { frameQuality } from "../src/render/quality";

describe("DOVE: Grafikqualität je Bild", () => {
  test("jede Abfrage liest die Einstellung neu (Wechsel im laufenden Level)", () => {
    let setting: GraphicsQuality = "high";
    const host = { graphics: () => setting };
    expect(frameQuality(host, false)).toBe("high");
    setting = "low";
    expect(frameQuality(host, false)).toBe("low");
    setting = "high";
    expect(frameQuality(host, false)).toBe("high");
  });

  test("ohne Angabe der Shell hoch, flach immer niedrig", () => {
    expect(frameQuality({}, false)).toBe("high");
    expect(frameQuality({ graphics: () => "high" }, true)).toBe("low");
  });
});

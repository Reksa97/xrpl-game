import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

describe("contrastRatio", () => {
  it("reads hex and rgb colors", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 0);
    expect(contrastRatio("rgb(0, 0, 0)", "rgb(255, 255, 255)")).toBeCloseTo(21, 0);
    expect(contrastRatio("#000000", "#000000")).toBe(1);
  });

  it("rejects a color it cannot parse", () => {
    expect(() => contrastRatio("blue", "#000000")).toThrow(/unsupported color/);
  });
});

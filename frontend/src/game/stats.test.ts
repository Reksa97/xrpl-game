import { describe, expect, it } from "vitest";
import { petStatsFromDna, statFromDnaSegment } from "./stats";

describe("DNA stats", () => {
  it("maps hex segments onto 1-100", () => {
    expect(statFromDnaSegment("")).toBe(1);
    expect(statFromDnaSegment("00000000")).toBe(1);
    expect(statFromDnaSegment("ffffffff")).toBe(100);
    expect(statFromDnaSegment("FFFFFFFF")).toBe(100);
    expect(statFromDnaSegment("ff000000")).toBe(25);
    expect(statFromDnaSegment("g0000000")).toBe(1);
    expect(statFromDnaSegment("0f0f0f0f")).toBe(50);
    expect(statFromDnaSegment("a")).toBe(66);
    expect(statFromDnaSegment("A")).toBe(66);
  });

  it("pads an empty DNA string to the floor on every stat", () => {
    expect(petStatsFromDna("")).toEqual({
      strength: 1,
      speed: 1,
      intelligence: 1,
      endurance: 1,
    });
  });

  it("pads short DNA and keeps later stats at the floor", () => {
    expect(petStatsFromDna("ff")).toEqual({
      strength: 25,
      speed: 1,
      intelligence: 1,
      endurance: 1,
    });
  });

  it("reads only the first 32 characters", () => {
    const stats = petStatsFromDna("f".repeat(32) + "0".repeat(8));
    expect(stats).toEqual({
      strength: 100,
      speed: 100,
      intelligence: 100,
      endurance: 100,
    });
  });
});

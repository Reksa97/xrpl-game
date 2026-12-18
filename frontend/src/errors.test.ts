import { describe, expect, it } from "vitest";
import { errorLines, errorText, isAccountMissing } from "./errors";

describe("errorText", () => {
  it("reads Error, string, and message-shaped failures", () => {
    expect(errorText(new Error("down"))).toBe("down");
    expect(errorText(new Error("  "))).toBe("Unknown error");
    expect(errorText("proxy offline")).toBe("proxy offline");
    expect(errorText("  ")).toBe("Unknown error");
    expect(errorText({ message: "from field" })).toBe("from field");
    expect(errorText({ message: "  " }, "fallback")).toBe("fallback");
    expect(errorText({ message: 12 })).toBe("Unknown error");
    expect(errorText(null)).toBe("Unknown error");
    expect(errorText(12, "fallback")).toBe("fallback");
    expect(errorLines(null, "fallback")).toEqual(["fallback"]);
  });

  it("splits a multiline message and detects a missing account", () => {
    expect(errorLines(new Error("first\nsecond"))).toEqual(["first", "second"]);
    expect(isAccountMissing(new Error("actNotFound"))).toBe(true);
    expect(isAccountMissing("prefix Account not found suffix")).toBe(true);
    expect(isAccountMissing("needs to be funded")).toBe(true);
    expect(isAccountMissing(new Error("Proxy down"))).toBe(false);
    expect(isAccountMissing(null)).toBe(false);
  });
});

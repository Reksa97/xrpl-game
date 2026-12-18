import { describe, expect, it } from "vitest";
import { alertStyle, buttonStyle, colors, statusStyle } from "./styles";
import { contrastRatio } from "../test/contrast";

describe("button styles", () => {
  it("keeps text contrast for every enabled kind and for the disabled state", () => {
    const kinds = ["primary", "action", "claim", "neutral"] as const;
    for (const kind of kinds) {
      const style = buttonStyle(kind);
      expect(contrastRatio(String(style.color), String(style.backgroundColor))).toBeGreaterThanOrEqual(4.5);
      expect(style.cursor).toBe("pointer");
    }

    const disabled = buttonStyle("claim", true);
    expect(disabled.backgroundColor).toBe(colors.disabledBg);
    expect(disabled.color).toBe(colors.disabledText);
    expect(disabled.cursor).toBe("not-allowed");
    expect(contrastRatio(String(disabled.color), String(disabled.backgroundColor))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.danger, colors.dangerBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.success, colors.successBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(String(alertStyle.color), String(alertStyle.background))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(String(statusStyle.color), String(statusStyle.background))).toBeGreaterThanOrEqual(4.5);
  });
});

import type { CSSProperties } from "react";

export const colors = {
  text: "#1a1a1a",
  muted: "#3f3f3f",
  primary: "#0b3d91",
  onPrimary: "#ffffff",
  action: "#1b5e20",
  danger: "#7f1d1d",
  dangerBg: "#fdecea",
  warning: "#7c2d12",
  warningBg: "#fff4e5",
  success: "#14532d",
  successBg: "#e8f5e9",
  claim: "#ffc107",
  disabledBg: "#d0d0d0",
  disabledText: "#3d3d3d",
  disabledBorder: "#5c5c5c",
  border: "#454545",
  meterTrack: "#e6e6e6",
};

export function buttonStyle(
  kind: "primary" | "action" | "claim" | "neutral",
  disabled = false,
): CSSProperties {
  const base: CSSProperties = {
    padding: "12px 16px",
    fontSize: "16px",
    borderRadius: "4px",
    cursor: disabled ? "not-allowed" : "pointer",
  };

  if (disabled) {
    return {
      ...base,
      backgroundColor: colors.disabledBg,
      color: colors.disabledText,
      border: `2px solid ${colors.disabledBorder}`,
    };
  }

  if (kind === "claim") {
    return {
      ...base,
      backgroundColor: colors.claim,
      color: colors.text,
      border: `2px solid ${colors.text}`,
    };
  }

  if (kind === "neutral") {
    return {
      ...base,
      backgroundColor: "#ffffff",
      color: colors.text,
      border: `2px solid ${colors.text}`,
    };
  }

  const background = kind === "action" ? colors.action : colors.primary;
  return {
    ...base,
    backgroundColor: background,
    color: colors.onPrimary,
    border: `2px solid ${background}`,
  };
}

export const alertStyle: CSSProperties = {
  color: colors.danger,
  background: colors.dangerBg,
  padding: "12px",
  borderRadius: "4px",
  border: `1px solid ${colors.danger}`,
};

export const statusStyle: CSSProperties = {
  color: colors.success,
  background: colors.successBg,
  padding: "12px",
  borderRadius: "4px",
  border: `1px solid ${colors.success}`,
};

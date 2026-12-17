const ACCOUNT_MISSING = ["Account not found", "actNotFound", "needs to be funded"] as const;

export function errorText(err: unknown, fallback = "Unknown error"): string {
  if (typeof err === "string") {
    const text = err.trim();
    return text.length > 0 ? text : fallback;
  }
  if (err instanceof Error) {
    const text = err.message.trim();
    return text.length > 0 ? text : fallback;
  }
  if (typeof err === "object" && err !== null && "message" in err) {
    const message = (err as { message: unknown }).message;
    if (typeof message === "string") {
      const text = message.trim();
      return text.length > 0 ? text : fallback;
    }
  }
  return fallback;
}

export function errorLines(err: unknown, fallback = "Unknown error"): string[] {
  return errorText(err, fallback).split("\n");
}

export function isAccountMissing(err: unknown): boolean {
  const text = errorText(err, "");
  return ACCOUNT_MISSING.some((part) => text.includes(part));
}

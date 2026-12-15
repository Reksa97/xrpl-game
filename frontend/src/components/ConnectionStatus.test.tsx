// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import ConnectionStatus from "./ConnectionStatus";
import { contrastRatio } from "../test/contrast";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Connection status", () => {
  it("reports a mocked proxy failure in text, not only by color", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Proxy down");
      }),
    );
    render(<ConnectionStatus />);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/disconnected/i);
    expect(status).toHaveTextContent("Proxy down");
    const style = getComputedStyle(status);
    expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(fetch).toHaveBeenCalled();
    const url = vi.mocked(fetch).mock.calls[0]?.[0];
    expect(String(url)).toBe("/api/xrpl-proxy");
  });

  it("shows a connected mock response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          result: { info: { server_state: "full", complete_ledgers: "1-32" } },
        }),
      })),
    );
    render(<ConnectionStatus />);

    expect(await screen.findByRole("status")).toHaveTextContent(/connected/i);
    expect(screen.getByText(/Server: full/)).toBeInTheDocument();
  });
});

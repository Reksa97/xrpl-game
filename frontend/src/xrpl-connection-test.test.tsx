// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import XrplConnectionTest from "./xrpl-connection-test";
import { contrastRatio } from "./test/contrast";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonFetch(payload: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    })),
  );
}

describe("XRPL connection test", () => {
  it("shows the server table from a mocked proxy response", async () => {
    jsonFetch({
      result: {
        info: {
          server_state: "full",
          build_version: "2.0.0",
          complete_ledgers: "1-32",
          uptime: 9,
          peers: 4,
          load_factor: 1,
          time: "2026-01-01",
        },
      },
    });
    render(<XrplConnectionTest />);

    expect(await screen.findByText("Connection successful")).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Server State" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "full" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "2.0.0" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "9 seconds" })).toBeInTheDocument();
    const url = vi.mocked(fetch).mock.calls[0]?.[0];
    expect(String(url)).toBe("/api/xrpl-proxy");
  });

  it("reports an XRPL error, a broken body, and a response without server info", async () => {
    jsonFetch({ error: { message: "node busy" } });
    const { unmount } = render(<XrplConnectionTest />);
    const xrpl = await screen.findByRole("alert");
    expect(xrpl).toHaveTextContent("XRPL error: node busy");
    expect(contrastRatio(getComputedStyle(xrpl).color, getComputedStyle(xrpl).backgroundColor)).toBeGreaterThanOrEqual(
      4.5,
    );
    unmount();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error("not json");
        },
      })),
    );
    const broken = render(<XrplConnectionTest />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid response structure from XRPL node: not json",
    );
    broken.unmount();

    jsonFetch({ result: {} });
    render(<XrplConnectionTest />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid response structure from XRPL node");
    expect(screen.getByText("Connection failed")).toBeInTheDocument();
  });

  it("reports a node failure nested under the proxy result", async () => {
    jsonFetch({
      result: {
        error: "methodCallFailed",
        error_message: "Failed to process server_info request: node down",
      },
    });
    render(<XrplConnectionTest />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "XRPL error: Failed to process server_info request: node down",
    );
    expect(screen.getByText("Connection failed")).toBeInTheDocument();
  });

  it("reports an HTTP failure from the mocked proxy", async () => {
    jsonFetch({ error: "down" }, 503);
    render(<XrplConnectionTest />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Proxy error: HTTP 503");
    expect(screen.getByText("Connection failed")).toBeInTheDocument();
  });

  it("ignores a proxy response that arrives after the view is gone", async () => {
    let respond: (value: { ok: boolean; status: number; json: () => Promise<unknown> }) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            respond = resolve;
          }),
      ),
    );
    const { unmount } = render(<XrplConnectionTest />);
    unmount();
    respond({
      ok: true,
      status: 200,
      json: async () => ({
        result: { info: { server_state: "full" } },
      }),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText("Connection successful")).not.toBeInTheDocument();
  });

  it("reports a thrown string and ignores a late failure after unmount", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw "proxy offline";
      }),
    );
    const shown = render(<XrplConnectionTest />);
    expect(await screen.findByRole("alert")).toHaveTextContent("proxy offline");
    shown.unmount();

    let fail: (reason: unknown) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      ),
    );
    const hidden = render(<XrplConnectionTest />);
    hidden.unmount();
    fail(new Error("late"));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

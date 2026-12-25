// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import ConnectionStatus from "./ConnectionStatus";
import { contrastRatio } from "../test/contrast";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  it("shows the proxy status and an XRPL error from the body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 502,
        json: async () => ({}),
      })),
    );
    const { unmount } = render(<ConnectionStatus />);
    expect(await screen.findByRole("status")).toHaveTextContent("Proxy error: 502");
    unmount();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ error: "server busy" }),
      })),
    );
    render(<ConnectionStatus />);
    expect(await screen.findByRole("status")).toHaveTextContent("XRPL error: server busy");
  });

  it("stops polling after a ping fails and ignores a late response", async () => {
    const callbacks: Array<() => void> = [];
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler) => {
      if (typeof handler === "function") {
        callbacks.push(() => {
          handler();
        });
      }
      return 1;
    }) as typeof window.setInterval);
    vi.spyOn(window, "clearInterval").mockImplementation(() => {});

    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: { info: { server_state: "full", complete_ledgers: "1-2" } },
            }),
          };
        }
        return { ok: false, status: 503, json: async () => ({}) };
      }),
    );

    render(<ConnectionStatus />);
    expect(await screen.findByText(/Server: full/)).toBeInTheDocument();
    expect(callbacks.length).toBeGreaterThan(0);
    callbacks[callbacks.length - 1]();
    expect(await screen.findByRole("status")).toHaveTextContent("Ping error: 503");
    expect(screen.getByRole("status")).toHaveTextContent(/disconnected/i);
    expect(window.clearInterval).toHaveBeenCalled();
  });

  it("shows an unreadable proxy body and retries after the delay", async () => {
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
    const { unmount } = render(<ConnectionStatus />);
    expect(await screen.findByRole("status")).toHaveTextContent("Proxy error: not json");
    unmount();

    const timers: Array<() => void> = [];
    const realTimeout = window.setTimeout.bind(window);
    vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 5000 && typeof handler === "function") {
        timers.push(() => {
          handler();
        });
        return 1;
      }
      return realTimeout(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    let calls = 0;
    let release: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error("Proxy down");
        }
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result: { info: { server_state: "full", complete_ledgers: "3-4" } },
          }),
        };
      }),
    );
    render(<ConnectionStatus />);
    expect(await screen.findByRole("status")).toHaveTextContent("Proxy down");
    expect(timers.length).toBeGreaterThan(0);
    timers[timers.length - 1]();
    expect(await screen.findByRole("status")).toHaveTextContent(/Attempts: 1/);
    expect(screen.getByRole("status")).toHaveTextContent(/connecting/i);
    release();
    expect(await screen.findByText(/Server: full/)).toBeInTheDocument();
    expect(screen.getByRole("status")).not.toHaveTextContent(/Attempts/);
  });

  it("does not mark the proxy connected after the view is gone", async () => {
    let respond: (value: { ok: boolean; status: number; json: () => Promise<unknown> }) => void =
      () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            respond = resolve;
          }),
      ),
    );
    const { unmount } = render(<ConnectionStatus />);
    unmount();
    respond({
      ok: true,
      status: 200,
      json: async () => ({
        result: { info: { server_state: "full", complete_ledgers: "9-9" } },
      }),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText(/Server: full/)).not.toBeInTheDocument();
  });

  it("treats a proxy result error as a failed connection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            error: "methodCallFailed",
            error_message: "Failed to process server_info request: node down",
          },
        }),
      })),
    );
    render(<ConnectionStatus />);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("XRPL status: disconnected");
    expect(status).toHaveTextContent("Failed to process server_info request: node down");
  });

  it("stays connected when the payload has no ledger info", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ result: {} }),
      })),
    );
    render(<ConnectionStatus />);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/connected/i);
    expect(status).not.toHaveTextContent(/Server:/);
    expect(status).not.toHaveTextContent(/disconnected/i);
  });

  it("reports a thrown string and lets a later ping replace the ledger text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw "proxy offline";
      }),
    );
    const { unmount } = render(<ConnectionStatus />);
    expect(await screen.findByRole("status")).toHaveTextContent("proxy offline");
    unmount();

    const callbacks: Array<() => void> = [];
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler) => {
      if (typeof handler === "function") {
        callbacks.push(() => {
          handler();
        });
      }
      return 1;
    }) as typeof window.setInterval);

    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        const ledgers = calls === 1 ? "1-2" : "9-10";
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result: { info: { server_state: "full", complete_ledgers: ledgers } },
          }),
        };
      }),
    );
    render(<ConnectionStatus />);
    expect(await screen.findByText(/Ledgers: 1-2/)).toBeInTheDocument();
    expect(callbacks.length).toBeGreaterThan(0);
    callbacks[callbacks.length - 1]();
    expect(await screen.findByText(/Ledgers: 9-10/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/connected/i);
  });

  it("shows the connecting label and a ping body error", async () => {
    let release: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            release = () => {
              resolve({
                ok: true,
                status: 200,
                json: async () => ({
                  result: { info: { server_state: "full", complete_ledgers: "1-2" } },
                }),
              });
            };
          }),
      ),
    );
    const { unmount } = render(<ConnectionStatus />);
    expect(screen.getByRole("status")).toHaveTextContent(/connecting/i);
    release();
    expect(await screen.findByText(/Server: full/)).toBeInTheDocument();
    unmount();

    const callbacks: Array<() => void> = [];
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler) => {
      if (typeof handler === "function") {
        callbacks.push(() => {
          handler();
        });
      }
      return 1;
    }) as typeof window.setInterval);

    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: { info: { server_state: "full", complete_ledgers: "1-2" } },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ error: "slowDown" }),
        };
      }),
    );
    render(<ConnectionStatus />);
    expect(await screen.findByText(/Server: full/)).toBeInTheDocument();
    callbacks[callbacks.length - 1]();
    expect(await screen.findByRole("status")).toHaveTextContent("XRPL error: slowDown");
    expect(screen.getByRole("status")).toHaveTextContent(/disconnected/i);
  });

  it("ignores an abort, a ping JSON error, and a reconnect that lands after unmount", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: { signal?: AbortSignal }) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }),
    );
    const aborted = render(<ConnectionStatus />);
    aborted.unmount();
    await Promise.resolve();
    expect(screen.queryByText(/disconnected/i)).not.toBeInTheDocument();

    const callbacks: Array<() => void> = [];
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler) => {
      if (typeof handler === "function") {
        callbacks.push(() => {
          handler();
        });
      }
      return 1;
    }) as typeof window.setInterval);

    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: { info: { server_state: "full", complete_ledgers: "1-2" } },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => {
            throw new Error("not json");
          },
        };
      }),
    );
    const ping = render(<ConnectionStatus />);
    expect(await screen.findByText(/Server: full/)).toBeInTheDocument();
    callbacks[callbacks.length - 1]();
    expect(await screen.findByRole("status")).toHaveTextContent("Ping error: not json");
    ping.unmount();

    const timers: Array<() => void> = [];
    const realTimeout = window.setTimeout.bind(window);
    vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 5000 && typeof handler === "function") {
        timers.push(() => {
          handler();
        });
        return 1;
      }
      return realTimeout(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    let fetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetches += 1;
        throw new Error("Proxy down");
      }),
    );
    const reconnect = render(<ConnectionStatus />);
    expect(await screen.findByRole("status")).toHaveTextContent("Proxy down");
    expect(timers.length).toBeGreaterThan(0);
    reconnect.unmount();
    timers[timers.length - 1]();
    await Promise.resolve();
    expect(fetches).toBe(1);
  });
});

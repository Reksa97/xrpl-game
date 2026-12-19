// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  document.body.innerHTML = "";
});

describe("application bootstrap", () => {
  it("throws when the root element is missing", async () => {
    document.body.innerHTML = "";
    await expect(import("./index")).rejects.toThrow("Missing #root element");
  });

  it("mounts the connection test into #root", async () => {
    document.body.innerHTML = '<div id="root"></div>';
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          result: { info: { server_state: "full", complete_ledgers: "1-2" } },
        }),
      })),
    );

    await import("./index");

    await waitFor(() => {
      expect(document.getElementById("root")).toHaveTextContent("XRPL Connection Test");
    });
    await waitFor(() => {
      expect(document.body.textContent).toContain("Connection successful");
    });
  });
});

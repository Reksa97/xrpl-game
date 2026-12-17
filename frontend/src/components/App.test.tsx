// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import App from "../App";
import { xrplMock } from "../test/xrplMock";
import { testWallet } from "../test/wallet";
import { contrastRatio } from "../test/contrast";

vi.mock("../xrpl-direct", async () => {
  const { xrplMock: mocked } = await import("../test/xrplMock");
  return mocked;
});

function mockFetch(ok: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (!ok) {
        return { ok: false, status: 500, json: async () => ({ error: "down" }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: { info: { server_state: "full", complete_ledgers: "1-32" } },
        }),
      };
    }),
  );
}

describe("App focus order", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    xrplMock.loadStoredWallet.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts the skip link before the continue button and moves focus to the shop heading", async () => {
    mockFetch(true);
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole("heading", { name: "XRPL Connection Test", level: 1 })).toBeInTheDocument();
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    expect(skip).toHaveAttribute("href", "#main");

    await user.tab();
    expect(skip).toHaveFocus();
    await user.tab();
    const continueButton = screen.getByRole("button", { name: "Continue to Application" });
    expect(continueButton).toHaveFocus();
    const style = getComputedStyle(continueButton);
    expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);

    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Creature Crafter - Egg Shop" })).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "XRPL Connection Test" })).not.toBeInTheDocument();
  });

  it("announces a connection failure before the application is entered", async () => {
    mockFetch(false);
    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/Proxy error: HTTP 500/i);
    expect(screen.getByText("Connection failed")).toBeInTheDocument();
  });

  it("opens the pet and the arena after a mocked wallet connects", async () => {
    mockFetch(true);
    xrplMock.createTestWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockResolvedValue({ Balance: "25000000" });
    xrplMock.getOwnedNFTs.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Continue to Application" }));
    await user.click(await screen.findByRole("button", { name: "Connect Test Wallet" }));

    expect(await screen.findByRole("heading", { name: "Your Eggs" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Battle Arena" })).toBeInTheDocument();
    expect(screen.getByText(/don't have any eggs yet/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/connected/i);
    });
  });
});

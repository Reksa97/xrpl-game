// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import EggShop from "./EggShop";
import { xrplMock } from "../test/xrplMock";
import { testWallet } from "../test/wallet";
import { contrastRatio } from "../test/contrast";

vi.mock("../xrpl-direct", async () => {
  const { xrplMock: mocked } = await import("../test/xrplMock");
  return mocked;
});

function renderShop() {
  const onWallet = vi.fn();
  render(<EggShop onWallet={onWallet} />);
  return onWallet;
}

describe("Egg shop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    xrplMock.loadStoredWallet.mockResolvedValue(null);
    xrplMock.getAccountInfo.mockResolvedValue({ Balance: "25000000" });
    xrplMock.createTestWallet.mockResolvedValue(testWallet);
    xrplMock.buyEgg.mockResolvedValue({ success: true });
    xrplMock.fundAccount.mockResolvedValue({ ok: true });
  });

  it("names each egg and keeps buy buttons in price order", async () => {
    const user = userEvent.setup();
    renderShop();

    expect(await screen.findByRole("heading", { name: "Creature Crafter - Egg Shop" })).toBeInTheDocument();
    const buttons = [
      screen.getByRole("button", { name: "Buy Fire Egg" }),
      screen.getByRole("button", { name: "Buy Water Egg" }),
      screen.getByRole("button", { name: "Buy Earth Egg" }),
    ];
    expect(buttons[0].compareDocumentPosition(buttons[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(buttons[1].compareDocumentPosition(buttons[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const button of buttons) {
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(/connect a test wallet/i);
      const style = getComputedStyle(button);
      expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    }

    await user.tab();
    expect(screen.getByRole("button", { name: "Connect Test Wallet" })).toHaveFocus();
  });

  it("connects a wallet from the keyboard and buys the selected egg", async () => {
    const user = userEvent.setup();
    const onWallet = renderShop();

    await user.click(await screen.findByRole("button", { name: "Connect Test Wallet" }));

    await waitFor(() => expect(onWallet).toHaveBeenCalledWith(testWallet));
    expect(await screen.findByText(/25\.00 XRP/)).toBeInTheDocument();
    expect(xrplMock.buyEgg).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Buy Water Egg" }));

    await waitFor(() => expect(xrplMock.buyEgg).toHaveBeenCalledWith(testWallet, "5"));
    expect(await screen.findByRole("status")).toHaveTextContent(/Purchased a Water egg/i);
  });

  it("shows a connection error without calling the network helpers again", async () => {
    xrplMock.createTestWallet.mockRejectedValue(new Error("Proxy down"));
    const user = userEvent.setup();
    renderShop();

    await user.click(await screen.findByRole("button", { name: "Connect Test Wallet" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/XRPL Connection Error/i);
    expect(alert).toHaveTextContent("Proxy down");
    const style = getComputedStyle(alert);
    expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(xrplMock.buyEgg).not.toHaveBeenCalled();
  });

  it("offers funding when the account is missing", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockRejectedValue(new Error("Account not found"));
    const user = userEvent.setup();
    renderShop();

    const fund = await screen.findByRole("button", { name: "Fund with 25 XRP" });
    expect(screen.getByRole("alert")).toHaveTextContent(/needs to be funded/i);

    xrplMock.getAccountInfo.mockResolvedValue({ Balance: "25000000" });
    await user.click(fund);

    await waitFor(() => expect(xrplMock.fundAccount).toHaveBeenCalledWith(testWallet.address, "25"));
    expect(await screen.findByRole("status")).toHaveTextContent(/Funded your wallet with 25 XRP/i);
  });

  it("shows a balance error for other account failures", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockRejectedValue(new Error("Proxy down"));
    renderShop();

    expect(await screen.findByRole("alert")).toHaveTextContent(/XRPL Balance Error/i);
    expect(screen.getByRole("alert")).toHaveTextContent("Proxy down");
  });

  it("shows a buy failure and keeps the detail line", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.buyEgg.mockRejectedValue(new Error("payment refused\ntry again"));
    const user = userEvent.setup();
    renderShop();

    await user.click(await screen.findByRole("button", { name: "Buy Water Egg" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("XRPL Transaction Error:");
    expect(alert).toHaveTextContent("payment refused");
    expect(alert).toHaveTextContent("try again");
    expect(xrplMock.buyEgg).toHaveBeenCalledWith(testWallet, "5");
  });

  it("shows a funding failure from the mocked helper", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockRejectedValue(new Error("Account not found"));
    xrplMock.fundAccount.mockRejectedValue(new Error("faucet down"));
    const user = userEvent.setup();
    renderShop();

    await user.click(await screen.findByRole("button", { name: "Fund with 25 XRP" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Funding Error:");
    expect(screen.getByRole("alert")).toHaveTextContent("faucet down");
    expect(screen.getByText(/Not funded/)).toBeInTheDocument();
  });

  it("stays on the connect button when the stored wallet cannot be read", async () => {
    xrplMock.loadStoredWallet.mockRejectedValue(new Error("storage blocked"));
    renderShop();

    expect(await screen.findByRole("button", { name: "Connect Test Wallet" })).toBeEnabled();
    await waitFor(() => expect(xrplMock.loadStoredWallet).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(xrplMock.buyEgg).not.toHaveBeenCalled();
  });

  it("shows a thrown string instead of crashing the shop", async () => {
    xrplMock.createTestWallet.mockRejectedValue("proxy offline");
    const user = userEvent.setup();
    renderShop();

    await user.click(await screen.findByRole("button", { name: "Connect Test Wallet" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("XRPL Connection Error:");
    expect(alert).toHaveTextContent("proxy offline");
  });

  it("formats a fractional balance and names an unreadable one", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockResolvedValue({ Balance: "1500000" });
    renderShop();

    expect(await screen.findByText(/1\.50 XRP/)).toBeInTheDocument();
    expect(screen.getByText(/rTESTA\.\.\.111111/)).toBeInTheDocument();
    cleanup();

    xrplMock.getAccountInfo.mockResolvedValue({ Balance: "" });
    renderShop();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("XRPL Balance Error:");
    expect(alert).toHaveTextContent("Invalid account balance");
    expect(screen.getByText(/Not funded/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fund with 25 XRP" })).not.toBeInTheDocument();
  });

  it("disables every egg while an earth egg purchase is in flight", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockResolvedValue({ Balance: "8000000" });
    let release: (value: unknown) => void = () => {};
    xrplMock.buyEgg.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const user = userEvent.setup();
    renderShop();

    const click = user.click(await screen.findByRole("button", { name: "Buy Earth Egg" }));
    expect(await screen.findByRole("button", { name: "Buying Earth Egg" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Buying Fire Egg" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Buying Water Egg" })).toBeDisabled();
    release({ success: true });
    await click;

    expect(xrplMock.buyEgg).toHaveBeenCalledWith(testWallet, "8");
    expect(await screen.findByRole("status")).toHaveTextContent(/Purchased a Earth egg/i);
  });

  it("shows a non-text buy failure as the generic error", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.buyEgg.mockRejectedValue({ message: 5 });
    const user = userEvent.setup();
    renderShop();

    await user.click(await screen.findByRole("button", { name: "Buy Fire Egg" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown error");
    expect(xrplMock.buyEgg).toHaveBeenCalledWith(testWallet, "10");
  });

  it("restores a stored wallet and shows the connecting label", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    renderShop();
    expect(await screen.findByText(/25\.00 XRP/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Connect Test Wallet" })).not.toBeInTheDocument();
    cleanup();

    let release: (value: typeof testWallet) => void = () => {};
    xrplMock.loadStoredWallet.mockResolvedValue(null);
    xrplMock.createTestWallet.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const user = userEvent.setup();
    renderShop();
    const click = user.click(await screen.findByRole("button", { name: "Connect Test Wallet" }));
    expect(await screen.findByRole("button", { name: "Connecting..." })).toBeDisabled();
    release(testWallet);
    await click;
    expect(await screen.findByText(/25\.00 XRP/)).toBeInTheDocument();
  });

  it("shows the funding label while the mocked fund call is still open", async () => {
    xrplMock.loadStoredWallet.mockResolvedValue(testWallet);
    xrplMock.getAccountInfo.mockRejectedValue(new Error("Account not found"));
    xrplMock.fundAccount.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderShop();

    await user.click(await screen.findByRole("button", { name: "Fund with 25 XRP" }));
    expect(await screen.findByText(/Funding\.\.\./)).toBeInTheDocument();
    expect(xrplMock.fundAccount).toHaveBeenCalledWith(testWallet.address, "25");
  });
});

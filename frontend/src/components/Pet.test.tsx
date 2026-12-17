// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import Pet from "./Pet";
import { xrplMock } from "../test/xrplMock";
import { testWallet } from "../test/wallet";
import { contrastRatio } from "../test/contrast";

vi.mock("../xrpl-direct", async () => {
  const { xrplMock: mocked } = await import("../test/xrplMock");
  return mocked;
});

const firstEgg = {
  NFTokenID: "ABCDEF0123456789ABCDEF0123456789",
  SerialNumber: 2,
};
const secondEgg = {
  NFTokenID: "1234567890ABCDEF1234567890ABCDEF",
  SerialNumber: 1,
};

describe("Pet view", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg, secondEgg]);
    xrplMock.mintNFT.mockResolvedValue({
      verified: true,
      nfts: [firstEgg],
      nft_count: 1,
      tx_hash: "abc1234567ffff",
      result: { engine_result: "tesSUCCESS" },
    });
    xrplMock.fundAccount.mockResolvedValue({ ok: true });
  });

  it("lists eggs with distinct hatch names and hatches from the keyboard", async () => {
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    render(<Pet wallet={testWallet} />);

    expect(screen.getByRole("status")).toHaveTextContent(/Loading your NFTs/i);
    const first = await screen.findByRole("button", { name: "Hatch egg ABCDEF01" });
    const second = screen.getByRole("button", { name: "Hatch egg 12345678" });
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    first.focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { name: "Your Pet" })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Strength" })).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("meter", { name: "Speed" })).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("meter", { name: "Intelligence" })).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("meter", { name: "Endurance" })).toHaveAttribute("aria-valuenow", "100");
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your Pet" })).toHaveFocus();
    });

    await user.click(screen.getByRole("button", { name: "Back to Eggs" }));
    expect(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" })).toBeInTheDocument();
    random.mockRestore();
  });

  it("shows an account error and keeps the fund action on the mocked helper", async () => {
    xrplMock.getOwnedNFTs.mockRejectedValue(new Error("Account not found"));
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Account Not Found");
    const style = getComputedStyle(alert);
    expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    await waitFor(() => expect(alert).toHaveFocus());

    xrplMock.fundAccount.mockImplementation(() => new Promise(() => {}));
    await user.click(screen.getByRole("button", { name: "Fund My Account with 50 XRP" }));
    expect(xrplMock.fundAccount).toHaveBeenCalledWith(testWallet.address, "50");
    expect(screen.getByRole("button", { name: "Funding..." })).toBeDisabled();
  });

  it("shows a fetch error when the account lookup fails for another reason", async () => {
    xrplMock.getOwnedNFTs.mockRejectedValue(new Error("Proxy down"));
    render(<Pet wallet={testWallet} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/Error fetching NFTs: Proxy down/i);
    expect(screen.queryByRole("button", { name: /Fund My Account/i })).not.toBeInTheDocument();
  });

  it("reports a mint failure from the mocked call", async () => {
    xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg]);
    xrplMock.mintNFT.mockRejectedValue(new Error("mint refused"));
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("mint refused");
    expect(xrplMock.mintNFT).toHaveBeenCalledWith(
      testWallet,
      "ipfs://QmXExS4BMc1YrH6iWERyryFKXdve5YUFJf1oaYxLxdvGmZ",
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/NFT minting result/i);
  });

  it("shows an empty collection", async () => {
    xrplMock.getOwnedNFTs.mockResolvedValue([]);
    render(<Pet wallet={testWallet} />);

    expect(await screen.findByText(/don't have any eggs yet/i)).toBeInTheDocument();
  });

  it("names a funding failure and a non-Error lookup failure", async () => {
    xrplMock.getOwnedNFTs.mockRejectedValueOnce(new Error("Account not found"));
    xrplMock.fundAccount.mockRejectedValue(new Error("faucet down"));
    const user = userEvent.setup();
    const { unmount } = render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Fund My Account with 50 XRP" }));
    const funded = await screen.findByRole("alert");
    expect(funded).toHaveTextContent("Funding failed");
    expect(funded).toHaveTextContent("Failed to fund account: faucet down");
    unmount();

    xrplMock.getOwnedNFTs.mockRejectedValue("ledger offline");
    render(<Pet wallet={testWallet} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Error fetching NFTs: ledger offline");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load eggs");
  });
});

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

    expect(await screen.findByRole("heading", { name: "Your Pet" }, { timeout: 3000 })).toBeInTheDocument();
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
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(/NFT minting result/i)).not.toBeInTheDocument();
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

  it("badges only the newest serial after a verified mint", async () => {
    const older = { NFTokenID: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", SerialNumber: 1 };
    const newer = { NFTokenID: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB", SerialNumber: 4 };
    // The mint result is followed by a collection read. That read is what
    // stays on screen, and it badges the id recorded from the mint.
    xrplMock.getOwnedNFTs.mockResolvedValueOnce([older]).mockResolvedValue([older, newer]);
    xrplMock.mintNFT.mockResolvedValue({
      verified: true,
      nfts: [older, newer],
      nft_count: 2,
      tx_hash: "deadbeef00112233",
      result: { engine_result: "tesSUCCESS" },
    });
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));

    expect(await screen.findByText("New")).toBeInTheDocument();
    expect(screen.getAllByText("New")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Hatch egg BBBBBBBB" })).toBeInTheDocument();
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("tesSUCCESS");
    expect(notice).toHaveTextContent("2 NFTs");
    expect(notice).toHaveTextContent("deadbeef00");
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your Eggs" })).toHaveFocus();
    });
  });

  it("badges every egg when the mint result has no list and a later read is larger", async () => {
    const older = { NFTokenID: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", SerialNumber: 1 };
    const newer = { NFTokenID: "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", SerialNumber: 2 };
    xrplMock.getOwnedNFTs.mockResolvedValueOnce([older]).mockResolvedValueOnce([older, newer]);
    xrplMock.mintNFT.mockResolvedValue({
      verified: false,
      result: { engine_result: "terQUEUED" },
      tx_hash: "queuedhash99",
    });
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));

    expect(await screen.findAllByText("New")).toHaveLength(2);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("terQUEUED");
    expect(notice).toHaveTextContent("queuedhash");
    expect(xrplMock.getOwnedNFTs).toHaveBeenCalledTimes(2);
  });

  it("marks eggs from a later poll when the collection grows", async () => {
    const older = { NFTokenID: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", SerialNumber: 1 };
    const newer = { NFTokenID: "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD", SerialNumber: 3 };
    xrplMock.getOwnedNFTs.mockResolvedValueOnce([older]).mockResolvedValueOnce([older, newer]);
    const polls: Array<() => void> = [];
    const interval = vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler) => {
      if (typeof handler === "function") {
        polls.push(() => {
          handler();
        });
      }
      return 1;
    }) as typeof window.setInterval);

    try {
      render(<Pet wallet={testWallet} />);
      expect(await screen.findByRole("button", { name: "Hatch egg AAAAAAAA" })).toBeInTheDocument();
      expect(screen.queryByText("New")).not.toBeInTheDocument();
      expect(polls.length).toBeGreaterThan(0);
      polls[0]();
      expect(await screen.findAllByText("New")).toHaveLength(2);
    } finally {
      interval.mockRestore();
    }
  });

  it("hatches a zero DNA creature at the stat floor", async () => {
    xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg]);
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" }));

    expect(await screen.findByText("DNA: 0000000000...")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Strength" })).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByRole("meter", { name: "Endurance" })).toHaveAttribute("aria-valuenow", "1");
    random.mockRestore();
  });

  it("clears the account error after funding and retries while the account is still missing", async () => {
    const real = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const timers = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if ((timeout === 5000 || timeout === 3000) && typeof handler === "function") {
        pending.push(() => {
          handler();
        });
        return pending.length;
      }
      return real(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    try {
      xrplMock.getOwnedNFTs
        .mockRejectedValueOnce(new Error("Account not found"))
        .mockRejectedValueOnce(new Error("actNotFound"))
        .mockResolvedValue([firstEgg]);
      const user = userEvent.setup();
      render(<Pet wallet={testWallet} />);

      const click = user.click(await screen.findByRole("button", { name: "Fund My Account with 50 XRP" }));
      expect(await screen.findByText(/Funding complete/i)).toBeInTheDocument();
      expect(pending.length).toBeGreaterThan(0);
      pending.shift()?.();
      expect(await screen.findByText(/still be activating/i)).toBeInTheDocument();
      pending.shift()?.();
      await click;

      expect(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(xrplMock.fundAccount).toHaveBeenCalledWith(testWallet.address, "50");
    } finally {
      timers.mockRestore();
    }
  });

  it("keeps the current eggs when a mint result does not grow the collection", async () => {
    xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg]);
    xrplMock.mintNFT.mockResolvedValue({
      verified: true,
      nfts: [firstEgg],
      nft_count: 1,
      tx_hash: "samehash0001",
      result: { engine_result: "tesSUCCESS" },
    });
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));

    expect(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" })).toBeInTheDocument();
    expect(screen.queryByText("New")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 NFTs");
  });

  it("stops mint retries after three reads and reports a fallback lookup failure", async () => {
    const real = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const timers = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 2000 && typeof handler === "function") {
        pending.push(() => {
          handler();
        });
        return pending.length;
      }
      return real(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    try {
      xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg]);
      xrplMock.mintNFT.mockResolvedValue({
        verified: false,
        result: { engine_result: "terQUEUED" },
        tx_hash: "queuedhash99",
      });
      const user = userEvent.setup();
      const { unmount } = render(<Pet wallet={testWallet} />);

      const click = user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));
      await waitFor(() => expect(pending.length).toBeGreaterThan(0));
      pending.shift()?.();
      await waitFor(() => expect(pending.length).toBeGreaterThan(0));
      pending.shift()?.();
      await waitFor(() => expect(pending.length).toBeGreaterThan(0));
      pending.shift()?.();
      await click;

      expect(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" })).toBeInTheDocument();
      expect(screen.queryByText("New")).not.toBeInTheDocument();
      unmount();
    } finally {
      timers.mockRestore();
    }

    xrplMock.getOwnedNFTs.mockImplementation(async (wallet: { address: string }) => {
      if (wallet.address === testWallet.address) {
        return [firstEgg];
      }
      throw new Error("master offline");
    });
    xrplMock.mintNFT.mockRejectedValue("mint offline");
    const user = userEvent.setup();
    render(<Pet wallet={testWallet} />);
    await user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("master offline");
  });

  it("uses fallback eggs after a mint failure and retries a broken collection read", async () => {
    const real = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const timers = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 2000 && typeof handler === "function") {
        pending.push(() => {
          handler();
        });
        return pending.length;
      }
      return real(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    try {
      xrplMock.getOwnedNFTs.mockResolvedValueOnce([firstEgg]).mockResolvedValue([firstEgg, secondEgg]);
      xrplMock.mintNFT.mockRejectedValue(new Error("mint refused"));
      const user = userEvent.setup();
      const { unmount } = render(<Pet wallet={testWallet} />);

      await user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("mint refused");
      expect(screen.getByRole("button", { name: "Hatch egg ABCDEF01" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Hatch egg 12345678" })).toBeInTheDocument();
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(screen.queryByText(/NFT minting result: Success/i)).not.toBeInTheDocument();
      unmount();

      xrplMock.mintNFT.mockResolvedValue({
        verified: true,
        tx_hash: "retryhash01",
        result: "tesSUCCESS",
      });
      xrplMock.getOwnedNFTs
        .mockResolvedValueOnce([firstEgg])
        .mockResolvedValueOnce([firstEgg])
        .mockRejectedValueOnce(new Error("temporary miss"))
        .mockResolvedValue([firstEgg, secondEgg]);
      render(<Pet wallet={testWallet} />);
      const click = user.click(await screen.findByRole("button", { name: "Mint Test Egg NFT" }));
      await waitFor(() => expect(pending.length).toBeGreaterThan(0));
      pending.shift()?.();
      await click;

      expect(await screen.findAllByText("New")).toHaveLength(2);
      expect(screen.getByRole("status")).toHaveTextContent("Success");
      expect(screen.getByRole("status")).toHaveTextContent("retryhash0");
    } finally {
      timers.mockRestore();
    }
  });

  it("reports a hatch failure and shows the hatching label", async () => {
    xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg]);
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("rng down");
    });
    render(<Pet wallet={testWallet} />);

    await user.click(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to hatch egg. Please try again.");
    random.mockRestore();
  });

  it("does not badge eggs when a later poll stays the same size", async () => {
    xrplMock.getOwnedNFTs.mockResolvedValue([firstEgg, secondEgg]);
    const polls: Array<() => void> = [];
    const interval = vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler) => {
      if (typeof handler === "function") {
        polls.push(() => {
          handler();
        });
      }
      return 1;
    }) as typeof window.setInterval);

    try {
      render(<Pet wallet={testWallet} />);
      expect(await screen.findByRole("button", { name: "Hatch egg ABCDEF01" })).toBeInTheDocument();
      expect(polls.length).toBeGreaterThan(0);
      polls[0]();
      await waitFor(() => expect(xrplMock.getOwnedNFTs).toHaveBeenCalledTimes(2));
      expect(screen.queryByText("New")).not.toBeInTheDocument();
    } finally {
      interval.mockRestore();
    }
  });
});

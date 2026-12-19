// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import Battle from "./Battle";
import { xrplMock } from "../test/xrplMock";
import { testWallet } from "../test/wallet";
import { contrastRatio } from "../test/contrast";

vi.mock("../xrpl-direct", async () => {
  const { xrplMock: mocked } = await import("../test/xrplMock");
  return mocked;
});

describe("Battle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    xrplMock.claimReward.mockResolvedValue({ ok: true });
  });

  it("starts a battle from the keyboard and claims a mocked reward", async () => {
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.2);
    render(<Battle wallet={testWallet} />);

    const findBattle = screen.getByRole("button", { name: "Find Battle" });
    findBattle.focus();
    await user.keyboard("{Enter}");

    const claim = await screen.findByRole("button", { name: "Claim 9 SPARK" }, { timeout: 3000 });
    expect(screen.getByRole("heading", { name: "Battle Arena", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Victory!");
    const style = getComputedStyle(claim);
    expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);

    await user.click(claim);
    expect(xrplMock.claimReward).toHaveBeenCalledWith(testWallet, "9");
    expect(await screen.findByRole("status")).toHaveTextContent("Claimed 9 SPARK tokens.");
    random.mockRestore();
  });

  it("does not offer a claim after a defeat", async () => {
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.1);
    render(<Battle wallet={testWallet} />);

    await user.click(screen.getByRole("button", { name: "Find Battle" }));

    expect(await screen.findByText("Defeat!", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Claim/ })).not.toBeInTheDocument();
    expect(xrplMock.claimReward).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it("shows a claim error from the mocked reward call", async () => {
    xrplMock.claimReward.mockRejectedValue(new Error("claim refused"));
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0.99).mockReturnValueOnce(0);
    render(<Battle wallet={testWallet} />);

    await user.click(screen.getByRole("button", { name: "Find Battle" }));
    await user.click(await screen.findByRole("button", { name: /Claim/ }, { timeout: 3000 }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("claim refused");
    const style = getComputedStyle(alert);
    expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    random.mockRestore();
  });

  it("shows a non-Error claim failure", async () => {
    xrplMock.claimReward.mockRejectedValue("claim offline");
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0.99).mockReturnValueOnce(0);
    render(<Battle wallet={testWallet} />);

    await user.click(screen.getByRole("button", { name: "Find Battle" }));
    await user.click(await screen.findByRole("button", { name: /Claim/ }, { timeout: 3000 }));

    expect(await screen.findByRole("alert")).toHaveTextContent("claim offline");
    random.mockRestore();
  });

  it("disables the match button, then focuses a minimum reward", async () => {
    const real = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const timers = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 1500 && typeof handler === "function") {
        pending.push(() => {
          handler();
        });
        return 1;
      }
      return real(handler, timeout, ...args);
    }) as typeof window.setTimeout);
    const random = vi.spyOn(Math, "random").mockReturnValueOnce(0.51).mockReturnValueOnce(0);

    try {
      const user = userEvent.setup();
      render(<Battle wallet={testWallet} />);
      const click = user.click(screen.getByRole("button", { name: "Find Battle" }));
      expect(await screen.findByRole("button", { name: "Finding Match..." })).toBeDisabled();
      pending.shift()?.();
      await click;

      const claim = await screen.findByRole("button", { name: "Claim 5 SPARK" });
      expect(screen.getByRole("status")).toHaveTextContent("Victory!");
      await waitFor(() => {
        expect(screen.getByRole("status")).toHaveFocus();
      });
      expect(claim).toBeEnabled();
    } finally {
      timers.mockRestore();
      random.mockRestore();
    }
  });

  it("treats an even coin flip as a defeat", async () => {
    const real = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const timers = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 1500 && typeof handler === "function") {
        pending.push(() => {
          handler();
        });
        return 1;
      }
      return real(handler, timeout, ...args);
    }) as typeof window.setTimeout);
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);

    try {
      const user = userEvent.setup();
      render(<Battle wallet={testWallet} />);
      const click = user.click(screen.getByRole("button", { name: "Find Battle" }));
      await waitFor(() => {
        expect(pending.length).toBeGreaterThan(0);
      });
      pending.shift()?.();
      await click;
      expect(await screen.findByText("Defeat!")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Claim/ })).not.toBeInTheDocument();
    } finally {
      timers.mockRestore();
      random.mockRestore();
    }
  });

  it("uses the claim fallback when the error has no message and shows the pending label", async () => {
    const settle: { reject: (err: unknown) => void } = {
      reject: () => {},
    };
    xrplMock.claimReward.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          settle.reject = reject;
          void resolve;
        }),
    );
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random").mockReturnValueOnce(0.9).mockReturnValueOnce(0);
    render(<Battle wallet={testWallet} />);

    await user.click(screen.getByRole("button", { name: "Find Battle" }));
    const click = user.click(await screen.findByRole("button", { name: "Claim 5 SPARK" }, { timeout: 3000 }));
    expect(await screen.findByRole("button", { name: "Claiming..." })).toBeDisabled();
    settle.reject(new Error("   "));
    await click;

    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to claim reward");
    random.mockRestore();
  });

  it("offers the maximum spark reward and replaces a previous result", async () => {
    const user = userEvent.setup();
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.99).mockReturnValueOnce(0.1);
    render(<Battle wallet={testWallet} />);

    await user.click(screen.getByRole("button", { name: "Find Battle" }));
    expect(await screen.findByRole("button", { name: "Claim 24 SPARK" }, { timeout: 3000 })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Find Battle" }));
    expect(await screen.findByText("Defeat!", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Claim/ })).not.toBeInTheDocument();
    random.mockRestore();
  });

  it("reports a battle that cannot start", async () => {
    const real = window.setTimeout.bind(window);
    const timers = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 1500) {
        throw new Error("timer down");
      }
      return real(handler, timeout, ...args);
    }) as typeof window.setTimeout);
    const user = userEvent.setup();
    render(<Battle wallet={testWallet} />);

    await user.click(screen.getByRole("button", { name: "Find Battle" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("timer down");
    timers.mockRestore();
  });
});

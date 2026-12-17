// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
});

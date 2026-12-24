import { afterEach, describe, expect, it, vi } from "vitest";
import { Wallet } from "xrpl";
import { CreatureCrafterSDK, type Network } from "./index";

function ledger() {
  const calls = {
    connect: 0,
    disconnect: 0,
    submit: 0,
    requests: [] as Array<{ command: string; account: string }>,
  };
  let connected = false;
  return {
    calls,
    client: {
      isConnected: () => connected,
      connect: async () => {
        calls.connect += 1;
        connected = true;
      },
      disconnect: async () => {
        calls.disconnect += 1;
        connected = false;
      },
      fundWallet: async () => ({ wallet: Wallet.generate() }),
      autofill: async (tx: never) => tx,
      submitAndWait: async () => {
        calls.submit += 1;
        throw new Error("refusing to submit");
      },
      request: async (req: { command: string; account: string }) => {
        calls.requests.push(req);
        if (req.command === "account_info") {
          return { result: { account_data: { Balance: "1000000" } } };
        }
        if (req.command === "account_nfts") {
          return { result: { account_nfts: [{ NFTokenID: "token-1" }] } };
        }
        return { result: {} };
      },
    },
  };
}

describe("CreatureCrafterSDK with a mocked ledger", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects an unknown network before opening a client", () => {
    expect(() => new CreatureCrafterSDK("nope" as Network)).toThrow(
      "Unknown XRPL network"
    );
  });

  it("connects once and reads a balance", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);

    await sdk.connect();
    await sdk.connect();
    const balance = await sdk.getBalance("rTest");

    expect(balance).toBe("1");
    expect(fake.calls.connect).toBe(1);
    expect(fake.calls.requests).toEqual([
      { command: "account_info", account: "rTest" },
    ]);
    expect(fake.calls.submit).toBe(0);
  });

  it("lists NFTs from the mocked account_nfts response", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);

    await expect(sdk.getOwnedNFTs("rTest")).resolves.toEqual([
      { NFTokenID: "token-1" },
    ]);
    expect(fake.calls.submit).toBe(0);
  });

  it("asks the matchmaker without touching the ledger submit path", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("devnet", fake.client);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ victory: true, reward: 12 }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")
    ).resolves.toEqual({ victory: true, reward: 12 });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://matchmaker.local/match",
      expect.objectContaining({ method: "POST" })
    );
    expect(fake.calls.submit).toBe(0);
  });

  it("surfaces a matchmaker failure", async () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }))
    );

    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: HTTP 503"
    );
  });

  it("reports a matchmaker that cannot be reached or returns the wrong shape", async () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("matchmaker down");
      })
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: matchmaker down"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ victory: "yes" }),
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: invalid response"
    );
  });

  it("accepts the matchmaker spark field as the battle reward", async () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ victory: true, spark: 10 }),
      }))
    );

    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).resolves.toEqual({
      victory: true,
      reward: 10,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ victory: false, spark: 0 }),
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).resolves.toEqual({
      victory: false,
      reward: 0,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ victory: true, spark: Number.NaN }),
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: invalid response"
    );
  });

  it("rejects a balance response that has no account data", async () => {
    const fake = ledger();
    fake.client.request = async () => ({ result: {} });
    const sdk = new CreatureCrafterSDK("testnet", fake.client);
    await expect(sdk.getBalance("rTest")).rejects.toThrow("Invalid account info response");
    await expect(sdk.getOwnedNFTs("rTest")).resolves.toEqual([]);
  });

  it("signs locally and stops when the ledger refuses to submit", async () => {
    const submitted: string[] = [];
    const prepared: Array<Record<string, unknown>> = [];
    const sdk = new CreatureCrafterSDK("testnet", {
      isConnected: () => true,
      connect: async () => {},
      disconnect: async () => {},
      fundWallet: async () => ({ wallet: Wallet.generate() }),
      autofill: async (tx) => {
        const next = { ...tx, Fee: "12", Sequence: 1 };
        prepared.push(next);
        return next;
      },
      submitAndWait: async (blob) => {
        submitted.push(blob);
        throw new Error("refusing to submit");
      },
      request: async () => ({ result: {} }),
    });
    const wallet = Wallet.generate();

    await expect(sdk.buyEgg(wallet, wallet.address, "1")).rejects.toThrow("refusing to submit");
    await expect(sdk.mintNFT(wallet, "ipfs://egg")).rejects.toThrow("refusing to submit");

    expect(submitted).toHaveLength(2);
    expect(prepared[0]).toMatchObject({
      TransactionType: "Payment",
      Destination: wallet.address,
      Amount: "1000000",
    });
    expect(prepared[1]).toMatchObject({
      TransactionType: "NFTokenMint",
      URI: sdk.stringToHex("ipfs://egg"),
    });
  });

  it("creates a local wallet from the injected faucet and does not submit", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);

    const wallet = await sdk.createTestWallet();

    expect(wallet.address).toEqual(expect.any(String));
    expect(fake.calls.submit).toBe(0);
  });

  it("keeps reward claims as a local placeholder", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);
    const wallet = Wallet.generate();

    await expect(sdk.claimReward(wallet, 4)).resolves.toEqual({
      claimed: true,
      amount: 4,
    });
    expect(fake.calls.connect).toBe(0);
    expect(fake.calls.submit).toBe(0);
  });

  it("encodes strings as hex", () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    expect(sdk.stringToHex("")).toBe("");
    expect(sdk.stringToHex("ab")).toBe("6162");
    expect(sdk.stringToHex("A")).toBe("41");
    expect(sdk.stringToHex("é")).toBe("E9");
  });

  it("reads a zero balance and rejects a faucet that fails before submit", async () => {
    const fake = ledger();
    fake.client.request = async (req) => {
      fake.calls.requests.push(req);
      return { result: { account_data: { Balance: "0" } } };
    };
    const sdk = new CreatureCrafterSDK("testnet", fake.client);
    await expect(sdk.getBalance("rTest")).resolves.toBe("0");

    const closed = new CreatureCrafterSDK("testnet", {
      ...ledger().client,
      fundWallet: async () => {
        throw new Error("faucet closed");
      },
    });
    await expect(closed.createTestWallet()).rejects.toThrow("faucet closed");
  });

  it("uses the default egg price and mint flags when submit is refused", async () => {
    const prepared: Array<Record<string, unknown>> = [];
    const sdk = new CreatureCrafterSDK("testnet", {
      isConnected: () => true,
      connect: async () => {},
      disconnect: async () => {},
      fundWallet: async () => ({ wallet: Wallet.generate() }),
      autofill: async (tx) => {
        prepared.push({ ...tx });
        return tx;
      },
      submitAndWait: async () => {
        throw new Error("refusing to submit");
      },
      request: async () => ({ result: {} }),
    });
    const wallet = Wallet.generate();

    await expect(sdk.buyEgg(wallet, wallet.address)).rejects.toThrow("refusing to submit");
    await expect(sdk.mintNFT(wallet, "ab")).rejects.toThrow("refusing to submit");
    expect(prepared[0]).toMatchObject({
      TransactionType: "Payment",
      Amount: "10000000",
      Destination: wallet.address,
    });
    expect(prepared[1]).toMatchObject({
      TransactionType: "NFTokenMint",
      URI: "6162",
      Flags: 8,
      TransferFee: 0,
      NFTokenTaxon: 0,
    });
  });

  it("reports a matchmaker body that cannot be read", async () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error("   ");
        },
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: invalid response"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw "offline";
      })
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: offline"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ victory: false, reward: Number.NaN }),
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: invalid response"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        json: async () => ({}),
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
      "Failed to find battle: request failed"
    );
  });

  it("rejects battle payloads that are not finite results and accepts a zero reward", async () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    for (const body of [null, [], { victory: false, reward: Number.POSITIVE_INFINITY }, { victory: true }]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          json: async () => body,
        }))
      );
      await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).rejects.toThrow(
        "Failed to find battle: invalid response"
      );
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ victory: false, reward: 0 }),
      }))
    );
    await expect(sdk.findBattle("rTest", "pet-1", "http://matchmaker.local")).resolves.toEqual({
      victory: false,
      reward: 0,
    });
  });

  it("does not submit an egg when the price is not an XRP amount", async () => {
    let submitted = 0;
    const sdk = new CreatureCrafterSDK("mainnet", {
      isConnected: () => true,
      connect: async () => {},
      disconnect: async () => {},
      fundWallet: async () => ({ wallet: Wallet.generate() }),
      autofill: async (tx) => tx,
      submitAndWait: async () => {
        submitted += 1;
        throw new Error("refusing to submit");
      },
      request: async () => ({ result: {} }),
    });
    const wallet = Wallet.generate();

    await expect(sdk.buyEgg(wallet, wallet.address, "nope")).rejects.toThrow();
    expect(submitted).toBe(0);
  });

  it("reads a fractional balance and surfaces a connect failure", async () => {
    const fake = ledger();
    fake.client.request = async (req) => {
      fake.calls.requests.push(req);
      return { result: { account_data: { Balance: "1500000" } } };
    };
    const sdk = new CreatureCrafterSDK("devnet", fake.client);
    await expect(sdk.getBalance("rTest")).resolves.toBe("1.5");
    expect(fake.calls.submit).toBe(0);

    const closed = new CreatureCrafterSDK("devnet", {
      ...ledger().client,
      isConnected: () => false,
      connect: async () => {
        throw new Error("socket closed");
      },
    });
    await expect(closed.getBalance("rTest")).rejects.toThrow("socket closed");
  });

  it("disconnects an open client", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);
    await sdk.connect();
    await sdk.disconnect();
    await sdk.disconnect();
    expect(fake.calls.disconnect).toBe(1);
  });

  it("does not disconnect a client that never connected", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);
    await sdk.disconnect();
    expect(fake.calls.disconnect).toBe(0);
    expect(fake.calls.connect).toBe(0);
  });

  it("connects before a buy or mint and keeps custom mint flags local", async () => {
    const prepared: Array<Record<string, unknown>> = [];
    let connects = 0;
    let submits = 0;
    let connected = false;
    const sdk = new CreatureCrafterSDK("testnet", {
      isConnected: () => connected,
      connect: async () => {
        connects += 1;
        connected = true;
      },
      disconnect: async () => {
        connected = false;
      },
      fundWallet: async () => ({ wallet: Wallet.generate() }),
      autofill: async (tx) => {
        prepared.push({ ...tx });
        return tx;
      },
      submitAndWait: async () => {
        submits += 1;
        throw new Error("refusing to submit");
      },
      request: async () => ({ result: {} }),
    });
    const wallet = Wallet.generate();

    await expect(sdk.buyEgg(wallet, wallet.address, "2")).rejects.toThrow("refusing to submit");
    await expect(sdk.mintNFT(wallet, "ab", 250, 1)).rejects.toThrow("refusing to submit");

    expect(connects).toBe(1);
    expect(submits).toBe(2);
    expect(prepared[0]).toMatchObject({
      TransactionType: "Payment",
      Amount: "2000000",
    });
    expect(prepared[1]).toMatchObject({
      TransactionType: "NFTokenMint",
      URI: "6162",
      Flags: 1,
      TransferFee: 250,
    });
  });

  it("posts the battle identity and keeps a zero claim local", async () => {
    const fake = ledger();
    const sdk = new CreatureCrafterSDK("testnet", fake.client);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ victory: true, reward: 10, extra: true }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sdk.findBattle("rBuyer", "pet-9", "http://matchmaker.local")
    ).resolves.toEqual({ victory: true, reward: 10, extra: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://matchmaker.local/match",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ address: "rBuyer", pet_id: "pet-9" }),
      })
    );

    const wallet = Wallet.generate();
    await expect(sdk.claimReward(wallet, 0)).resolves.toEqual({ claimed: true, amount: 0 });
    expect(fake.calls.connect).toBe(0);
    expect(fake.calls.submit).toBe(0);
  });

  it("returns a mocked ledger result after a local buy or mint signature", async () => {
    const submitted: string[] = [];
    const sdk = new CreatureCrafterSDK("testnet", {
      isConnected: () => true,
      connect: async () => {},
      disconnect: async () => {},
      fundWallet: async () => ({ wallet: Wallet.generate() }),
      autofill: async (tx) => tx,
      submitAndWait: async (blob) => {
        submitted.push(blob);
        return { result: { engine_result: "tesSUCCESS", hash: `mock-${submitted.length}` } };
      },
      request: async () => ({ result: {} }),
    });
    const wallet = Wallet.generate();

    await expect(sdk.buyEgg(wallet, wallet.address, "3")).resolves.toEqual({
      result: { engine_result: "tesSUCCESS", hash: "mock-1" },
    });
    await expect(sdk.mintNFT(wallet, "egg")).resolves.toEqual({
      result: { engine_result: "tesSUCCESS", hash: "mock-2" },
    });
    expect(submitted).toHaveLength(2);
    expect(submitted.every((blob) => /^[0-9A-Fa-f]+$/.test(blob))).toBe(true);
  });

  it("encodes a multi-byte character and lists NFTs after a refused connect retry", async () => {
    const sdk = new CreatureCrafterSDK("testnet", ledger().client);
    expect(sdk.stringToHex("€")).toBe("20AC");

    const closed = new CreatureCrafterSDK("testnet", {
      ...ledger().client,
      isConnected: () => false,
      connect: async () => {
        throw new Error("socket closed");
      },
    });
    await expect(closed.getOwnedNFTs("rTest")).rejects.toThrow("socket closed");
  });
});

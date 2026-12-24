/**
 * Creature Crafter SDK
 *
 * A lightweight SDK for interacting with the XRPL blockchain for NFT-based games.
 */

import {
  Client,
  Wallet,
  xrpToDrops,
  dropsToXrp,
  NFTokenMint,
  Payment,
} from "xrpl";

export type Network = "testnet" | "devnet" | "mainnet";

export interface NFT {
  NFTokenID: string;
  URI?: string;
  Issuer?: string;
  SerialNumber?: number;
  Flags?: number;
}

export interface PetStats {
  strength: number;
  speed: number;
  intelligence: number;
  endurance: number;
}

export interface Pet {
  id: string;
  nftId: string;
  dna: string;
  stats: PetStats;
  owner: string;
}

export interface BattleResult {
  victory: boolean;
  reward: number;
}

interface Ledger {
  isConnected(): boolean;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  fundWallet(): Promise<{ wallet: Wallet }>;
  autofill(tx: Payment | NFTokenMint): Promise<Payment | NFTokenMint>;
  submitAndWait(txBlob: string): Promise<unknown>;
  request(req: { command: string; account: string }): Promise<{
    result: {
      account_nfts?: NFT[];
      account_data?: { Balance: string };
    };
  }>;
}

function failureText(err: unknown): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === "string" && err.trim()) {
    return err.trim();
  }
  return "invalid response";
}

function readBattleResult(value: unknown): BattleResult | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as { victory?: unknown; reward?: unknown; spark?: unknown };
  if (typeof record.victory !== "boolean") {
    return null;
  }
  if (typeof record.reward === "number" && Number.isFinite(record.reward)) {
    return value as BattleResult;
  }
  // The matchmaker returns the payout as spark, not reward.
  if (typeof record.spark === "number" && Number.isFinite(record.spark)) {
    return { victory: record.victory, reward: record.spark };
  }
  return null;
}

const networkURLs: Record<Network, string> = {
  testnet: "wss://s.altnet.rippletest.net:51233",
  devnet: "wss://s.devnet.rippletest.net:51233",
  mainnet: "wss://xrplcluster.com",
};

export class CreatureCrafterSDK {
  private client: Ledger;

  constructor(network: Network = "testnet", client?: Ledger) {
    const url = networkURLs[network];
    if (!url) {
      throw new Error(`Unknown XRPL network: ${network}`);
    }
    this.client = client ?? (new Client(url) as unknown as Ledger);
  }

  /**
   * Connect to the XRPL
   */
  async connect(): Promise<void> {
    if (!this.client.isConnected()) {
      await this.client.connect();
    }
  }

  /**
   * Disconnect from the XRPL
   */
  async disconnect(): Promise<void> {
    if (this.client.isConnected()) {
      await this.client.disconnect();
    }
  }

  /**
   * Create a new test wallet with funds (testnet only)
   */
  async createTestWallet(): Promise<Wallet> {
    await this.connect();
    const { wallet } = await this.client.fundWallet();
    return wallet;
  }

  /**
   * Buy an egg NFT by sending XRP to the egg shop address
   */
  async buyEgg(
    wallet: Wallet,
    eggShopAddress: string,
    priceXRP = "10"
  ): Promise<unknown> {
    await this.connect();

    const tx: Payment = {
      TransactionType: "Payment",
      Account: wallet.address,
      Destination: eggShopAddress,
      Amount: xrpToDrops(priceXRP),
    };

    const prepared = await this.client.autofill(tx);
    const signed = wallet.sign(prepared);
    const result = await this.client.submitAndWait(signed.tx_blob);

    return result;
  }

  /**
   * Get all NFTs owned by an address
   */
  async getOwnedNFTs(address: string): Promise<NFT[]> {
    await this.connect();

    const response = await this.client.request({
      command: "account_nfts",
      account: address,
    });

    return response.result.account_nfts ?? [];
  }

  stringToHex(str: string): string {
    let hex = "";
    for (let i = 0; i < str.length; i++) {
      const charCode = str.charCodeAt(i);
      hex += charCode.toString(16).padStart(2, "0");
    }
    return hex.toUpperCase();
  }

  /**
   * Mint an NFT (for server-side use)
   */
  async mintNFT(
    issuerWallet: Wallet,
    uri: string,
    transferFee = 0,
    flags = 8
  ): Promise<unknown> {
    await this.connect();

    // Convert URI to hex
    const hexUri = this.stringToHex(uri);

    const tx: NFTokenMint = {
      TransactionType: "NFTokenMint",
      Account: issuerWallet.address,
      URI: hexUri,
      Flags: flags,
      TransferFee: transferFee,
      NFTokenTaxon: 0,
    };

    const prepared = await this.client.autofill(tx);
    const signed = issuerWallet.sign(prepared);
    const result = await this.client.submitAndWait(signed.tx_blob);

    return result;
  }

  /**
   * Find a battle match (calls the matchmaker service)
   */
  async findBattle(
    address: string,
    petId: string,
    matchmakerUrl: string
  ): Promise<BattleResult> {
    let response: Response;
    try {
      response = await fetch(`${matchmakerUrl}/match`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          address,
          pet_id: petId,
        }),
      });
    } catch (err) {
      throw new Error(`Failed to find battle: ${failureText(err)}`);
    }

    if (!response.ok) {
      const status =
        typeof response.status === "number" ? `HTTP ${response.status}` : "request failed";
      throw new Error(`Failed to find battle: ${status}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (err) {
      throw new Error(`Failed to find battle: ${failureText(err)}`);
    }
    const parsed = readBattleResult(body);
    if (!parsed) {
      throw new Error("Failed to find battle: invalid response");
    }
    return parsed;
  }

  /**
   * Claim battle rewards by sending a transaction to the reward contract
   */
  async claimReward(
    wallet: Wallet,
    amount: number
  ): Promise<{ claimed: boolean; amount: number }> {
    // This would implement the actual reward claiming
    // For now, it's just a placeholder
    return { claimed: true, amount };
  }

  /**
   * Get the XRP balance of an address
   */
  async getBalance(address: string): Promise<string> {
    await this.connect();

    const response = await this.client.request({
      command: "account_info",
      account: address,
    });

    const balance = response.result.account_data?.Balance;
    if (balance == null) {
      throw new Error("Invalid account info response");
    }
    return dropsToXrp(balance);
  }
}

// Export singleton instance
export const sdk = new CreatureCrafterSDK();

// Export types and utility functions
export { Client, Wallet, xrpToDrops, dropsToXrp };

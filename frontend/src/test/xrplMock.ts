import { vi } from "vitest";

export const xrplMock = {
  createTestWallet: vi.fn(),
  loadStoredWallet: vi.fn(),
  buyEgg: vi.fn(),
  getAccountInfo: vi.fn(),
  fundAccount: vi.fn(),
  getOwnedNFTs: vi.fn(),
  mintNFT: vi.fn(),
  claimReward: vi.fn(),
};

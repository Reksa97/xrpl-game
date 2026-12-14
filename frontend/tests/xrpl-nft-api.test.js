import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import { Wallet } from 'xrpl';
import { app, fundAccount, closeTestnetClient } from '../server.js';
import { runAgainstTestnet } from './helpers/testnet.js';

const request = supertest(app);

describe.skipIf(!runAgainstTestnet)('XRPL NFT API on testnet', () => {
  let wallet;
  let emptyWallet;

  beforeAll(async () => {
    wallet = Wallet.generate();
    emptyWallet = Wallet.generate();
    const funded = await fundAccount(wallet.address, '30');
    expect(funded.success).toBe(true);
  }, 120000);

  afterAll(async () => {
    await closeTestnetClient();
  });

  it('should retrieve account info for a funded account via the proxy', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{
        account: wallet.address,
        ledger_index: 'validated'
      }]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.account_data.Account).toBe(wallet.address);
    expect(Number(response.body.result.account_data.Balance)).toBeGreaterThan(0);
  });

  it('should return an error for an unfunded account', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{
        account: emptyWallet.address,
        ledger_index: 'validated'
      }]
    });

    expect(response.status).toBe(200);
    expect(['actNotFound', 'accountInfoFailed', 'accountCallFailed']).toContain(response.body.result.error);
  });

  it('should retrieve an empty NFT list for a funded account', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: wallet.address }]
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.result.account_nfts)).toBe(true);
    expect(response.body.result.account_nfts).toHaveLength(0);
  });

  it('should return an error for NFTs of an unfunded account', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: emptyWallet.address }]
    });

    expect(response.status).toBe(200);
    expect(['actNotFound', 'nftCallFailed']).toContain(response.body.result.error);
  });
});

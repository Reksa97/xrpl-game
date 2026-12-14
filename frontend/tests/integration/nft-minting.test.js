import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import { Wallet } from 'xrpl';
import { app, fundAccount, closeTestnetClient } from '../../server.js';
import { runAgainstTestnet } from '../helpers/testnet.js';

const request = supertest(app);
const testURI = Buffer.from('https://example.com/nft/test').toString('hex').toUpperCase();

describe.skipIf(!runAgainstTestnet)('NFT minting on XRPL testnet', () => {
  let wallet;

  beforeAll(async () => {
    wallet = Wallet.generate();
    const funded = await fundAccount(wallet.address, '50');
    expect(funded.success).toBe(true);
  }, 120000);

  afterAll(async () => {
    await closeTestnetClient();
  });

  async function nftsFor(address) {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: address }]
    });
    expect(response.status).toBe(200);
    return response.body.result.account_nfts;
  }

  it('should mint an NFT token and list it', async () => {
    const before = await nftsFor(wallet.address);
    const beforeCount = Array.isArray(before) ? before.length : 0;

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'NFTokenMint',
          Account: wallet.address,
          URI: testURI,
          Flags: 8,
          NFTokenTaxon: 0,
          Fee: '1000'
        },
        secret: wallet.seed
      }]
    });

    expect(response.status).toBe(200);
    expect(['tesSUCCESS', 'terQUEUED']).toContain(response.body.result.engine_result);

    let minted = null;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const nfts = await nftsFor(wallet.address);
      if (Array.isArray(nfts) && nfts.length > beforeCount) {
        minted = nfts.find((nft) => nft.URI === testURI) || nfts[nfts.length - 1];
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    expect(minted).toBeTruthy();
    expect(minted.NFTokenID).toEqual(expect.any(String));
    expect(minted.URI).toBe(testURI);
  }, 120000);

  it('should fund an unfunded account before minting', async () => {
    const fresh = Wallet.generate();
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'NFTokenMint',
          Account: fresh.address,
          URI: testURI,
          Flags: 8,
          NFTokenTaxon: 0,
          Fee: '1000'
        },
        secret: fresh.seed
      }]
    });

    expect(response.status).toBe(200);
    expect(['tesSUCCESS', 'terQUEUED']).toContain(response.body.result.engine_result);

    const accountInfo = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{
        account: fresh.address,
        ledger_index: 'validated'
      }]
    });

    expect(accountInfo.status).toBe(200);
    expect(accountInfo.body.result.account_data.Account).toBe(fresh.address);
  }, 120000);
});

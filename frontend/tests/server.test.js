import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import { Wallet } from 'xrpl';
import { app, closeTestnetClient } from '../server.js';
import { runAgainstTestnet } from './helpers/testnet.js';

const request = supertest(app);

describe('Express Server API Tests', () => {
  it('GET / should return server info', async () => {
    const response = await request.get('/');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('running');
    expect(response.body.xrpl_node).toBeDefined();
    expect(response.body.endpoints).toBeDefined();
  });
});

describe.skipIf(!runAgainstTestnet)('Express routes on XRPL testnet', () => {
  let wallet;

  beforeAll(async () => {
    wallet = Wallet.generate();
  });

  afterAll(async () => {
    await closeTestnetClient();
  });

  it('GET /test should test the XRPL testnet connection', async () => {
    const response = await request.get('/test');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.xrpl_node).toBeDefined();
    expect(response.body.connection.status).toBe('connected');
    expect(response.body.server_info.state).toEqual(expect.any(String));
  });

  it('POST /api/xrpl-proxy should proxy server_info requests', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'server_info',
      params: [{}]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.info.build_version).toEqual(expect.any(String));
  });

  it('POST /api/xrpl-proxy should handle account_info requests', async () => {
    const response = await request.post('/api/fund-account').send({
      address: wallet.address,
      amount: '20'
    });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);

    const accountInfo = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{
        account: wallet.address,
        ledger_index: 'validated'
      }]
    });

    expect(accountInfo.status).toBe(200);
    expect(accountInfo.body.result.account_data.Account).toBe(wallet.address);
  }, 120000);

  it('POST /api/fund-account should fund a new account', async () => {
    const fresh = Wallet.generate();
    const response = await request.post('/api/fund-account').send({
      address: fresh.address,
      amount: '10'
    });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.address).toBe(fresh.address);
    expect(response.body.amount).toBe('10');
    expect(Number(response.body.result.result.balance)).toBeGreaterThan(0);
  }, 120000);

  it('POST /api/xrpl-proxy should handle wallet_generate requests', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'wallet_generate',
      params: [{}]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.account_id).toMatch(/^r/);
    expect(response.body.result.account_id).not.toBe('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh');
    expect(response.body.result.master_seed).not.toBe('snoPBrXtMeMyMHUVTgbuqAfg1SUTb');
    expect(Wallet.fromSeed(response.body.result.master_seed).address).toBe(response.body.result.account_id);
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import { Wallet } from 'xrpl';
import { app, fundAccount, closeTestnetClient } from '../../server.js';
import { runAgainstTestnet } from '../helpers/testnet.js';

const request = supertest(app);

describe('API Endpoint Integration Tests', () => {
  it('should return server information', async () => {
    const response = await request.get('/');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('running');
    expect(response.body.xrpl_node).toBeDefined();
  });
});

describe.skipIf(!runAgainstTestnet)('API endpoints on XRPL testnet', () => {
  let wallet;

  beforeAll(async () => {
    wallet = Wallet.generate();
    const funded = await fundAccount(wallet.address, '40');
    expect(funded.success).toBe(true);
  }, 120000);

  afterAll(async () => {
    await closeTestnetClient();
  });

  it('should test connection to the XRPL testnet', async () => {
    const response = await request.get('/test');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.connection.status).toBe('connected');
    expect(response.body.server_info.state).toEqual(expect.any(String));
  });

  it('should proxy server_info requests', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'server_info',
      params: [{}]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.info.build_version).toEqual(expect.any(String));
    expect(response.body.result.info.server_state).toEqual(expect.any(String));
  });

  it('should handle account_info requests for a faucet-funded account', async () => {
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

  it('should handle wallet_generate requests without the standalone genesis account', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'wallet_generate',
      params: [{}]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.account_id).toMatch(/^r/);
    expect(response.body.result.account_id).not.toBe('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh');
    expect(response.body.result.master_seed).toEqual(expect.any(String));
    expect(response.body.result.master_seed).not.toBe('snoPBrXtMeMyMHUVTgbuqAfg1SUTb');

    const generated = Wallet.fromSeed(response.body.result.master_seed);
    expect(generated.address).toBe(response.body.result.account_id);
  });

  it('should fund a new account through the faucet', async () => {
    const fresh = Wallet.generate();
    const response = await request.post('/api/fund-account').send({
      address: fresh.address,
      amount: '20'
    });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.address).toBe(fresh.address);
    expect(response.body.amount).toBe('20');
    expect(Number(response.body.result.result.balance)).toBeGreaterThan(0);

    const accountCheckResponse = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{
        account: fresh.address,
        ledger_index: 'validated'
      }]
    });

    expect(accountCheckResponse.status).toBe(200);
    expect(accountCheckResponse.body.result.account_data.Account).toBe(fresh.address);
  }, 120000);

  it('should submit a payment transaction', async () => {
    const payee = Wallet.generate();
    await fundAccount(payee.address, '15');

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'Payment',
          Account: wallet.address,
          Destination: payee.address,
          Amount: '1000000',
          Fee: '1000'
        },
        secret: wallet.seed
      }]
    });

    expect(response.status).toBe(200);
    expect(['tesSUCCESS', 'terQUEUED']).toContain(response.body.result.engine_result);
    expect(response.body.result.tx_json.Account).toBe(wallet.address);
  }, 120000);
});

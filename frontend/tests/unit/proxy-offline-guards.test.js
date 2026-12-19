import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'module';
import supertest from 'supertest';
import { Wallet } from 'xrpl';
import {
  app,
  closeTestnetClient,
  fundAccount,
  xrplClient,
} from '../../server.js';

const require = createRequire(import.meta.url);
const axios = require('axios');
const request = supertest(app);

describe('Proxy guards that stay offline', () => {
  afterEach(async () => {
    delete process.env.XRPL_TESTNET;
    await closeTestnetClient();
    vi.restoreAllMocks();
  });

  it('reports populated connection details from a mocked node', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { info: { server_state: 'full', complete_ledgers: '1-32' } },
    });

    const response = await request.get('/test');
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.server_info).toEqual({
      state: 'full',
      complete_ledgers: '1-32',
    });
  });

  it('passes an NFT error that has no message and funds a mint account with no data', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({ error: 'actNotFound' });
    const nfts = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: 'rTestAddress111111111111111111111' }],
    });
    expect(nfts.status).toBe(200);
    expect(nfts.body.error).toBe('actNotFound');

    const wallet = Wallet.generate();
    let reads = 0;
    vi.spyOn(xrplClient, 'request').mockImplementation(async () => {
      reads += 1;
      if (reads === 1) {
        return { result: {} };
      }
      return { result: { account_data: { Sequence: 3, Account: wallet.address } } };
    });
    vi.spyOn(xrplClient, 'submit').mockResolvedValue({
      result: { engine_result: 'tesSUCCESS' },
    });
    vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({ result: { status: 'success' } });
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn();
      return 0;
    });

    const minted = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'NFTokenMint',
          Account: wallet.address,
          URI: '6162',
          Flags: 8,
          NFTokenTaxon: 0,
          Fee: '10',
        },
        secret: wallet.seed,
      }],
    });
    expect(minted.status).toBe(200);
    expect(xrplClient.submit.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps funding successful when verification returns no account data', async () => {
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn();
      return 0;
    });
    vi.spyOn(xrplClient, 'submit').mockResolvedValue({
      result: { engine_result: 'tesSUCCESS' },
    });
    vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({ result: { status: 'success' } });
    vi.spyOn(xrplClient, 'request').mockImplementation(async (_method, params) => {
      if (params?.account === 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh') {
        return { result: { account_data: { Sequence: 9, Account: params.account } } };
      }
      return { result: {} };
    });

    await expect(fundAccount('rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe', '4')).resolves.toMatchObject({
      success: true,
      destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      amount: '4',
    });
  });

  it('refuses testnet submits, invalid faucet addresses, and live calls when the flag is off', async () => {
    await expect(closeTestnetClient()).resolves.toBeUndefined();

    process.env.XRPL_TESTNET = '1';
    await expect(xrplClient.submit('not-a-blob')).rejects.toThrow(
      'Refusing to submit an unsigned transaction to XRPL testnet',
    );
    await expect(fundAccount('not-an-address', '5')).rejects.toThrow(
      'Refusing to fund an invalid address on XRPL testnet',
    );

    const generated = await request.post('/api/xrpl-proxy').send({ method: 'wallet_generate' });
    expect(generated.status).toBe(200);
    expect(generated.body.result.account_id).toMatch(/^r/);
    expect(generated.body.result.account_id).not.toBe('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh');
    expect(Wallet.fromSeed(generated.body.result.master_seed).address).toBe(
      generated.body.result.account_id,
    );

    await expect(xrplClient.advanceLedger()).resolves.toEqual({
      result: {
        status: 'non_standalone_mode',
        info: 'Ledger advancement not available on XRPL testnet',
      },
    });

    delete process.env.XRPL_TESTNET;
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      data: { result: { info: { server_state: 'full' } } },
    });
    await expect(xrplClient.request('server_info')).resolves.toEqual({
      result: { info: { server_state: 'full' } },
    });
    expect(post).toHaveBeenCalledWith(xrplClient.baseUrl, {
      method: 'server_info',
      params: [{}],
    });
  });
});

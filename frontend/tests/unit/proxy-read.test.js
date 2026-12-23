import { afterEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { app, xrplClient } from '../../server.js';

const request = supertest(app);

describe('XRPL proxy read routes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects a proxy call without a method', async () => {
    const response = await request.post('/api/xrpl-proxy').send({});
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('invalid_request');
  });

  it('proxies account_nfts without submitting a transaction', async () => {
    const spy = vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { account_nfts: [{ NFTokenID: 'token-1' }] }
    });

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.account_nfts).toEqual([{ NFTokenID: 'token-1' }]);
    expect(spy).toHaveBeenCalledWith('account_nfts', {
      account: 'rTestAddress111111111111111111111'
    });
    expect(spy.mock.calls.some((call) => call[0] === 'submit')).toBe(false);
  });

  it('rejects account_nfts without an account', async () => {
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{}]
    });
    expect(response.status).toBe(400);
  });

  it('rejects account_info without an account and reports a failed read', async () => {
    const missing = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{}]
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe('invalid_request');

    vi.spyOn(xrplClient, 'request').mockRejectedValue(new Error('node down'));
    const failed = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });
    expect(failed.status).toBe(200);
    expect(failed.body.result.error).toBe('accountCallFailed');
    expect(failed.body.result.error_message).toContain('node down');
  });

  it('maps a missing NFT account and a failed generic method', async () => {
    vi.spyOn(xrplClient, 'request').mockImplementation(async (method) => {
      if (method === 'account_nfts') {
        throw new Error('Account not found');
      }
      throw new Error('unknown');
    });

    const nfts = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });
    expect(nfts.status).toBe(200);
    expect(nfts.body.result.error).toBe('actNotFound');

    const other = await request.post('/api/xrpl-proxy').send({
      method: 'server_info',
      params: [{}]
    });
    expect(other.status).toBe(200);
    expect(other.body.result.error).toBe('methodCallFailed');
    expect(other.body.result.error_message).toContain('server_info');
  });

  it('does not invent an account when wallet generation fails', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({ result: {} });
    const incomplete = await request.post('/api/xrpl-proxy').send({
      method: 'wallet_generate'
    });
    expect(incomplete.status).toBe(502);
    expect(incomplete.body.error).toBe('wallet_generate_failed');
    expect(incomplete.body.result).toBeUndefined();

    vi.spyOn(xrplClient, 'request').mockRejectedValueOnce(new Error('node down'));
    const failed = await request.post('/api/xrpl-proxy').send({
      method: 'wallet_generate'
    });
    expect(failed.status).toBe(502);
    expect(failed.body.error).toBe('wallet_generate_failed');
    expect(JSON.stringify(failed.body)).not.toContain('master_seed');

    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({
      result: {
        account_id: 'rTestAddress111111111111111111111',
        master_seed: 'sNodeProvidedExample'
      }
    });
    const forwarded = await request.post('/api/xrpl-proxy').send({
      method: 'wallet_generate'
    });
    expect(forwarded.status).toBe(200);
    expect(forwarded.body.result.account_id).toBe('rTestAddress111111111111111111111');
    expect(forwarded.body.result.master_seed).toBe('sNodeProvidedExample');
  });

  it('serves diagnostics without calling the node', async () => {
    const spy = vi.spyOn(xrplClient, 'request');
    const response = await request.get('/');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('running');
    expect(response.body.endpoints).toMatchObject({
      xrpl_proxy: '/api/xrpl-proxy',
      fund_account: '/api/fund-account'
    });
    expect(response.body.xrpl_node).toMatchObject({
      host: '34.88.230.243',
      port: 51234
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects a null proxy body before it reads the node', async () => {
    const spy = vi.spyOn(xrplClient, 'request');
    const response = await request
      .post('/api/xrpl-proxy')
      .set('Content-Type', 'application/json')
      .send('null');
    // The JSON parser accepts only objects and arrays, so null never reaches submit.
    expect(response.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects submit when the transaction payload is missing', async () => {
    const submit = vi.spyOn(xrplClient, 'submit');
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{}]
    });
    expect(response.status).toBe(400);
    expect(submit).not.toHaveBeenCalled();
  });

  it('reads account_info and a generic method without submitting', async () => {
    const spy = vi.spyOn(xrplClient, 'request').mockImplementation(async (method) => {
      if (method === 'account_info') {
        return { result: { account_data: { Account: 'rTestAddress111111111111111111111', Balance: '9' } } };
      }
      return { result: { info: { server_state: 'full' } } };
    });

    const account = await request.post('/api/xrpl-proxy').send({
      method: 'account_info',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });
    expect(account.status).toBe(200);
    expect(account.body.result.account_data.Balance).toBe('9');

    const info = await request.post('/api/xrpl-proxy').send({
      method: 'server_info'
    });
    expect(info.status).toBe(200);
    expect(info.body.result.info.server_state).toBe('full');
    expect(spy.mock.calls.some((call) => call[0] === 'submit')).toBe(false);
  });

  it('maps a generic NFT read failure without calling it a missing account', async () => {
    vi.spyOn(xrplClient, 'request').mockRejectedValue(new Error('node timeout'));
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });
    expect(response.status).toBe(200);
    expect(response.body.result.error).toBe('nftCallFailed');
    expect(response.body.result.error_message).toContain('node timeout');
  });

  it('rejects submit when only the secret is missing', async () => {
    const submit = vi.spyOn(xrplClient, 'submit');
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{ tx_json: { TransactionType: 'Payment' } }]
    });
    expect(response.status).toBe(400);
    expect(response.body.error_message).toContain('secret');
    expect(submit).not.toHaveBeenCalled();
  });
});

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

  it('rejects submit when the transaction payload is missing', async () => {
    const submit = vi.spyOn(xrplClient, 'submit');
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{}]
    });
    expect(response.status).toBe(400);
    expect(submit).not.toHaveBeenCalled();
  });
});

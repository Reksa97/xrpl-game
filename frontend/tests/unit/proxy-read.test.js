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

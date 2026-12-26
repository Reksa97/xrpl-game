import { afterEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { decode } from 'ripple-binary-codec';
import { Wallet } from 'xrpl';
import { app, xrplClient } from '../../server.js';

const request = supertest(app);
const GENESIS_ADDRESS = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

function flushDelays() {
  vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
    if (typeof fn === 'function') {
      fn();
    }
    return 0;
  });
}

describe('Proxy routes with a mocked node', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports an unknown server state and a failed connection check', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({ result: {} });
    const unknown = await request.get('/test');
    expect(unknown.status).toBe(200);
    expect(unknown.body.success).toBe(true);
    expect(unknown.body.server_info).toEqual({
      state: 'unknown',
      complete_ledgers: 'unknown'
    });
    expect(unknown.body.connection.status).toBe('connected');

    vi.spyOn(xrplClient, 'request').mockRejectedValueOnce(new Error('node down'));
    const failed = await request.get('/test');
    expect(failed.status).toBe(500);
    expect(failed.body.error).toBe('connection_error');
    expect(failed.body.error_message).toContain('node down');
    expect(failed.body.xrpl_node).toContain('51234');

    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({
      result: {
        error: 'noNetwork',
        error_message: 'InsufficientNetworkMode',
        status: 'error'
      }
    });
    const nested = await request.get('/test');
    expect(nested.status).toBe(500);
    expect(nested.body.success).toBe(false);
    expect(nested.body.error).toBe('connection_error');
    expect(nested.body.error_message).toContain('InsufficientNetworkMode');
    expect(nested.body.connection).toBeUndefined();

    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({
      error: 'unknownCmd',
      error_message: 'Unknown method.'
    });
    const topLevel = await request.get('/test');
    expect(topLevel.status).toBe(500);
    expect(topLevel.body.success).toBe(false);
    expect(topLevel.body.error).toBe('connection_error');
    expect(topLevel.body.error_message).toContain('Unknown method.');
  });

  it('does not advance a ledger that is not standalone', async () => {
    const advance = vi.spyOn(xrplClient, 'advanceLedger');
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { info: { server_state: 'full' } }
    });

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'ledger_accept',
      params: [{}]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.status).toBe('success');
    expect(response.body.result.info).toContain('not in standalone mode');
    expect(advance).not.toHaveBeenCalled();
  });

  it('advances a standalone ledger and reports a failed check', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { info: { server_state: 'standalone' } }
    });
    const advance = vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({
      result: { ledger_index: 4 }
    });

    const advanced = await request.post('/api/xrpl-proxy').send({
      method: 'ledger_accept'
    });
    expect(advanced.status).toBe(200);
    expect(advanced.body.result.ledger_index).toBe(4);
    expect(advance).toHaveBeenCalledTimes(1);

    vi.spyOn(xrplClient, 'request').mockRejectedValue(new Error('no info'));
    const failed = await request.post('/api/xrpl-proxy').send({
      method: 'ledger_accept'
    });
    expect(failed.status).toBe(200);
    expect(failed.body.error).toBe('ledger_accept_error');
    expect(failed.body.error_message).toContain('no info');
  });

  it('passes an NFT error through and keeps a structured node error', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({
      error: 'actNotFound',
      error_message: 'Account not found.'
    });
    const passed = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });
    expect(passed.status).toBe(200);
    expect(passed.body.error).toBe('actNotFound');

    const structured = new Error('bad gateway');
    structured.response = { data: { result: { error: 'actNotFound' } } };
    vi.spyOn(xrplClient, 'request').mockRejectedValueOnce(structured);
    const wrapped = await request.post('/api/xrpl-proxy').send({
      method: 'account_nfts',
      params: [{ account: 'rTestAddress111111111111111111111' }]
    });
    expect(wrapped.status).toBe(200);
    expect(wrapped.body.result.error).toBe('actNotFound');
  });

  it('returns the node wallet when it is complete and refuses an invented account', async () => {
    const generated = Wallet.generate();
    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({
      result: {
        account_id: generated.classicAddress,
        master_seed: generated.seed
      }
    });
    const passed = await request.post('/api/xrpl-proxy').send({ method: 'wallet_generate' });
    expect(passed.status).toBe(200);
    expect(passed.body.result.account_id).toBe(generated.classicAddress);
    expect(passed.body.result.master_seed).toBe(generated.seed);

    vi.spyOn(xrplClient, 'request').mockResolvedValueOnce({ result: {} });
    const incomplete = await request.post('/api/xrpl-proxy').send({ method: 'wallet_generate' });
    expect(incomplete.status).toBe(502);
    expect(incomplete.body.error).toBe('wallet_generate_failed');
    expect(incomplete.body.result).toBeUndefined();

    vi.spyOn(xrplClient, 'request').mockRejectedValueOnce(new Error('no wallet'));
    const failed = await request.post('/api/xrpl-proxy').send({ method: 'wallet_generate' });
    expect(failed.status).toBe(502);
    expect(failed.body.error).toBe('wallet_generate_failed');
    expect(JSON.stringify(failed.body)).not.toContain('master_seed');
  });

  it('rejects funding without an address and skips funding when the account exists', async () => {
    const missing = await request.post('/api/fund-account').send({});
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe('invalid_request');

    const submit = vi.spyOn(xrplClient, 'submit');
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { account_data: { Account: 'rTest', Balance: '1' } }
    });
    const exists = await request.post('/api/fund-account').send({ address: 'rTest' });
    expect(exists.status).toBe(200);
    expect(exists.body.already_exists).toBe(true);
    expect(exists.body.amount).toBe('25');
    expect(submit).not.toHaveBeenCalled();

    const custom = await request.post('/api/fund-account').send({
      address: 'rTest',
      amount: '4'
    });
    expect(custom.status).toBe(200);
    expect(custom.body.already_exists).toBe(true);
    expect(custom.body.amount).toBe('4');
    expect(submit).not.toHaveBeenCalled();
  });

  it('does not treat a blank account lookup as an existing account', async () => {
    vi.spyOn(xrplClient, 'submit');
    vi.spyOn(xrplClient, 'request').mockResolvedValue({ result: {} });
    const response = await request.post('/api/fund-account').send({
      address: 'rTest',
      amount: '4'
    });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('funding_error');
    expect(response.body.already_exists).toBeUndefined();
    expect(response.body.error_message).toContain('not found');
    expect(xrplClient.submit).not.toHaveBeenCalled();
  });

  it('does not sign a mint when the account lookup has no account data', async () => {
    const wallet = Wallet.generate();
    vi.spyOn(xrplClient, 'submit');
    vi.spyOn(xrplClient, 'request').mockResolvedValue({ result: {} });
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'NFTokenMint',
          Account: wallet.address,
          URI: '6162',
          Flags: 8,
          NFTokenTaxon: 0,
          Fee: '10'
        },
        secret: wallet.seed
      }]
    });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('transaction_error');
    expect(response.body.error_message).toContain('not found');
    expect(xrplClient.submit).not.toHaveBeenCalled();
  });

  it('returns a funding error when the node cannot be read', async () => {
    vi.spyOn(xrplClient, 'submit');
    vi.spyOn(xrplClient, 'request').mockRejectedValue(new Error('node down'));
    const response = await request.post('/api/fund-account').send({
      address: 'rTest',
      amount: '5'
    });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('funding_error');
    expect(response.body.error_message).toContain('node down');
    expect(response.body.details).toBe('No additional details');
    expect(xrplClient.submit).not.toHaveBeenCalled();
  });

  it('signs a payment through the proxy without calling the network', async () => {
    flushDelays();
    const wallet = Wallet.generate();
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { account_data: { Sequence: 7, Account: wallet.address } }
    });
    vi.spyOn(xrplClient, 'submit').mockResolvedValue({
      result: { engine_result: 'tesSUCCESS' }
    });
    vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({ result: { status: 'success' } });

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'Payment',
          Account: wallet.address,
          Destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
          Amount: '1000000',
          Fee: '10'
        },
        secret: wallet.seed
      }]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.engine_result).toBe('tesSUCCESS');
    expect(decode(xrplClient.submit.mock.calls[0][0])).toMatchObject({
      TransactionType: 'Payment',
      Account: wallet.address,
      Destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      Amount: '1000000',
      Sequence: 7
    });
  });

  it('mints without a funding payment when the account is already present', async () => {
    flushDelays();
    const wallet = Wallet.generate();
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { account_data: { Sequence: 3, Account: wallet.address } }
    });
    vi.spyOn(xrplClient, 'submit').mockResolvedValue({
      result: { engine_result: 'tecINSUFFICIENT_RESERVE' }
    });
    vi.spyOn(xrplClient, 'advanceLedger');

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'NFTokenMint',
          Account: wallet.address,
          URI: '6162',
          Flags: 8,
          NFTokenTaxon: 0,
          Fee: '10'
        },
        secret: wallet.seed
      }]
    });

    expect(response.status).toBe(200);
    expect(response.body.result.engine_result).toBe('tecINSUFFICIENT_RESERVE');
    expect(xrplClient.submit).toHaveBeenCalledTimes(1);
    expect(decode(xrplClient.submit.mock.calls[0][0]).TransactionType).toBe('NFTokenMint');
    expect(xrplClient.advanceLedger).not.toHaveBeenCalled();
  });

  it('funds a missing mint account before signing the mint', async () => {
    flushDelays();
    const wallet = Wallet.generate();
    let reads = 0;
    vi.spyOn(xrplClient, 'request').mockImplementation(async () => {
      reads += 1;
      if (reads === 1) {
        throw new Error('missing');
      }
      return { result: { account_data: { Sequence: 3, Account: GENESIS_ADDRESS } } };
    });
    vi.spyOn(xrplClient, 'submit').mockResolvedValue({
      result: { engine_result: 'tesSUCCESS' }
    });
    vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({ result: { status: 'success' } });

    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'NFTokenMint',
          Account: wallet.address,
          URI: '6162',
          Flags: 8,
          NFTokenTaxon: 0,
          Fee: '10'
        },
        secret: wallet.seed
      }]
    });

    expect(response.status).toBe(200);
    expect(xrplClient.submit.mock.calls.length).toBeGreaterThanOrEqual(2);
    const payment = decode(xrplClient.submit.mock.calls[0][0]);
    const mint = decode(xrplClient.submit.mock.calls.at(-1)[0]);
    expect(payment).toMatchObject({
      TransactionType: 'Payment',
      Account: GENESIS_ADDRESS,
      Destination: wallet.address,
      Amount: '25000000'
    });
    expect(mint).toMatchObject({
      TransactionType: 'NFTokenMint',
      Account: wallet.address,
      URI: '6162',
      Flags: 8,
      NFTokenTaxon: 0
    });
  });

  it('returns a transaction error when signing cannot finish', async () => {
    vi.spyOn(xrplClient, 'request').mockResolvedValue({
      result: { account_data: { Sequence: 1 } }
    });
    const response = await request.post('/api/xrpl-proxy').send({
      method: 'submit',
      params: [{
        tx_json: {
          TransactionType: 'Payment',
          Account: GENESIS_ADDRESS,
          Destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
          Amount: '1000000',
          Fee: '10'
        },
        secret: 'not-a-seed'
      }]
    });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('transaction_error');
    expect(response.body.error_message).toContain('Failed to sign transaction');
    expect(response.body.details).toBe('No additional details');
  });
});

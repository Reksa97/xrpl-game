import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAccountInfo, getOwnedNFTs, resetClientForTests } from '../../src/xrpl-direct.ts';

const wallet = {
  address: 'rTestAddress111111111111111111111',
  seed: ''
};

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body)
  };
}

describe('XRPL proxy client', () => {
  afterEach(() => {
    resetClientForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads account data through the proxy without submitting', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '25000000' } }
      }));
    vi.stubGlobal('fetch', fetchMock);

    const info = await getAccountInfo(wallet);

    expect(info.Balance).toBe('25000000');
    const methods = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body).method);
    expect(methods).toEqual(['server_info', 'account_info']);
    expect(methods).not.toContain('submit');
  });

  it('turns a missing account into a funding error', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({ result: {} }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getAccountInfo(wallet)).rejects.toThrow('needs to be funded');
  });

  it('reads owned NFTs through the proxy', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'proposing' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1000000' } }
      }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_nfts: [{ NFTokenID: 'token-1' }] }
      }));
    vi.stubGlobal('fetch', fetchMock);

    const nfts = await getOwnedNFTs(wallet);

    expect(nfts).toEqual([{ NFTokenID: 'token-1' }]);
    const methods = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body).method);
    expect(methods).toEqual(['server_info', 'account_info', 'account_nfts']);
  });

  it('does not open a connection when the proxy is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'down' }, 500)));

    await expect(getAccountInfo(wallet)).rejects.toThrow('Failed to connect to XRPL node via proxy');
  });

  it('rejects a server_info body error and reuses the open client', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'nope' })));
    await expect(getAccountInfo(wallet)).rejects.toThrow('Failed to connect to XRPL node via proxy: XRPL error: nope');

    resetClientForTests();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '25000000' } }
      }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '24000000' } }
      }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getAccountInfo(wallet)).resolves.toMatchObject({ Balance: '25000000' });
    await expect(getAccountInfo(wallet)).resolves.toMatchObject({ Balance: '24000000' });
    const methods = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body).method);
    expect(methods).toEqual(['server_info', 'account_info', 'account_info']);
    expect(methods).not.toContain('submit');
  });

  it('turns an actNotFound account read into a funding error', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        error: 'actNotFound',
        error_message: 'Account not found.'
      }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getAccountInfo(wallet)).rejects.toThrow('needs to be funded');
    const methods = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body).method);
    expect(methods).toEqual(['server_info', 'account_info']);
  });
});

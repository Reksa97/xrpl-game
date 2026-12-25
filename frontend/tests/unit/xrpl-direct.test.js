import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getAccountInfo,
  getClient,
  getMasterWallet,
  getOwnedNFTs,
  loadStoredWallet,
  resetClientForTests,
} from '../../src/xrpl-direct.ts';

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

  it('reconnects after disconnect and keeps the standalone master wallet local', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '25000000' } }
      }))
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '24000000' } }
      }));
    vi.stubGlobal('fetch', fetchMock);

    const client = await getClient();
    await expect(getAccountInfo(wallet)).resolves.toMatchObject({ Balance: '25000000' });
    await client.disconnect();
    await expect(getAccountInfo(wallet)).resolves.toMatchObject({ Balance: '24000000' });
    const methods = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body).method);
    expect(methods).toEqual(['server_info', 'account_info', 'server_info', 'account_info']);
    expect(methods).not.toContain('submit');

    const master = await getMasterWallet();
    expect(master.address).toMatch(/^r/);
    expect(master.seed.length).toBeGreaterThan(0);
  });

  it('treats a stored null wallet and a thrown storage read as missing', async () => {
    const store = {
      getItem: () => 'null',
    };
    vi.stubGlobal('localStorage', store);
    await expect(loadStoredWallet()).resolves.toBeNull();

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage blocked');
      },
    });
    await expect(loadStoredWallet()).resolves.toBeNull();
  });

  it('rejects a node failure wrapped in the proxy result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      result: {
        error: 'methodCallFailed',
        error_message: 'Failed to process server_info request: node down'
      }
    })));
    await expect(getAccountInfo(wallet)).rejects.toThrow(
      'Failed to connect to XRPL node via proxy: XRPL error: Failed to process server_info request: node down'
    );

    resetClientForTests();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: {
          error: 'accountCallFailed',
          error_message: 'Failed to get account info: node down'
        }
      }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(getAccountInfo(wallet)).rejects.toThrow('XRPL error: Failed to get account info: node down');

    resetClientForTests();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: {
          error: 'accountCallFailed',
          error_message: 'Failed to get account info: Account not found.'
        }
      })));
    await expect(getAccountInfo(wallet)).rejects.toThrow('needs to be funded');

    resetClientForTests();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } }
      }))
      .mockResolvedValueOnce(jsonResponse({
        result: {
          error: 'nftCallFailed',
          error_message: 'Failed to get NFTs: node timeout'
        }
      })));
    await expect(getOwnedNFTs(wallet)).rejects.toThrow('XRPL error: Failed to get NFTs: node timeout');
  });

  it('rethrows a non-error account failure and a top-level NFT actNotFound', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockRejectedValueOnce('ledger offline');
    vi.stubGlobal('fetch', fetchMock);
    await expect(getAccountInfo(wallet)).rejects.toBe('ledger offline');

    resetClientForTests();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse({ result: { info: { server_state: 'full' } } }))
      .mockResolvedValueOnce(jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } }
      }))
      .mockResolvedValueOnce(jsonResponse({ error: 'actNotFound' })));
    await expect(getOwnedNFTs(wallet)).rejects.toThrow('needs to be funded');
  });
});

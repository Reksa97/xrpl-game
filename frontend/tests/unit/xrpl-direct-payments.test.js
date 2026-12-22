import { afterEach, describe, expect, it, vi } from 'vitest';
import { Wallet } from 'xrpl';
import {
  buyEgg,
  claimReward,
  createTestWallet,
  fundAccount,
  getAccountInfo,
  getOwnedNFTs,
  loadStoredWallet,
  mintNFT,
  resetClientForTests,
  sendXRP,
} from '../../src/xrpl-direct.ts';

const PROXY = 'http://localhost:3001/api/xrpl-proxy';
const FUND = 'http://localhost:3001/api/fund-account';
const GENESIS_ADDRESS = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const SHOP = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';

const wallet = {
  address: 'rTestAddress111111111111111111111',
  seed: 'sEdTestSeedNotUsedForSigning',
};

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => {
      if (body && body.throwText) {
        throw new Error('no body');
      }
      return JSON.stringify(body);
    },
  };
}

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function flushDelays() {
  vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
    if (typeof fn === 'function') {
      fn();
    }
    return 0;
  });
}

function installFetch(handler) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    const call = { url: String(url), body };
    calls.push(call);
    return handler(call);
  }));
  return calls;
}

function connected(extra) {
  return installFetch((call) => {
    if (call.url === FUND) {
      return extra.fund(call);
    }
    const method = call.body?.method;
    if (method === 'server_info') {
      return jsonResponse({
        result: { info: { server_state: extra.state ?? 'full' } },
      });
    }
    if (extra[method]) {
      return extra[method](call);
    }
    throw new Error(`unexpected ${call.url} ${method}`);
  });
}

describe('XRPL client payments stay on the mocked proxy', () => {
  afterEach(() => {
    resetClientForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reuses a stored wallet and ignores a broken saved value', async () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    const stored = { address: 'rStored', seed: 'stored-seed' };
    storage.setItem('xrpl_wallet', JSON.stringify(stored));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(createTestWallet()).resolves.toEqual(stored);
    expect(fetchMock).not.toHaveBeenCalled();

    storage.setItem('xrpl_wallet', '{');
    await expect(loadStoredWallet()).resolves.toBeNull();

    storage.setItem('xrpl_wallet', JSON.stringify({ address: 'rStored' }));
    await expect(loadStoredWallet()).resolves.toBeNull();

    storage.setItem('xrpl_wallet', JSON.stringify({ address: '', seed: 'stored-seed' }));
    await expect(loadStoredWallet()).resolves.toBeNull();

    storage.setItem('xrpl_wallet', JSON.stringify(['rStored', 'stored-seed']));
    await expect(loadStoredWallet()).resolves.toBeNull();
  });

  it('keeps a generated wallet when funding cannot reach the proxy', async () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const calls = installFetch(() => jsonResponse({ error: 'down' }, 500));

    const created = await createTestWallet();

    expect(created.address).toMatch(/^r/);
    expect(created.seed.length).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem('xrpl_wallet')).address).toBe(created.address);
    expect(calls.map((call) => call.body.method)).toEqual(['server_info']);
  });

  it('keeps a generated wallet when localStorage cannot save it', async () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error('quota');
    };
    vi.stubGlobal('localStorage', storage);
    flushDelays();
    installFetch((call) => {
      if (call.url === FUND) {
        return jsonResponse({ success: true });
      }
      if (call.body?.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body?.method === 'ledger_accept') {
        return jsonResponse({ result: { status: 'success' } });
      }
      if (call.body?.method === 'account_info') {
        return jsonResponse({ result: { account_data: { Balance: '25000000' } } });
      }
      throw new Error(`unexpected ${call.url} ${call.body?.method}`);
    });

    const created = await createTestWallet();
    expect(created.address).toMatch(/^r/);
    expect(created.seed.length).toBeGreaterThan(0);
  });

  it('adds troubleshooting text and still reads an unsynced server', async () => {
    installFetch(() => jsonResponse({ error: 'down' }, 500));
    await expect(getAccountInfo(wallet)).rejects.toThrow(
      /Failed to connect to XRPL node via proxy: HTTP error 500[\s\S]*Troubleshooting steps/
    );

    resetClientForTests();
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'syncing' } } });
      }
      if (call.body.method === 'account_info') {
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '1000' } },
        });
      }
      throw new Error(call.body.method);
    });
    await expect(getAccountInfo(wallet)).resolves.toMatchObject({ Balance: '1000' });
  });

  it('rethrows an account error that is not a missing account', async () => {
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'proposing' } } });
      }
      return jsonResponse({ error: 'slowQueue' });
    });

    await expect(getAccountInfo(wallet)).rejects.toThrow('XRPL error: slowQueue');
  });

  it('still lists NFTs after an unrelated account error and rejects actNotFound', async () => {
    let accountReads = 0;
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body.method === 'account_info') {
        accountReads += 1;
        return jsonResponse({ error: 'down' }, 500);
      }
      if (call.body.method === 'account_nfts') {
        return jsonResponse({ result: { account_nfts: [{ NFTokenID: 'token-1' }] } });
      }
      throw new Error(call.body.method);
    });

    await expect(getOwnedNFTs(wallet)).resolves.toEqual([{ NFTokenID: 'token-1' }]);
    expect(accountReads).toBe(1);

    resetClientForTests();
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body.method === 'account_info') {
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '1' } },
        });
      }
      return jsonResponse({ result: { error: 'actNotFound', error_message: 'Account not found' } });
    });
    await expect(getOwnedNFTs(wallet)).rejects.toThrow('needs to be funded');

    resetClientForTests();
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body.method === 'account_info') {
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '1' } },
        });
      }
      return {
        ok: false,
        status: 502,
        json: async () => ({}),
        text: async () => {
          throw new Error('no body');
        },
      };
    });
    await expect(getOwnedNFTs(wallet)).rejects.toThrow('HTTP error 502');
  });

  it('returns an empty list when the NFT payload is not a list', async () => {
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body.method === 'account_info') {
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '1' } },
        });
      }
      return jsonResponse({ result: { account_nfts: null } });
    });

    await expect(getOwnedNFTs(wallet)).resolves.toEqual([]);
  });

  it('funds through the endpoint and does not submit from the browser', async () => {
    flushDelays();
    const calls = connected({
      fund: () => jsonResponse({ success: true }),
      account_info: () => jsonResponse({
        result: { account_data: { Balance: '3000000' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });

    const result = await fundAccount('rDest', '3');

    expect(result).toMatchObject({
      success: true,
      address: 'rDest',
      amount: '3',
      tx_result: {
        engine_result: 'tesSUCCESS',
        tx_json: {
          Account: GENESIS_ADDRESS,
          Destination: 'rDest',
          Amount: '3000000',
          TransactionType: 'Payment',
        },
      },
    });
    expect(calls.map((call) => (call.url === FUND ? 'fund' : call.body.method))).toEqual([
      'server_info',
      'fund',
      'ledger_accept',
      'account_info',
    ]);
    expect(calls.some((call) => call.body?.method === 'submit')).toBe(false);
  });

  it('retries the funding endpoint once when the first call fails', async () => {
    flushDelays();
    let funds = 0;
    const calls = connected({
      fund: () => {
        funds += 1;
        if (funds === 1) {
          return jsonResponse({ error: 'busy' }, 500);
        }
        return jsonResponse({ success: true, result: { engine_result: 'tesSUCCESS' } });
      },
      account_info: () => jsonResponse({
        result: { account_data: { Balance: '1' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });

    const result = await fundAccount('rDest', '3');

    expect(result.success).toBe(true);
    expect(result.note).toBe('Used direct API funding method');
    expect(funds).toBe(2);
    expect(calls.some((call) => call.body?.method === 'submit')).toBe(false);
    expect(calls.filter((call) => call.body?.method === 'ledger_accept')).toHaveLength(0);
  });

  it('sends a payment for an open account and stops on a rejected engine result', async () => {
    flushDelays();
    const calls = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '9000000' } },
      }),
      submit: (call) => {
        expect(call.url).toBe(PROXY);
        return jsonResponse({
          result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'PAYHASH' } },
        });
      },
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });

    await expect(sendXRP(wallet, 'rDest', '2')).resolves.toMatchObject({
      engine_result: 'tesSUCCESS',
      tx_json: { hash: 'PAYHASH' },
    });
    const submit = calls.find((call) => call.body?.method === 'submit');
    expect(submit.body.params[0]).toEqual({
      tx_json: {
        TransactionType: 'Payment',
        Account: wallet.address,
        Destination: 'rDest',
        Amount: '2000000',
        Fee: '10',
      },
      secret: wallet.seed,
    });

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tecUNFUNDED_PAYMENT', engine_result_message: 'unfunded' },
      }),
      ledger_accept: () => {
        throw new Error('ledger should not advance');
      },
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(sendXRP(wallet, 'rDest', '2')).rejects.toThrow('Payment failed: unfunded');
  });

  it('rewrites a signing failure and funds a missing source before the payment', async () => {
    flushDelays();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({ error: 'bad signature' }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(sendXRP(wallet, 'rDest', '1')).rejects.toThrow(
      "XRPL node doesn't support transaction signing"
    );

    resetClientForTests();
    let infos = 0;
    const calls = connected({
      account_info: () => {
        infos += 1;
        if (infos === 1) {
          return jsonResponse({ result: {} });
        }
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '25000000' } },
        });
      },
      fund: (call) => {
        expect(call.body).toEqual({ address: wallet.address, amount: '25' });
        return jsonResponse({ success: true });
      },
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'AFTERFUND' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });

    await expect(sendXRP(wallet, 'rDest', '1')).resolves.toMatchObject({
      tx_json: { hash: 'AFTERFUND' },
    });
    expect(calls.filter((call) => call.url === FUND)).toHaveLength(1);
    expect(calls.filter((call) => call.body?.method === 'submit')).toHaveLength(1);
  });

  it('buys an egg from the shop address at the given and default prices', async () => {
    flushDelays();
    const priced = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '50000000' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'EGGHASH' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });

    const bought = await buyEgg(wallet, '5');
    expect(bought).toMatchObject({ success: true, txid: 'EGGHASH', price: '5' });
    expect(bought.eggId).toMatch(/^egg_/);
    const pricedSubmit = priced.find((call) => call.body?.method === 'submit');
    expect(pricedSubmit.body.params[0].tx_json).toMatchObject({
      Destination: SHOP,
      Amount: '5000000',
      Account: wallet.address,
    });

    resetClientForTests();
    const defaults = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '50000000' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: {} },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    const fallback = await buyEgg(wallet);
    expect(fallback).toMatchObject({ success: true, txid: 'unknown', price: '10' });
    const defaultSubmit = defaults.find((call) => call.body?.method === 'submit');
    expect(defaultSubmit.body.params[0].tx_json.Amount).toBe('10000000');
  });

  it('mints with the standalone account and claims a reward from that account', async () => {
    flushDelays();
    const mintedCalls = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '100000000' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_hash: 'MINTHASH' },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      account_nfts: () => jsonResponse({
        result: { account_nfts: [{ NFTokenID: 'token-9' }] },
      }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });

    const minted = await mintNFT(wallet, 'ab');
    expect(minted).toMatchObject({
      verified: true,
      nft_count: 1,
      tx_hash: 'MINTHASH',
      nfts: [{ NFTokenID: 'token-9' }],
    });
    const mintSubmit = mintedCalls.find((call) => call.body?.method === 'submit');
    expect(mintSubmit.body.params[0].tx_json).toMatchObject({
      TransactionType: 'NFTokenMint',
      Account: GENESIS_ADDRESS,
      URI: '6162',
      Flags: 8,
      NFTokenTaxon: 0,
      Fee: '10',
    });
    expect(Wallet.fromSeed(mintSubmit.body.params[0].secret).address).toBe(GENESIS_ADDRESS);
    expect(mintSubmit.body.params[0].secret).not.toBe(wallet.seed);

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '1' } },
      }),
      submit: () => jsonResponse({ error: 'signature missing' }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'ab')).rejects.toThrow(
      "XRPL node doesn't support transaction signing"
    );

    resetClientForTests();
    const claimCalls = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '100000000' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'REWARD' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(claimReward(wallet, '4')).resolves.toEqual({
      success: true,
      amount: '4',
      txid: 'REWARD',
    });
    const claimSubmit = claimCalls.find((call) => call.body?.method === 'submit');
    expect(claimSubmit.body.params[0].tx_json).toMatchObject({
      TransactionType: 'Payment',
      Account: GENESIS_ADDRESS,
      Destination: wallet.address,
      Amount: '4000000',
    });
    expect(Wallet.fromSeed(claimSubmit.body.params[0].secret).address).toBe(GENESIS_ADDRESS);
  });

  it('rejects a payment body that is not a transaction result', async () => {
    flushDelays();
    const calls = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({ status: 'ok' }),
      ledger_accept: () => {
        throw new Error('ledger should not advance');
      },
      fund: () => {
        throw new Error('fund should not be called');
      },
    });

    await expect(sendXRP(wallet, 'rDest', '1')).rejects.toThrow('Invalid payment response structure');
    expect(calls.some((call) => call.body?.method === 'ledger_accept')).toBe(false);

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({}, 502),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(sendXRP(wallet, 'rDest', '1')).rejects.toThrow('HTTP error 502');

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({ result: { engine_result: 'tecFAILED' } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(sendXRP(wallet, 'rDest', '1')).rejects.toThrow('Payment failed: Unknown payment error');
  });

  it('keeps a successful payment when the ledger advance fails', async () => {
    flushDelays();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'STILLGOOD' } },
      }),
      ledger_accept: () => {
        throw new Error('not json');
      },
      fund: () => {
        throw new Error('fund should not be called');
      },
    });

    await expect(sendXRP(wallet, 'rDest', '1')).resolves.toMatchObject({
      tx_json: { hash: 'STILLGOOD' },
    });

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'NOLEDGER' } },
      }),
      ledger_accept: () => jsonResponse({ error: 'unsupported_method' }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(sendXRP(wallet, 'rDest', '1')).resolves.toMatchObject({
      tx_json: { hash: 'NOLEDGER' },
    });
  });

  it('funds a missing account with 30 XRP before buying an egg', async () => {
    flushDelays();
    let infos = 0;
    const calls = connected({
      account_info: () => {
        infos += 1;
        if (infos === 1) {
          return jsonResponse({ result: {} });
        }
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '30000000' } },
        });
      },
      fund: (call) => {
        expect(call.body).toEqual({ address: wallet.address, amount: '30' });
        return jsonResponse({ success: true });
      },
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_json: { hash: 'BOUGHT' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });

    await expect(buyEgg(wallet, '8')).resolves.toMatchObject({
      success: true,
      txid: 'BOUGHT',
      price: '8',
    });
    expect(calls.filter((call) => call.url === FUND)).toHaveLength(1);
    const submit = calls.find((call) => call.body?.method === 'submit');
    expect(submit.body.params[0].tx_json).toMatchObject({
      Destination: SHOP,
      Amount: '8000000',
      Account: wallet.address,
    });
  });

  it('uses a placeholder mint hash and an unknown reward id', async () => {
    flushDelays();
    const mintedCalls = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '1' } },
      }),
      submit: () => jsonResponse({ result: { engine_result: 'tesSUCCESS' } }),
      ledger_accept: () => jsonResponse({ error: 'unsupported_method' }),
      account_nfts: () => jsonResponse({ result: { account_nfts: [] } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });

    await expect(mintNFT(wallet, 'a')).resolves.toMatchObject({
      verified: true,
      nft_count: 0,
      tx_hash: 'proxy-signed',
      nfts: [],
    });
    expect(mintedCalls.some((call) => call.body?.method === 'submit')).toBe(true);

    resetClientForTests();
    connected({
      submit: () => jsonResponse({ error: 'down' }, 500),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'a')).rejects.toThrow('HTTP error 500');

    resetClientForTests();
    const claimed = connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '1' } },
      }),
      submit: () => jsonResponse({ result: { engine_result: 'tesSUCCESS', tx_json: {} } }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(claimReward(wallet)).resolves.toEqual({
      success: true,
      amount: '5',
      txid: 'unknown',
    });
    const claimSubmit = claimed.find((call) => call.body?.method === 'submit');
    expect(claimSubmit.body.params[0].tx_json.Amount).toBe('5000000');
  });

  it('treats an NFT error message that says the account is missing as a funding error', async () => {
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body.method === 'account_info') {
        return jsonResponse({
          result: { account_data: { Account: wallet.address, Balance: '1' } },
        });
      }
      return jsonResponse({ result: { error_message: 'Account not found.' } });
    });

    await expect(getOwnedNFTs(wallet)).rejects.toThrow('needs to be funded');
  });

  it('asks for funding when the NFT account itself is missing', async () => {
    installFetch((call) => {
      if (call.body.method === 'server_info') {
        return jsonResponse({ result: { info: { server_state: 'full' } } });
      }
      if (call.body.method === 'account_info') {
        return jsonResponse({ result: {} });
      }
      throw new Error(`unexpected ${call.body.method}`);
    });

    await expect(getOwnedNFTs(wallet)).rejects.toThrow('Cannot fetch NFTs');
    await expect(getOwnedNFTs(wallet)).rejects.toThrow('needs to be funded');
  });

  it('retries account verification after funding and still returns when both checks fail', async () => {
    flushDelays();
    let infos = 0;
    const calls = connected({
      fund: () => jsonResponse({ success: true }),
      account_info: () => {
        infos += 1;
        if (infos === 1) {
          return jsonResponse({ error: 'actNotFound', error_message: 'Account not found.' });
        }
        return jsonResponse({
          result: { account_data: { Balance: '3000000' } },
        });
      },
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });

    await expect(fundAccount('rDest', '3')).resolves.toMatchObject({
      success: true,
      address: 'rDest',
      amount: '3',
    });
    expect(calls.filter((call) => call.body?.method === 'ledger_accept')).toHaveLength(2);
    expect(calls.filter((call) => call.body?.method === 'account_info')).toHaveLength(2);
    expect(calls.some((call) => call.body?.method === 'submit')).toBe(false);

    resetClientForTests();
    connected({
      fund: () => jsonResponse({ success: true }),
      account_info: () => jsonResponse({ error: 'actNotFound', error_message: 'Account not found.' }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest', '3')).resolves.toMatchObject({ success: true });
  });

  it('retries after a funding error body and fails when the retry also fails', async () => {
    flushDelays();
    let funds = 0;
    connected({
      fund: () => {
        funds += 1;
        if (funds === 1) {
          return jsonResponse({ error: 'busy', error_message: 'faucet busy' });
        }
        return jsonResponse({ success: true, result: { engine_result: 'tesSUCCESS' } });
      },
      account_info: () => jsonResponse({ result: { account_data: { Balance: '1' } } }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest', '3')).resolves.toMatchObject({
      success: true,
      note: 'Used direct API funding method',
    });
    expect(funds).toBe(2);

    resetClientForTests();
    funds = 0;
    connected({
      fund: () => {
        funds += 1;
        return jsonResponse({ error: 'down' }, 500);
      },
      account_info: () => jsonResponse({ result: { account_data: { Balance: '1' } } }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest', '3')).rejects.toThrow('Funding API HTTP error 500');
    expect(funds).toBe(2);

    resetClientForTests();
    connected({
      fund: () => jsonResponse({ error: 'busy', error_message: 'faucet busy' }),
      account_info: () => jsonResponse({ result: { account_data: { Balance: '1' } } }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest', '3')).rejects.toThrow('Alternative funding error: faucet busy');
  });

  it('does not pay when funding a missing source account fails', async () => {
    flushDelays();
    const calls = connected({
      account_info: () => jsonResponse({ result: {} }),
      fund: () => jsonResponse({ error: 'down' }, 500),
      submit: () => {
        throw new Error('submit should not be called');
      },
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });

    await expect(sendXRP(wallet, 'rDest', '1')).rejects.toThrow(/Funding API/);
    expect(calls.some((call) => call.body?.method === 'submit')).toBe(false);
  });

  it('rethrows a mint error that is not a signing failure and a failed reward payment', async () => {
    flushDelays();
    connected({
      submit: () => jsonResponse({ error: 'temBAD_FEE', error_message: 'fee too small' }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'ab')).rejects.toThrow('NFT minting failed: fee too small');

    resetClientForTests();
    const failedMint = connected({
      submit: () => jsonResponse({
        result: {
          engine_result: 'tecFAILED',
          engine_result_message: 'mint rejected',
          tx_hash: 'BADHASH',
        },
      }),
      ledger_accept: () => {
        throw new Error('ledger_accept should not run after a failed mint');
      },
      account_nfts: () => {
        throw new Error('account_nfts should not run after a failed mint');
      },
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'ab')).rejects.toThrow('NFT minting failed: mint rejected');
    expect(failedMint.some((call) => call.body?.method === 'ledger_accept')).toBe(false);
    expect(failedMint.some((call) => call.body?.method === 'account_nfts')).toBe(false);

    resetClientForTests();
    connected({
      submit: () => jsonResponse({ result: {} }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'ab')).rejects.toThrow('NFT minting failed: Unknown minting error');

    resetClientForTests();
    flushDelays();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'terQUEUED', tx_hash: 'QUEUEHASH' },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
      account_nfts: () => jsonResponse({ result: { account_nfts: [] } }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'ab')).resolves.toMatchObject({
      verified: false,
      tx_hash: 'QUEUEHASH',
      nft_count: 0,
    });

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tecUNFUNDED_PAYMENT', engine_result_message: 'unfunded' },
      }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(claimReward(wallet, '4')).rejects.toThrow('Payment failed: unfunded');
  });

  it('keeps funding successful when ledger advance or verification is incomplete', async () => {
    flushDelays();
    connected({
      fund: () => jsonResponse({ success: true }),
      account_info: () => jsonResponse({ result: {} }),
      ledger_accept: () => {
        throw new Error('ledger busy');
      },
    });
    await expect(fundAccount('rDest', '3')).resolves.toMatchObject({
      success: true,
      address: 'rDest',
      amount: '3',
    });

    resetClientForTests();
    let funds = 0;
    connected({
      fund: () => {
        funds += 1;
        if (funds === 1) {
          return jsonResponse({ error: 'busy' }, 500);
        }
        return jsonResponse({ success: true, result: { engine_result: 'tesSUCCESS' } });
      },
      account_info: () => jsonResponse({ result: {} }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest', '3')).resolves.toMatchObject({
      success: true,
      note: 'Used direct API funding method',
    });

    resetClientForTests();
    funds = 0;
    connected({
      fund: () => {
        funds += 1;
        if (funds === 1) {
          return jsonResponse({ error: 'busy' }, 500);
        }
        return jsonResponse({ success: true });
      },
      account_info: () => {
        throw new Error('verify down');
      },
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest', '3')).resolves.toMatchObject({
      success: true,
      note: 'Used direct API funding method',
    });
  });

  it('uses the default funding amount and rethrows a failed egg purchase', async () => {
    flushDelays();
    const calls = connected({
      fund: (call) => {
        expect(call.body).toEqual({ address: 'rDest', amount: '25' });
        return jsonResponse({ success: true });
      },
      account_info: () => jsonResponse({
        result: { account_data: { Balance: '25000000' } },
      }),
      ledger_accept: () => jsonResponse({ result: { status: 'success' } }),
    });
    await expect(fundAccount('rDest')).resolves.toMatchObject({
      success: true,
      amount: '25',
    });
    expect(calls.some((call) => call.body?.method === 'submit')).toBe(false);

    resetClientForTests();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: wallet.address, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tecUNFUNDED_PAYMENT', engine_result_message: 'unfunded' },
      }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(buyEgg(wallet, '5')).rejects.toThrow('Payment failed: unfunded');
  });

  it('keeps a mint when ledger advance throws and rejects a wallet without a seed', async () => {
    flushDelays();
    connected({
      account_info: () => jsonResponse({
        result: { account_data: { Account: GENESIS_ADDRESS, Balance: '1' } },
      }),
      submit: () => jsonResponse({
        result: { engine_result: 'tesSUCCESS', tx_hash: 'MINTHASH' },
      }),
      ledger_accept: () => {
        throw new Error('ledger busy');
      },
      account_nfts: () => jsonResponse({
        result: { account_nfts: [{ NFTokenID: 'token-9' }] },
      }),
      fund: () => {
        throw new Error('fund should not be called');
      },
    });
    await expect(mintNFT(wallet, 'ab')).resolves.toMatchObject({
      verified: true,
      tx_hash: 'MINTHASH',
      nft_count: 1,
    });

    vi.stubGlobal('localStorage', memoryStorage());
    const generate = vi.spyOn(Wallet, 'generate').mockReturnValue({
      address: 'rNoSeed',
    });
    await expect(createTestWallet()).rejects.toThrow('Wallet generation did not return a seed');
    generate.mockRestore();
  });
});

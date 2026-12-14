import { describe, it, expect, afterAll } from 'vitest';
import { Wallet } from 'xrpl';
import { connectTestnet, runAgainstTestnet } from './helpers/testnet.js';

describe.skipIf(!runAgainstTestnet)('XRPL testnet client', () => {
  let client;

  afterAll(async () => {
    if (client?.isConnected()) {
      await client.disconnect();
    }
  });

  it('should connect to the XRPL testnet', async () => {
    client = await connectTestnet();
    const info = await client.request({ command: 'server_info' });

    expect(info.result.info.build_version).toEqual(expect.any(String));
    expect(info.result.info.server_state).toEqual(expect.any(String));
  });

  it('should fund a new account from the testnet faucet', async () => {
    client = client?.isConnected() ? client : await connectTestnet();
    const { wallet, balance } = await client.fundWallet();

    expect(wallet.address).toMatch(/^r/);
    expect(balance).toBeGreaterThan(0);

    const accountInfo = await client.request({
      command: 'account_info',
      account: wallet.address,
      ledger_index: 'validated'
    });
    expect(accountInfo.result.account_data.Account).toBe(wallet.address);
  }, 120000);

  it('should mint an NFT token', async () => {
    client = client?.isConnected() ? client : await connectTestnet();
    const { wallet } = await client.fundWallet();
    const uri = Buffer.from('https://example.com/nft/test').toString('hex').toUpperCase();

    const prepared = await client.autofill({
      TransactionType: 'NFTokenMint',
      Account: wallet.address,
      URI: uri,
      Flags: 8,
      NFTokenTaxon: 0
    });
    const signed = wallet.sign(prepared);
    const submit = await client.submitAndWait(signed.tx_blob);

    expect(submit.result.meta.TransactionResult).toBe('tesSUCCESS');

    const nfts = await client.request({
      command: 'account_nfts',
      account: wallet.address
    });
    const minted = nfts.result.account_nfts.find((nft) => nft.URI === uri);
    expect(minted).toBeTruthy();
    expect(minted.NFTokenID).toEqual(expect.any(String));
  }, 120000);
});

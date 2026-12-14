import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { decode } from 'ripple-binary-codec';
import { Wallet } from 'xrpl';
import {
  xrplClient,
  submitTransaction,
  fundAccount,
  signTransaction,
  deriveKeypairFromSecret,
  closeTestnetClient
} from '../../server.js';
import { runAgainstTestnet } from '../helpers/testnet.js';

describe.skipIf(!runAgainstTestnet)('XRPL testnet integration', () => {
  let source;
  let destination;

  beforeAll(async () => {
    source = Wallet.generate();
    destination = Wallet.generate();
    const funded = await fundAccount(source.address, '50');
    expect(funded.success).toBe(true);
  }, 120000);

  afterAll(async () => {
    await closeTestnetClient();
  });

  it('should connect to the XRPL testnet', async () => {
    const response = await xrplClient.request('server_info');

    expect(response.result.info.build_version).toEqual(expect.any(String));
    expect(response.result.info.server_state).toEqual(expect.any(String));
    expect(response.result.info.server_state).not.toBe('disconnected');
  });

  it('should fund an account with the testnet faucet', async () => {
    const accountInfo = await xrplClient.request('account_info', {
      account: source.address,
      ledger_index: 'validated'
    });

    expect(accountInfo.result.account_data.Account).toBe(source.address);
    expect(Number(accountInfo.result.account_data.Balance)).toBeGreaterThan(0);
  });

  it('should not advance ledgers on testnet', async () => {
    const result = await xrplClient.advanceLedger();
    expect(result.result.status).toBe('non_standalone_mode');
  });

  it('should sign and submit a transaction', async () => {
    await fundAccount(destination.address, '20');

    const result = await submitTransaction({
      TransactionType: 'Payment',
      Account: source.address,
      Destination: destination.address,
      Amount: '1000000',
      Fee: '1000'
    }, source.seed);

    expect(['tesSUCCESS', 'terQUEUED']).toContain(result.result.engine_result);
    expect(result.result.tx_json.TransactionType).toBe('Payment');
    expect(result.result.tx_json.Destination).toBe(destination.address);
  });

  it('should derive a valid keypair from a faucet wallet seed', () => {
    const keypair = deriveKeypairFromSecret(source.seed);

    expect(keypair.publicKey).toBe(source.publicKey);
    expect(keypair.privateKey).toEqual(expect.any(String));
  });

  it('should sign a transaction with a valid signature', () => {
    const signedTxBlob = signTransaction({
      TransactionType: 'Payment',
      Account: source.address,
      Destination: destination.address,
      Amount: '1000000',
      Fee: '1000',
      Sequence: 1
    }, source.seed);

    const decoded = decode(signedTxBlob);
    expect(decoded.Account).toBe(source.address);
    expect(decoded.SigningPubKey).toBe(source.publicKey);
    expect(decoded.TxnSignature).toEqual(expect.any(String));
    expect(source.verifyTransaction(signedTxBlob)).toBe(true);
  });
});

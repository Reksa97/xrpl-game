import { createRequire } from 'module';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { decode } from 'ripple-binary-codec';
import { Wallet } from 'xrpl';
import { signTransaction, deriveKeypairFromSecret } from '../../server.js';

const require = createRequire(import.meta.url);
const rippleKeypairs = require('ripple-keypairs');

const GENESIS_SEED = 'snoPBrXtMeMyMHUVTgbuqAfg1SUTb';
const GENESIS_ADDRESS = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const GENESIS_PUBLIC_KEY = '0330E7FC9D56BB25D6893BA3F317AE5BCF33B3291BD63DB32654A313222F7FD020';

describe('Transaction Signing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('deriveKeypairFromSecret', () => {
    it('should derive a keypair from a secret', () => {
      const deriveKeypair = vi.spyOn(rippleKeypairs, 'deriveKeypair');

      const keypair = deriveKeypairFromSecret(GENESIS_SEED);

      expect(deriveKeypair).toHaveBeenCalledWith(GENESIS_SEED);
      expect(keypair.publicKey).toBe(GENESIS_PUBLIC_KEY);
      expect(keypair.privateKey).toEqual(expect.any(String));
      expect(rippleKeypairs.deriveAddress(keypair.publicKey)).toBe(GENESIS_ADDRESS);
    });

    it('should throw an error if keypair derivation fails', () => {
      vi.spyOn(rippleKeypairs, 'deriveKeypair').mockImplementation(() => {
        throw new Error('Invalid secret');
      });

      expect(() => deriveKeypairFromSecret(GENESIS_SEED)).toThrow('Unable to derive keypair from secret');
    });
  });

  describe('signTransaction', () => {
    it('should sign a transaction with the provided secret', () => {
      const wallet = Wallet.generate();
      const txJson = {
        Account: wallet.address,
        TransactionType: 'Payment',
        Destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
        Amount: '1000000',
        Sequence: 1,
        Fee: '10'
      };

      const signedTx = signTransaction(txJson, wallet.seed);
      const decoded = decode(signedTx);

      expect(signedTx).toMatch(/^[0-9A-Fa-f]+$/);
      expect(decoded).toMatchObject({
        Account: wallet.address,
        TransactionType: 'Payment',
        Destination: txJson.Destination,
        Amount: '1000000',
        Sequence: 1,
        Fee: '10',
        SigningPubKey: wallet.publicKey
      });
      expect(decoded.TxnSignature).toEqual(expect.any(String));
      expect(wallet.verifyTransaction(signedTx)).toBe(true);
    });

    it('should throw an error if signing fails', () => {
      const txJson = {
        Account: GENESIS_ADDRESS,
        TransactionType: 'Payment',
        Destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
        Amount: '1000000',
        Sequence: 1,
        Fee: '10'
      };

      expect(() => signTransaction(txJson, 'not-a-seed')).toThrow('Failed to sign transaction');
    });
  });
});

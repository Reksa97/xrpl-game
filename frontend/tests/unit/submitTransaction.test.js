import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { decode } from 'ripple-binary-codec';
import { Wallet } from 'xrpl';
import { submitTransaction, xrplClient } from '../../server.js';

describe('Transaction Submission', () => {
  let wallet;

  const mockAccountInfoResponse = {
    result: {
      account_data: {
        Balance: '100000000000',
        Sequence: 42
      }
    }
  };

  const mockSubmitResponse = {
    result: {
      engine_result: 'tesSUCCESS',
      engine_result_message: 'The transaction was applied.',
      tx_json: {
        TransactionType: 'Payment'
      }
    }
  };

  function payment(amount = '1000000') {
    return {
      TransactionType: 'Payment',
      Account: wallet.address,
      Destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      Amount: amount,
      Fee: '10'
    };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    wallet = Wallet.generate();
    mockAccountInfoResponse.result.account_data.Account = wallet.address;
    mockSubmitResponse.result.tx_json.Account = wallet.address;
    vi.spyOn(xrplClient, 'request').mockResolvedValue(mockAccountInfoResponse);
    vi.spyOn(xrplClient, 'submit').mockResolvedValue(mockSubmitResponse);
    vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({ result: { status: 'success' } });
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn();
      return 123;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should sign and submit a transaction', async () => {
    const txJson = payment();
    const result = await submitTransaction(txJson, wallet.seed);

    expect(xrplClient.request).toHaveBeenCalledWith('account_info', {
      account: wallet.address,
      strict: true,
      ledger_index: 'current'
    });

    const submittedBlob = xrplClient.submit.mock.calls[0][0];
    expect(decode(submittedBlob)).toMatchObject({
      ...txJson,
      Sequence: 42,
      SigningPubKey: wallet.publicKey
    });
    expect(result).toBe(mockSubmitResponse);
  });

  it('should convert Amount to string if it is a number', async () => {
    const txJson = payment(1000000);

    await submitTransaction(txJson, wallet.seed);

    const submittedBlob = xrplClient.submit.mock.calls[0][0];
    expect(decode(submittedBlob).Amount).toBe('1000000');
    expect(decode(submittedBlob).Sequence).toBe(42);
  });

  it('should throw an error if account not found', async () => {
    xrplClient.request.mockResolvedValue({
      result: {
        error: 'actNotFound',
        error_message: 'Account not found.'
      }
    });

    await expect(submitTransaction(payment(), wallet.seed))
      .rejects.toThrow(`Account ${wallet.address} not found`);

    expect(xrplClient.submit).not.toHaveBeenCalled();
    expect(xrplClient.advanceLedger).not.toHaveBeenCalled();
  });

  it('should advance the ledger if transaction was successful', async () => {
    await submitTransaction(payment(), wallet.seed);

    expect(xrplClient.advanceLedger).toHaveBeenCalledTimes(2);
  });

  it('should not advance the ledger if transaction failed', async () => {
    xrplClient.submit.mockResolvedValue({
      result: {
        engine_result: 'tecNO_ACCOUNT',
        engine_result_message: 'The source account does not exist.'
      }
    });

    await submitTransaction(payment(), wallet.seed);

    expect(xrplClient.advanceLedger).not.toHaveBeenCalled();
  });

  it('should handle errors gracefully during ledger advancement', async () => {
    xrplClient.advanceLedger.mockRejectedValue(new Error('Ledger advancement failed'));

    const result = await submitTransaction(payment(), wallet.seed);

    expect(result).toBe(mockSubmitResponse);
  });

  it('should throw an error if signing fails', async () => {
    await expect(submitTransaction(payment(), 'not-a-seed'))
      .rejects.toThrow('Failed to sign transaction');

    expect(xrplClient.submit).not.toHaveBeenCalled();
  });

  it('should throw an error if submission fails', async () => {
    xrplClient.submit.mockRejectedValue(new Error('Submission error'));

    await expect(submitTransaction(payment(), wallet.seed))
      .rejects.toThrow('Submission error');
  });
});

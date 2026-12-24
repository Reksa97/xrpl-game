import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { decode } from 'ripple-binary-codec';
import { fundAccount, xrplClient } from '../../server.js';

describe('Account Funding', () => {
  const mockDestinationAddress = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
  const mockAmount = '25';
  const mockMasterAccount = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

  const mockSubmitResponse = {
    result: {
      engine_result: 'tesSUCCESS',
      engine_result_message: 'The transaction was applied.',
      tx_json: {
        Account: mockMasterAccount,
        Destination: mockDestinationAddress,
        TransactionType: 'Payment'
      }
    }
  };

  const masterAccountInfo = {
    result: {
      account_data: {
        Account: mockMasterAccount,
        Balance: '100000000000',
        Sequence: 9
      }
    }
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(xrplClient, 'submit').mockResolvedValue(mockSubmitResponse);
    vi.spyOn(xrplClient, 'advanceLedger').mockResolvedValue({ result: { status: 'success' } });
    vi.spyOn(xrplClient, 'request').mockImplementation(async (method, params) => {
      if (params?.account === mockMasterAccount) {
        return masterAccountInfo;
      }
      return {
        result: {
          account_data: {
            Account: params.account,
            Balance: '25000000'
          }
        }
      };
    });
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn();
      return 123;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function submittedPayment() {
    const blob = xrplClient.submit.mock.calls[0][0];
    return decode(blob);
  }

  it('should fund an account with XRP', async () => {
    const result = await fundAccount(mockDestinationAddress, mockAmount);

    expect(submittedPayment()).toMatchObject({
      TransactionType: 'Payment',
      Account: mockMasterAccount,
      Destination: mockDestinationAddress,
      Amount: '25000000',
      Fee: '10',
      Sequence: 9
    });
    expect(xrplClient.advanceLedger).toHaveBeenCalledTimes(4);
    expect(xrplClient.request).toHaveBeenCalledWith('account_info', {
      account: mockDestinationAddress,
      strict: true,
      ledger_index: 'current'
    });
    expect(result).toEqual({
      success: true,
      destination: mockDestinationAddress,
      amount: mockAmount,
      result: mockSubmitResponse
    });
  });

  it('should handle transaction failure', async () => {
    xrplClient.submit.mockRejectedValue(new Error('Transaction failed'));

    await expect(fundAccount(mockDestinationAddress, mockAmount))
      .rejects.toThrow('Transaction failed');
  });

  it('rejects a funding payment whose ledger result did not apply', async () => {
    xrplClient.submit.mockResolvedValue({
      result: {
        engine_result: 'tecUNFUNDED_PAYMENT',
        engine_result_message: 'Insufficient XRP balance to send.'
      }
    });

    await expect(fundAccount(mockDestinationAddress, mockAmount))
      .rejects.toThrow('Funding transaction failed: Insufficient XRP balance to send.');
    expect(xrplClient.advanceLedger).not.toHaveBeenCalled();
  });

  it('rejects a funding payment with no ledger result', async () => {
    xrplClient.submit.mockResolvedValue({ result: {} });

    await expect(fundAccount(mockDestinationAddress, mockAmount))
      .rejects.toThrow('Funding transaction failed: missing result');
    expect(xrplClient.advanceLedger).not.toHaveBeenCalled();
  });

  it('should handle verification failure gracefully', async () => {
    xrplClient.request.mockImplementation(async (method, params) => {
      if (params?.account === mockDestinationAddress) {
        throw new Error('Account not found');
      }
      return masterAccountInfo;
    });

    const result = await fundAccount(mockDestinationAddress, mockAmount);

    expect(result).toEqual({
      success: true,
      destination: mockDestinationAddress,
      amount: mockAmount,
      result: mockSubmitResponse
    });
  });

  it('should use default amount when not specified', async () => {
    await fundAccount(mockDestinationAddress);

    expect(submittedPayment().Amount).toBe('25000000');
  });

  it('should handle ledger advancement failure gracefully', async () => {
    xrplClient.advanceLedger.mockRejectedValue(new Error('Ledger advancement failed'));

    const result = await fundAccount(mockDestinationAddress, mockAmount);

    expect(result).toEqual({
      success: true,
      destination: mockDestinationAddress,
      amount: mockAmount,
      result: mockSubmitResponse
    });
  });
});

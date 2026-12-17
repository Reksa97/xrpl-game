import { createRequire } from 'module';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { xrplClient } from '../../server.js';

const require = createRequire(import.meta.url);
const axios = require('axios');

describe('XRPL Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('request method', () => {
    it('should make a POST request to the XRPL node with the correct parameters', async () => {
      const mockResponse = {
        data: {
          result: {
            info: {
              server_state: 'normal',
              complete_ledgers: '32570-58890'
            }
          }
        }
      };

      const post = vi.spyOn(axios, 'post').mockResolvedValueOnce(mockResponse);

      const response = await xrplClient.request('server_info');

      expect(post).toHaveBeenCalledWith(xrplClient.baseUrl, {
        method: 'server_info',
        params: [{}]
      });

      expect(response).toEqual(mockResponse.data);
    });

    it('should handle errors correctly', async () => {
      const mockError = new Error('Network error');
      vi.spyOn(axios, 'post').mockRejectedValueOnce(mockError);

      await expect(xrplClient.request('server_info')).rejects.toThrow('Network error');
    });

    it('should pass parameters correctly to the request', async () => {
      const mockResponse = {
        data: {
          result: {
            account_data: {
              Account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
              Balance: '100000000000',
              Sequence: 1
            }
          }
        }
      };

      const post = vi.spyOn(axios, 'post').mockResolvedValueOnce(mockResponse);

      const params = {
        account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
        strict: true,
        ledger_index: 'current'
      };

      const response = await xrplClient.request('account_info', params);

      expect(post).toHaveBeenCalledWith(xrplClient.baseUrl, {
        method: 'account_info',
        params: [params]
      });

      expect(response).toEqual(mockResponse.data);
    });
  });

  describe('submit method', () => {
    it('should submit a signed transaction blob', async () => {
      const mockResponse = {
        data: {
          result: {
            engine_result: 'tesSUCCESS',
            engine_result_message: 'The transaction was applied.',
            tx_blob: 'signed_tx_blob',
            tx_json: {
              Account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
              TransactionType: 'Payment'
            }
          }
        }
      };

      const post = vi.spyOn(axios, 'post').mockResolvedValueOnce(mockResponse);
      const txBlob = 'DEADBEEF';

      const response = await xrplClient.submit(txBlob);

      expect(post).toHaveBeenCalledWith(xrplClient.baseUrl, {
        method: 'submit',
        params: [{ tx_blob: txBlob }]
      });

      expect(response).toEqual(mockResponse.data);
    });

    it('should handle submission errors', async () => {
      const mockError = new Error('Submission failed');
      vi.spyOn(axios, 'post').mockRejectedValueOnce(mockError);

      await expect(xrplClient.submit('DEADBEEF')).rejects.toThrow('Submission failed');
    });
  });

  describe('advanceLedger method', () => {
    it('should send a ledger_accept request', async () => {
      const mockResponse = {
        data: {
          result: {
            ledger_hash: 'hash',
            ledger_index: 123
          }
        }
      };

      const post = vi.spyOn(axios, 'post').mockResolvedValueOnce(mockResponse);

      const response = await xrplClient.advanceLedger();

      expect(post).toHaveBeenCalledWith(xrplClient.baseUrl, {
        method: 'ledger_accept',
        params: [{}]
      });

      expect(response).toEqual(mockResponse.data);
    });

    it('should handle errors gracefully', async () => {
      const mockError = new Error('Ledger advancement failed');
      vi.spyOn(axios, 'post').mockRejectedValueOnce(mockError);

      const response = await xrplClient.advanceLedger();

      expect(response).toEqual({
        error: 'ledger_advancement_failed',
        error_message: 'Ledger advancement failed'
      });
    });

    it('treats HTTP 403 as a node that is not standalone', async () => {
      const forbidden = new Error('forbidden');
      forbidden.response = { status: 403 };
      vi.spyOn(axios, 'post').mockRejectedValueOnce(forbidden);

      await expect(xrplClient.advanceLedger()).resolves.toEqual({
        result: {
          status: 'non_standalone_mode',
          info: 'Ledger advancement not available in non-standalone mode'
        }
      });
    });
  });
});

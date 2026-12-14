import { describe, it, expect } from 'vitest';
import { XRPL_TESTNET_WSS, assertTestnetUrl, runAgainstTestnet } from '../helpers/testnet.js';

describe('XRPL testnet guard', () => {
  it('allows only the public testnet websocket', () => {
    expect(assertTestnetUrl()).toBe(XRPL_TESTNET_WSS);
    expect(assertTestnetUrl(XRPL_TESTNET_WSS)).toBe(XRPL_TESTNET_WSS);
  });

  it('rejects mainnet and other endpoints', () => {
    expect(() => assertTestnetUrl('wss://s1.ripple.com')).toThrow('Refusing to use XRPL mainnet');
    expect(() => assertTestnetUrl('wss://xrplcluster.com')).toThrow('Refusing to use XRPL mainnet');
    expect(() => assertTestnetUrl('wss://s.altnet.rippletest.net:51234')).toThrow(
      'Integration tests only connect to the public XRPL testnet'
    );
  });

  it('stays off unless XRPL_TESTNET=1', () => {
    expect(runAgainstTestnet).toBe(false);
  });
});

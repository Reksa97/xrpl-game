import { Client } from 'xrpl';

export const XRPL_TESTNET_WSS = 'wss://s.altnet.rippletest.net:51233';

export const runAgainstTestnet = process.env.XRPL_TESTNET === '1';

const MAINNET_MARKERS = [
  's1.ripple.com',
  's2.ripple.com',
  'xrplcluster.com',
  'xrpl.ws',
  'mainnet'
];

export function assertTestnetUrl(url = XRPL_TESTNET_WSS) {
  const value = String(url).toLowerCase();
  if (MAINNET_MARKERS.some((marker) => value.includes(marker))) {
    throw new Error('Refusing to use XRPL mainnet');
  }
  if (url !== XRPL_TESTNET_WSS) {
    throw new Error('Integration tests only connect to the public XRPL testnet');
  }
  return XRPL_TESTNET_WSS;
}

export async function connectTestnet() {
  const client = new Client(assertTestnetUrl());
  await client.connect();
  return client;
}

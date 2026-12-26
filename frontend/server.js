/**
 * XRPL Proxy Server - Express.js Implementation
 * 
 * Provides:
 * - XRPL API proxying
 * - Wallet funding
 * - Ledger advancement
 * - NFT minting
 */

const express = require('express');
const cors = require('cors');
const rippleKeypairs = require('ripple-keypairs');
const axios = require('axios');

// Constants
const PORT = 3001;
const XRPL_NODE_HOST = '34.88.230.243';
const XRPL_NODE_PORT = 51234;
const XRPL_TESTNET_WSS = 'wss://s.altnet.rippletest.net:51233';
const XRPL_TESTNET_FAUCET = 'https://faucet.altnet.rippletest.net/accounts';

function testnetEnabled() {
  return process.env.XRPL_TESTNET === '1';
}

let testnetClientPromise = null;

function getTestnetClient() {
  if (!testnetEnabled()) {
    throw new Error('XRPL testnet is disabled. Set XRPL_TESTNET=1 to connect.');
  }
  if (!testnetClientPromise) {
    const { Client } = require('xrpl');
    const client = new Client(XRPL_TESTNET_WSS);
    if (client.connection.url !== XRPL_TESTNET_WSS) {
      throw new Error('Refusing to connect to a non-testnet XRPL node');
    }
    testnetClientPromise = client.connect().then(() => client).catch((error) => {
      testnetClientPromise = null;
      throw error;
    });
  }
  return testnetClientPromise;
}

async function closeTestnetClient() {
  if (!testnetClientPromise) return;
  const client = await testnetClientPromise.catch(() => null);
  testnetClientPromise = null;
  if (client && client.isConnected()) {
    await client.disconnect();
  }
}

// Create Express app
const app = express();

// Middleware
app.use(express.json());
app.use(cors());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  // Request logging middleware
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  req.startTime = Date.now();
  next();
});

// Helper function to derive keypair from secret
function deriveKeypairFromSecret(secret) {
  try {
    return rippleKeypairs.deriveKeypair(secret);
  } catch (error) {
    console.error('Error deriving keypair:', error);
    throw new Error('Unable to derive keypair from secret');
  }
}

// XRPL API client
const xrplClient = {
  baseUrl: `http://${XRPL_NODE_HOST}:${XRPL_NODE_PORT}`,
  
  /**
   * Make a request to the XRPL node
   * @param {string} method - XRPL API method
   * @param {Object} params - Parameters for the method
   * @returns {Promise<Object>} - The response from the XRPL node
   */
  async request(method, params = {}) {
    if (testnetEnabled()) {
      const client = await getTestnetClient();
      return client.request({ command: method, ...params });
    }
    try {
      const response = await axios.post(this.baseUrl, {
        method,
        params: [params]
      });
      return response.data;
    } catch (error) {
      console.error(`XRPL request failed: ${method}`, error.message);
      throw error;
    }
  },
  
  /**
   * Submit a signed transaction
   * @param {Object} txBlob - The signed transaction blob or transaction JSON as string
   * @returns {Promise<Object>} - The response from the XRPL node
   */
  async submit(txBlob) {
    if (testnetEnabled()) {
      if (typeof txBlob !== 'string' || !/^[0-9A-Fa-f]+$/.test(txBlob)) {
        throw new Error('Refusing to submit an unsigned transaction to XRPL testnet');
      }
      const client = await getTestnetClient();
      return client.request({ command: 'submit', tx_blob: txBlob });
    }
    try {
      const response = await axios.post(this.baseUrl, {
        method: 'submit',
        params: [{ tx_blob: txBlob }]
      });
      return response.data;
    } catch (error) {
      console.error('Transaction submission failed', error.message);
      throw error;
    }
  },

  /**
   * Accept a ledger (for standalone mode)
   * @returns {Promise<Object>} - The response from the XRPL node
   */
  async advanceLedger() {
    if (testnetEnabled()) {
      return {
        result: {
          status: 'non_standalone_mode',
          info: 'Ledger advancement not available on XRPL testnet'
        }
      };
    }
    try {
      const response = await axios.post(this.baseUrl, {
        method: 'ledger_accept',
        params: [{}]
      });
      return response.data;
    } catch (error) {
      // 403 errors are expected in non-standalone mode - not a real error
      if (error.response && error.response.status === 403) {
        console.warn('Ledger advancement skipped - node is not in standalone mode');
        return { 
          result: { 
            status: 'non_standalone_mode',
            info: 'Ledger advancement not available in non-standalone mode'
          } 
        };
      }
      
      console.warn('Ledger advancement failed', error.message);
      return { error: 'ledger_advancement_failed', error_message: error.message };
    }
  }
};

/**
 * Sign a transaction using ripple-keypairs or direct submission
 * @param {Object} txJson - The transaction object
 * @param {string} secret - The account secret
 * @returns {string} - The signed transaction blob or the transaction itself as a string for testing
 */
function signTransaction(txJson, secret) {
  try {
    const { Wallet } = require('xrpl');
    const wallet = Wallet.fromSeed(secret);
    const signed = wallet.sign(txJson);
    return signed.tx_blob;
  } catch (error) {
    console.error('Transaction signing failed', error.message);
    throw new Error(`Failed to sign transaction: ${error.message}`);
  }
}

/**
 * Submit a transaction with local signing
 * @param {Object} txJson - The transaction object
 * @param {string} secret - The account secret
 * @returns {Promise<Object>} - The result of the transaction
 */
async function submitTransaction(txJson, secret) {
  try {
    // Get account sequence number
    const accountInfo = await xrplClient.request('account_info', {
      account: txJson.Account,
      strict: true,
      ledger_index: 'current'
    });
    
    if (!accountInfo.result?.account_data) {
      throw new Error(`Account ${txJson.Account} not found`);
    }
    
    // Update sequence number
    const sequence = accountInfo.result.account_data.Sequence;
    const transaction = {
      ...txJson,
      Sequence: sequence,
      // Convert Amount to string if it's a number
      Amount: typeof txJson.Amount === 'number' ? txJson.Amount.toString() : txJson.Amount
    };
    
    // Sign transaction
    const signedTxBlob = signTransaction(transaction, secret);
    
    // Submit transaction
    const result = await xrplClient.submit(signedTxBlob);
    
    // Advance ledger if in standalone mode and transaction was successful
    if (result.result?.engine_result?.startsWith('tes')) {
      try {
        console.log('Transaction successful, advancing ledger...');
        await xrplClient.advanceLedger();
        
        // Try a second advancement after a short delay
        setTimeout(async () => {
          try {
            await xrplClient.advanceLedger();
          } catch (error) {
            console.warn('Second ledger advancement failed', error.message);
          }
        }, 1000);
      } catch (error) {
        console.warn('Error advancing ledger:', error.message);
      }
    }
    
    return result;
  } catch (error) {
    console.error('Transaction submission failed:', error);
    throw error;
  }
}

/**
 * Fund an account with XRP
 * @param {string} destinationAddress - The address to fund
 * @param {string} amountXRP - The amount of XRP to send
 * @returns {Promise<Object>} - The result of the funding transaction
 */
async function fundAccountOnTestnet(destinationAddress, amountXRP) {
  const { isValidClassicAddress } = require('ripple-address-codec');
  if (!isValidClassicAddress(destinationAddress)) {
    throw new Error('Refusing to fund an invalid address on XRPL testnet');
  }

  try {
    const response = await axios.post(XRPL_TESTNET_FAUCET, {
      destination: destinationAddress,
      xrpAmount: String(amountXRP)
    }, { timeout: 30000 });
    if (response.status !== 200) {
      throw new Error(`Testnet faucet returned HTTP ${response.status}`);
    }
  } catch (error) {
    if (String(error.message || '').startsWith('Testnet faucet returned HTTP')) {
      throw error;
    }
    throw new Error('Testnet faucet request failed');
  }

  const client = await getTestnetClient();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const info = await client.request({
        command: 'account_info',
        account: destinationAddress,
        ledger_index: 'validated'
      });
      const balance = info.result?.account_data?.Balance;
      if (balance != null) {
        return {
          success: true,
          destination: destinationAddress,
          amount: amountXRP,
          result: { balance }
        };
      }
    } catch (error) {
      // The faucet payment is not in a validated ledger yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error('Testnet faucet did not fund the account');
}

async function fundAccount(destinationAddress, amountXRP = "25") {
  if (testnetEnabled()) {
    return fundAccountOnTestnet(destinationAddress, amountXRP);
  }
  try {
    console.log(`Funding account ${destinationAddress} with ${amountXRP} XRP...`);
    
    // Master account credentials (the default genesis account for XRPL)
    const masterAccount = "rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh";
    const masterSecret = "snoPBrXtMeMyMHUVTgbuqAfg1SUTb";
    
    // Prepare payment transaction
    const txJson = {
      TransactionType: 'Payment',
      Account: masterAccount,
      Destination: destinationAddress,
      Amount: (parseFloat(amountXRP) * 1000000).toString(), // Convert to drops (1 XRP = 1,000,000 drops)
      Fee: '10' // 10 drops
    };
    
    // Submit the funding transaction
    const result = await submitTransaction(txJson, masterSecret);
    const engineResult = result?.result?.engine_result;
    if (typeof engineResult !== 'string' || !engineResult.startsWith('tes')) {
      const detail = result?.result?.engine_result_message || engineResult || 'missing result';
      throw new Error(`Funding transaction failed: ${detail}`);
    }
    
    // Advance the ledger explicitly (important for funding)
    try {
      await xrplClient.advanceLedger();
      
      // Wait and do a second advancement
      await new Promise(resolve => setTimeout(resolve, 1500));
      await xrplClient.advanceLedger();
    } catch (error) {
      console.warn('Error in explicit ledger advancement after funding:', error.message);
    }
    
    // Verify the account now exists
    try {
      await new Promise(resolve => setTimeout(resolve, 2000));
      const verifyResult = await xrplClient.request('account_info', {
        account: destinationAddress,
        strict: true,
        ledger_index: 'current'
      });
      
      if (verifyResult.result?.account_data) {
        console.log(`Account ${destinationAddress} verified to exist after funding`);
      } else {
        console.warn(`Account verification returned unexpected result:`, verifyResult);
      }
    } catch (error) {
      console.warn('Error verifying account after funding:', error.message);
    }
    
    return {
      success: true,
      destination: destinationAddress,
      amount: amountXRP,
      result
    };
  } catch (error) {
    console.error('Error funding account:', error);
    throw error;
  }
}

// Define routes
app.get('/', (req, res) => {
  const uptime = process.uptime();
  const memory = process.memoryUsage();
  
  res.json({
    status: 'running',
    info: 'XRPL Proxy Server',
    timestamp: new Date().toISOString(),
    uptime: `${Math.floor(uptime / 60)}m ${Math.floor(uptime % 60)}s`,
    memory: {
      rss: `${Math.round(memory.rss / 1024 / 1024)} MB`,
      heapTotal: `${Math.round(memory.heapTotal / 1024 / 1024)} MB`,
      heapUsed: `${Math.round(memory.heapUsed / 1024 / 1024)} MB`
    },
    endpoints: {
      xrpl_proxy: '/api/xrpl-proxy',
      fund_account: '/api/fund-account',
      info: '/',
      test: '/test'
    },
    xrpl_node: {
      host: XRPL_NODE_HOST,
      port: XRPL_NODE_PORT,
      url: `http://${XRPL_NODE_HOST}:${XRPL_NODE_PORT}`
    },
    version: '2.0.0'
  });
});

// Test connection to the XRPL node
app.get('/test', async (req, res) => {
  try {
    const startTime = Date.now();
    const response = await xrplClient.request('server_info');
    const duration = Date.now() - startTime;

    // XRPL JSON-RPC reports many node failures as HTTP 200 with an error
    // either at the top level or nested under result. Those are not a live node.
    const nodeError = response?.error || response?.result?.error;
    if (nodeError) {
      const detail =
        response.error_message ||
        response.result?.error_message ||
        nodeError;
      return res.status(500).json({
        success: false,
        error: 'connection_error',
        error_message: `Failed to connect to XRPL node: ${detail}`,
        xrpl_node: `http://${XRPL_NODE_HOST}:${XRPL_NODE_PORT}`
      });
    }
    
    const serverState = response.result?.info?.server_state || 'unknown';
    const completeLedgers = response.result?.info?.complete_ledgers || 'unknown';
    
    res.json({
      success: true,
      xrpl_node: {
        host: XRPL_NODE_HOST,
        port: XRPL_NODE_PORT,
        url: `http://${XRPL_NODE_HOST}:${XRPL_NODE_PORT}`
      },
      connection: {
        status: 'connected',
        response_time: `${duration}ms`,
        timestamp: new Date().toISOString()
      },
      server_info: {
        state: serverState,
        complete_ledgers: completeLedgers
      },
      test_results: [
        { test: 'XRPL Connection', status: 'success', message: 'Successfully connected to XRPL node' }
      ]
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'connection_error',
      error_message: `Failed to connect to XRPL node: ${error.message}`,
      xrpl_node: `http://${XRPL_NODE_HOST}:${XRPL_NODE_PORT}`
    });
  }
});

// Route for proxying XRPL API requests
app.post('/api/xrpl-proxy', async (req, res) => {
  try {
    const { method, params } = req.body;
    
    if (!method) {
      return res.status(400).json({
        error: 'invalid_request',
        error_message: 'Missing method parameter'
      });
    }
    
    console.log(`Handling ${method} request`);
    
    // Special handling for account_info
    if (method === 'account_info') {
      const account = params?.[0]?.account;
      
      if (!account) {
        return res.status(400).json({
          error: 'invalid_request',
          error_message: 'Missing account parameter'
        });
      }
      
      try {
        const response = await xrplClient.request(method, params[0]);
        return res.json(response);
      } catch (error) {
        return res.status(200).json({
          result: {
            error: 'accountCallFailed',
            error_message: `Failed to get account info: ${error.message}`
          }
        });
      }
    }
    
    // Special handling for wallet_generate
    if (method === 'wallet_generate') {
      if (testnetEnabled()) {
        const { Wallet } = require('xrpl');
        const wallet = Wallet.generate();
        return res.json({
          result: {
            account_id: wallet.classicAddress,
            master_seed: wallet.seed
          }
        });
      }
      try {
        const response = await xrplClient.request(method);
        
        // A complete node response is forwarded unchanged. An incomplete one
        // must not invent an account.
        if (!response.result?.account_id || !response.result?.master_seed) {
          return res.status(502).json({
            error: 'wallet_generate_failed',
            error_message: 'Wallet generation did not return an account'
          });
        }
        
        return res.json(response);
      } catch (error) {
        return res.status(502).json({
          error: 'wallet_generate_failed',
          error_message: 'Wallet generation failed'
        });
      }
    }
    
    // Special handling for ledger_accept
    if (method === 'ledger_accept') {
      try {
        // Check if server is in standalone mode
        const serverInfo = await xrplClient.request('server_info');
        
        if (serverInfo.result?.info?.server_state === 'standalone') {
          const response = await xrplClient.advanceLedger();
          return res.json(response);
        } else {
          return res.json({
            result: {
              status: 'success',
              info: 'Server not in standalone mode, ledger advances automatically'
            }
          });
        }
      } catch (error) {
        return res.status(200).json({
          error: 'ledger_accept_error',
          error_message: `Error advancing ledger: ${error.message}`
        });
      }
    }
    
    // account_info is handled above. This branch is only reached for NFTs.
    if (method === 'account_nfts') {
      const account = params?.[0]?.account;
      
      if (!account) {
        return res.status(400).json({
          error: 'invalid_request',
          error_message: 'Missing account parameter'
        });
      }
      
      try {
        const response = await xrplClient.request(method, params[0]);
        
        // Check if the response includes an error
        if (response.error) {
          console.log(`XRPL error from ${method}:`, response.error, response.error_message || '');
          
          // Pass through the XRPL error directly rather than wrapping it
          return res.status(200).json(response);
        }
        
        return res.json(response);
      } catch (error) {
        console.log(`Error handling ${method} request:`, error.message);
        
        // Check if this is an error with XRPL response
        if (error.response && error.response.data) {
          // If we have a structured response, pass it through
          console.log(`Structured XRPL error response:`, error.response.data);
          return res.status(200).json(error.response.data);
        }
        
        // Otherwise, format our own error
        const errorType = 'nftCallFailed';
        const errorMsg = `Failed to get NFTs: ${error.message}`;
        
        // Try to determine if this is an actNotFound error based on message
        const isActNotFound = error.message && (
          error.message.includes('Account not found') || 
          error.message.includes('actNotFound')
        );
        
        return res.status(200).json({
          result: {
            error: isActNotFound ? 'actNotFound' : errorType,
            error_message: errorMsg,
            request: params[0],
            status: 'error'
          }
        });
      }
    }
    
    // Special handling for submit
    if (method === 'submit') {
      const txJson = params?.[0]?.tx_json;
      const secret = params?.[0]?.secret;
      
      if (!txJson || !secret) {
        return res.status(400).json({
          error: 'invalid_request',
          error_message: 'Missing tx_json or secret'
        });
      }
      
      try {
        // Handle NFT minting
        if (txJson.TransactionType === 'NFTokenMint') {
          // Check if account exists and fund it if needed
          try {
            const accountInfo = await xrplClient.request('account_info', {
              account: txJson.Account,
              strict: true,
              ledger_index: 'current'
            });
            
            if (!accountInfo.result?.account_data) {
              console.log(`Account ${txJson.Account} not found, funding it first...`);
              await fundAccount(txJson.Account, "25");
            }
          } catch (error) {
            console.log('Error checking account, attempting to fund it:', error.message);
            await fundAccount(txJson.Account, "25");
          }
        }
        
        // Submit the transaction
        const result = await submitTransaction(txJson, secret);
        
        return res.json({
          result: result.result
        });
      } catch (error) {
        return res.status(500).json({
          error: 'transaction_error',
          error_message: error.message,
          details: error.details || 'No additional details'
        });
      }
    }
    
    // Generic handler for other methods
    try {
      const response = await xrplClient.request(method, params?.[0] || {});
      return res.json(response);
    } catch (error) {
      return res.status(200).json({
        result: {
          error: 'methodCallFailed',
          error_message: `Failed to process ${method} request: ${error.message}`
        }
      });
    }
  } catch (error) {
    return res.status(500).json({
      error: 'server_error',
      error_message: error.message
    });
  }
});

// Route for funding accounts
app.post('/api/fund-account', async (req, res) => {
  try {
    const { address, amount } = req.body;
    
    if (!address) {
      return res.status(400).json({
        error: 'invalid_request',
        error_message: 'Missing address parameter'
      });
    }
    
    // Check if the account already exists
    try {
      const accountInfo = await xrplClient.request('account_info', {
        account: address,
        strict: true,
        ledger_index: 'current'
      });
      
      if (accountInfo.result?.account_data) {
        return res.json({
          success: true,
          address,
          amount: amount || "25",
          already_exists: true,
          message: 'Account already exists on the ledger'
        });
      }
    } catch (error) {
      // Account doesn't exist, proceed with funding
      console.log(`Account ${address} not found, proceeding with funding`);
    }
    
    try {
      // Fund the account
      const result = await fundAccount(address, amount || "25");
      
      return res.json({
        success: true,
        address,
        amount: amount || "25",
        result
      });
    } catch (fundError) {
      console.error('Error during funding:', fundError.message);
      throw fundError;
    }
  } catch (error) {
    return res.status(500).json({
      error: 'funding_error',
      error_message: error.message,
      details: error.details || 'No additional details'
    });
  }
});

// Start the server only if not in test mode
let server;
if (process.env.NODE_ENV !== 'test') {
  server = app.listen(PORT, () => {
    const now = new Date().toISOString();
    
    console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`✨ XRPL Proxy Server v2.0.0 started at ${now}`);
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`\n✅ Server Information:`);
    console.log(`   • Listening on: http://localhost:${PORT}`);
    console.log(`   • XRPL Node: http://${XRPL_NODE_HOST}:${XRPL_NODE_PORT}`);
    console.log(`   • Process ID: ${process.pid}`);
    console.log(`   • Node.js: ${process.version}`);
    console.log(`   • Platform: ${process.platform} ${process.arch}`);
    
    console.log(`\n✅ API Endpoints:`);
    console.log(`   • XRPL Proxy: http://localhost:${PORT}/api/xrpl-proxy`);
    console.log(`   • Fund Account: http://localhost:${PORT}/api/fund-account`);
    console.log(`   • Server Info: http://localhost:${PORT}/`);
    console.log(`   • Connection Test: http://localhost:${PORT}/test`);
    
    console.log(`\n✅ Supported Operations:`);
    console.log(`   • Transaction signing via proxy`);
    console.log(`   • Account funding with master seed`);
    console.log(`   • NFT minting with fallback mechanisms`);
    console.log(`   • Automatic ledger advancement in standalone mode`);
    
    console.log(`\n✅ Press Ctrl+C to stop the server`);
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);
  });
}

// Export functions and clients for testing
module.exports = {
  xrplClient,
  submitTransaction,
  fundAccount,
  signTransaction,
  deriveKeypairFromSecret,
  closeTestnetClient,
  app,
  server
};
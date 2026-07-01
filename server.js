const express = require('express');
const fetch = require('node-fetch');
const http = require('http');

// ============================================================================
// Configuration
// ============================================================================
const CONFIG = {
    RPC_HOST: process.env.ROD_RPC_HOST || 'localhost',
    RPC_PORT: parseInt(process.env.ROD_RPC_PORT || '11999', 10),
    RPC_USER: process.env.ROD_RPC_USER || 'xuser1',
    RPC_PASSWORD: process.env.ROD_RPC_PASSWORD || 'xpass1',
    RPC_WALLET: process.env.ROD_RPC_WALLET || 'spexfeed',
    SERVER_PORT: parseInt(process.env.SERVER_PORT || '3000', 10),
    RPC_TIMEOUT: 10000,
    ROD_DECIMALS: 8
};

// ============================================================================
// Logging
// ============================================================================
const LOG_PREFIX = '[QuantumStabilizers]';

function logInfo(message) {
    console.log(`${LOG_PREFIX} [INFO] ${new Date().toISOString()} - ${message}`);
}

function logError(message, error = null) {
    console.error(`${LOG_PREFIX} [ERROR] ${new Date().toISOString()} - ${message}`);
    if (error) {
        console.error(`${LOG_PREFIX} [ERROR] Stack: ${error.stack}`);
    }
}

function logWarn(message) {
    console.warn(`${LOG_PREFIX} [WARN] ${new Date().toISOString()} - ${message}`);
}

// ============================================================================
// ROD RPC Client
// ============================================================================
class RodRpcClient {
    constructor(config) {
        this.host = config.RPC_HOST;
        this.port = config.RPC_PORT;
        this.user = config.RPC_USER;
        this.password = config.RPC_PASSWORD;
        this.wallet = config.RPC_WALLET;
        this.timeout = config.RPC_TIMEOUT;
        this.baseUrl = `http://${this.host}:${this.port}/wallet/${this.wallet}`;
        this.authHeader = `Basic ${Buffer.from(`${this.user}:${this.password}`).toString('base64')}`;
    }

    async call(method, params = []) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);

        try {
            const response = await fetch(this.baseUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': this.authHeader
                },
                body: JSON.stringify({
                    jsonrpc: '1.0',
                    id: Date.now(),
                    method: method,
                    params: params
                }),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();

            if (data.error) {
                throw new Error(`RPC Error [${data.error.code}]: ${data.error.message}`);
            }

            return data.result;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error(`RPC request timeout after ${this.timeout}ms`);
            }
            throw error;
        }
    }

    async getBalance() {
        return this.call('getbalance');
    }

    async sendToAddress(address, amount) {
        // ROD uses 8 decimal places, so convert to correct format
        const amountStr = amount.toFixed(this.constructor.DECIMALS || CONFIG.ROD_DECIMALS);
        return this.call('sendtoaddress', [address, amountStr]);
    }

    async getTransaction(txid) {
        return this.call('gettransaction', [txid]);
    }

    async getNetworkInfo() {
        return this.call('getnetworkinfo');
    }

    async getBlockCount() {
        return this.call('getblockcount');
    }
}

// ============================================================================
// Address Validation
// ============================================================================
function isValidRodAddress(address) {
    if (!address || typeof address !== 'string') {
        return false;
    }

    // ROD addresses start with 'R' (P2PKH) or could be other prefixes
    // Basic validation: starts with 'R', valid hex characters after prefix
    const trimmed = address.trim();

    if (!trimmed.startsWith('R')) {
        return false;
    }

    // Remove the 'R' prefix and check remaining characters
    const body = trimmed.slice(1);

    // ROD addresses are base58 or hex encoded depending on type
    // For P2PKH (prefix 60 = 'R'), the address is base58check encoded
    // We'll do a basic validation: length check and character set
    if (body.length < 25 || body.length > 34) {
        return false;
    }

    // Base58 character set (no 0, O, I, l)
    const base58Regex = /^[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]+$/;
    if (!base58Regex.test(body)) {
        return false;
    }

    return true;
}

// ============================================================================
// Express App Setup
// ============================================================================
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

// Request logging middleware
app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
        const duration = Date.now() - start;
        logInfo(`${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
    });
    next();
});

// ============================================================================
// Health Check Endpoint
// ============================================================================
app.get('/api/health', async (req, res) => {
    const health = {
        status: 'ok',
        timestamp: new Date().toISOString(),
        server: {
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            nodeVersion: process.version
        },
        rod: {
            configured: true,
            host: CONFIG.RPC_HOST,
            port: CONFIG.RPC_PORT,
            wallet: CONFIG.RPC_WALLET
        }
    };

    try {
        const rpcClient = new RodRpcClient(CONFIG);
        const blockCount = await rpcClient.getBlockCount();
        health.rod.connected = true;
        health.rod.blockCount = blockCount;
    } catch (error) {
        health.rod.connected = false;
        health.rod.error = error.message;
        health.status = 'degraded';
    }

    const statusCode = health.status === 'ok' ? 200 : 503;
    res.status(statusCode).json(health);
});

// ============================================================================
// Faucet Endpoint
// ============================================================================
app.post('/api/faucet', async (req, res) => {
    const requestId = `faucet_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    logInfo(`${requestId} - Faucet request received: ${JSON.stringify(req.body)}`);

    // Validate request body
    const { address, score } = req.body;

    if (!address || !score) {
        logWarn(`${requestId} - Missing required fields: address or score`);
        return res.status(400).json({
            success: false,
            error: 'Missing required fields: address and score are required',
            requestId
        });
    }

    // Validate address format
    if (!isValidRodAddress(address)) {
        logWarn(`${requestId} - Invalid ROD address format: ${address}`);
        return res.status(400).json({
            success: false,
            error: 'Invalid ROD address format. Address must start with R and be a valid base58 encoded address.',
            requestId
        });
    }

    // Validate score
    const scoreNum = parseFloat(score);
    if (isNaN(scoreNum) || scoreNum <= 0) {
        logWarn(`${requestId} - Invalid score value: ${score}`);
        return res.status(400).json({
            success: false,
            error: 'Score must be a positive number',
            requestId
        });
    }

    // Cap maximum payout to prevent abuse
    const MAX_PAYOUT = 1000;
    const payoutAmount = Math.min(scoreNum, MAX_PAYOUT);

    if (payoutAmount < scoreNum) {
        logWarn(`${requestId} - Score capped from ${scoreNum} to ${MAX_PAYOUT} ROD`);
    }

    // Initialize RPC client
    const rpcClient = new RodRpcClient(CONFIG);

    try {
        // Check wallet balance first
        const balance = await rpcClient.getBalance();
        logInfo(`${requestId} - Wallet balance: ${balance} ROD`);

        if (parseFloat(balance) < payoutAmount) {
            logWarn(`${requestId} - Insufficient wallet balance: ${balance} ROD, requested: ${payoutAmount} ROD`);
            return res.status(503).json({
                success: false,
                error: 'Faucet temporarily out of funds. Please try again later.',
                requestId
            });
        }

        // Send transaction
        logInfo(`${requestId} - Sending ${payoutAmount} ROD to ${address}`);
        const txid = await rpcClient.sendToAddress(address, payoutAmount);

        logInfo(`${requestId} - Transaction sent successfully: ${txid}`);

        // Verify transaction
        let txConfirmed = false;
        try {
            const txInfo = await rpcClient.getTransaction(txid);
            txConfirmed = txInfo && txInfo.confirmations > 0;
        } catch (verifyError) {
            logWarn(`${requestId} - Could not verify transaction confirmation: ${verifyError.message}`);
        }

        return res.status(200).json({
            success: true,
            txid: txid,
            amount: payoutAmount,
            address: address,
            confirmed: txConfirmed,
            requestId
        });

    } catch (error) {
        logError(`${requestId} - Faucet transaction failed: ${error.message}`, error);

        // Classify common errors
        let userMessage = 'Transaction failed. Please try again later.';
        let statusCode = 500;

        if (error.message.includes('Insufficient funds')) {
            userMessage = 'Faucet temporarily out of funds.';
            statusCode = 503;
        } else if (error.message.includes('Invalid address')) {
            userMessage = 'Invalid ROD address provided.';
            statusCode = 400;
        } else if (error.message.includes('timeout') || error.message.includes('ECONNREFUSED')) {
            userMessage = 'ROD node connection failed. Please try again later.';
            statusCode = 503;
        } else if (error.message.includes('Wallet is not loaded')) {
            userMessage = 'Server wallet is not loaded. Please contact administrator.';
            statusCode = 503;
        }

        return res.status(statusCode).json({
            success: false,
            error: userMessage,
            requestId,
            details: error.message
        });
    }
});

// ============================================================================
// Error Handling Middleware
// ============================================================================
app.use((err, req, res, next) => {
    logError(`Unhandled error: ${err.message}`, err);
    res.status(500).json({
        success: false,
        error: 'Internal server error',
        message: err.message
    });
});

// ============================================================================
// 404 Handler
// ============================================================================
app.use((req, res) => {
    logWarn(`404 Not Found: ${req.method} ${req.path}`);
    res.status(404).json({
        success: false,
        error: 'Endpoint not found',
        path: req.path
    });
});

// ============================================================================
// Server Startup
// ============================================================================
async function startServer() {
    const server = http.createServer(app);

    server.listen(CONFIG.SERVER_PORT, () => {
        logInfo(`Server started on port ${CONFIG.SERVER_PORT}`);
        logInfo(`ROD RPC configured: ${CONFIG.RPC_HOST}:${CONFIG.RPC_PORT}/wallet/${CONFIG.RPC_WALLET}`);
        logInfo(`Faucet endpoint: POST http://localhost:${CONFIG.SERVER_PORT}/api/faucet`);
        logInfo(`Health endpoint: GET http://localhost:${CONFIG.SERVER_PORT}/api/health`);
    });

    server.on('error', (error) => {
        if (error.code === 'EADDRINUSE') {
            logError(`Port ${CONFIG.SERVER_PORT} is already in use`);
        } else {
            logError(`Server error: ${error.message}`, error);
        }
        process.exit(1);
    });

    // Graceful shutdown
    process.on('SIGINT', () => {
        logInfo('Shutting down gracefully...');
        server.close(() => {
            logInfo('Server closed');
            process.exit(0);
        });
    });

    process.on('SIGTERM', () => {
        logInfo('Shutting down gracefully...');
        server.close(() => {
            logInfo('Server closed');
            process.exit(0);
        });
    });
}

// Start the server
startServer().catch((error) => {
    logError('Failed to start server:', error);
    process.exit(1);
});
